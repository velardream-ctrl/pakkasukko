PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS slots (
 id TEXT PRIMARY KEY, start_at TEXT NOT NULL, end_at TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN('open','blocked','reserved')),
 note TEXT NOT NULL DEFAULT '', booking_id TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS slots_start_idx ON slots(start_at);
CREATE TABLE IF NOT EXISTS bookings (
 id TEXT PRIMARY KEY, slot_id TEXT NOT NULL REFERENCES slots(id),
 service TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL,
 email TEXT NOT NULL DEFAULT '', city TEXT NOT NULL, address TEXT NOT NULL,
 message TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','confirmed','declined')),
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS bookings_slot_idx ON bookings(slot_id);
CREATE INDEX IF NOT EXISTS bookings_status_idx ON bookings(status);
CREATE TABLE IF NOT EXISTS messages (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, contact TEXT NOT NULL,
 message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'unread',
 created_at TEXT NOT NULL
);
-- Additive mailbox metadata: messages received before this table remain in Inbox.
CREATE TABLE IF NOT EXISTS mailbox_meta (
 message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
 subject TEXT, attachment_count INTEGER NOT NULL DEFAULT 0,
 folder TEXT NOT NULL DEFAULT 'inbox' CHECK(folder IN ('inbox','sent','spam','trash')),
 restore_folder TEXT NOT NULL DEFAULT 'inbox' CHECK(restore_folder IN ('inbox','sent','spam'))
);
CREATE INDEX IF NOT EXISTS messages_created_idx ON messages(created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS mailbox_meta_folder_idx ON mailbox_meta(folder,message_id);
CREATE TABLE IF NOT EXISTS inbound_mail_receipts (id TEXT PRIMARY KEY, received_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS content (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS attempts (kind TEXT NOT NULL, ip_hash TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS attempts_idx ON attempts(kind,ip_hash,created_at);
CREATE TABLE IF NOT EXISTS site_revisions (
 id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL, published INTEGER NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS media (
 id TEXT PRIMARY KEY, mime TEXT NOT NULL, caption TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0
);
CREATE TRIGGER IF NOT EXISTS slot_insert_guard BEFORE INSERT ON slots
WHEN EXISTS(SELECT 1 FROM slots WHERE start_at<NEW.end_at AND end_at>NEW.start_at)
BEGIN SELECT RAISE(ABORT,'slot overlap'); END;
CREATE TRIGGER IF NOT EXISTS slot_update_guard BEFORE UPDATE OF start_at,end_at ON slots
WHEN EXISTS(SELECT 1 FROM slots WHERE id<>NEW.id AND start_at<NEW.end_at AND end_at>NEW.start_at)
BEGIN SELECT RAISE(ABORT,'slot overlap'); END;
CREATE TABLE IF NOT EXISTS booking_details (
 booking_id TEXT PRIMARY KEY REFERENCES bookings(id), price TEXT NOT NULL DEFAULT '',
 notes TEXT NOT NULL DEFAULT '', final_status TEXT CHECK(final_status IN ('completed','cancelled'))
);
-- Private preparation notes, independent of price and schedule.
CREATE TABLE IF NOT EXISTS booking_program (
 booking_id TEXT PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
 guest_count INTEGER CHECK(guest_count BETWEEN 1 AND 10000),
 guest_names TEXT NOT NULL DEFAULT '',
 program_notes TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS sessions (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TRIGGER IF NOT EXISTS reserve_booking BEFORE UPDATE OF status ON bookings
WHEN NEW.status='confirmed' AND OLD.status='pending'
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM slots WHERE id=NEW.slot_id AND status='open') THEN RAISE(ABORT,'slot unavailable') END;
 UPDATE slots SET status='reserved',booking_id=NEW.id WHERE id=NEW.slot_id;
END;
CREATE TRIGGER IF NOT EXISTS cancel_booking AFTER UPDATE OF final_status ON booking_details
WHEN NEW.final_status='cancelled'
BEGIN UPDATE slots SET status='open',booking_id=NULL WHERE booking_id=NEW.booking_id; END;
CREATE TRIGGER IF NOT EXISTS cancel_booking_insert AFTER INSERT ON booking_details
WHEN NEW.final_status='cancelled'
BEGIN UPDATE slots SET status='open',booking_id=NULL WHERE booking_id=NEW.booking_id; END;

-- RUN-017: owner-controlled booking launch, OFF by default on every new database.
CREATE TABLE IF NOT EXISTS booking_settings (
 key TEXT PRIMARY KEY,
 value TEXT NOT NULL
);

-- Immutable submission-time tariff, separate from editable operational notes.
CREATE TABLE IF NOT EXISTS booking_quotes (
 booking_id TEXT PRIMARY KEY REFERENCES bookings(id),
 snapshot TEXT NOT NULL, summary TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS trip_shares (
 booking_id TEXT PRIMARY KEY REFERENCES bookings(id), trip_id TEXT NOT NULL,
 participants INTEGER NOT NULL, pool INTEGER NOT NULL, share INTEGER NOT NULL, departed TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS invoices (
 number INTEGER PRIMARY KEY AUTOINCREMENT, booking_id TEXT UNIQUE NOT NULL REFERENCES bookings(id),
 document TEXT NOT NULL, sent_at TEXT
);
CREATE TABLE IF NOT EXISTS booking_submissions (
 token TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, result TEXT NOT NULL
);

-- RUN-034: an inserted audit row is an atomic reschedule command.
CREATE TABLE IF NOT EXISTS booking_moves (
 id TEXT PRIMARY KEY, booking_id TEXT NOT NULL REFERENCES bookings(id),
 old_slot TEXT NOT NULL REFERENCES slots(id), new_slot TEXT NOT NULL,
 old_start TEXT NOT NULL, old_end TEXT NOT NULL, new_start TEXT NOT NULL, new_end TEXT NOT NULL,
 release_old INTEGER NOT NULL CHECK(release_old IN(0,1)), created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS booking_moves_booking_idx ON booking_moves(booking_id,created_at);
CREATE TRIGGER IF NOT EXISTS booking_move_validate BEFORE INSERT ON booking_moves
BEGIN
 SELECT CASE WHEN NOT EXISTS(
   SELECT 1 FROM bookings b JOIN slots s ON s.id=b.slot_id LEFT JOIN booking_details d ON d.booking_id=b.id
   WHERE b.id=NEW.booking_id AND b.slot_id=NEW.old_slot AND s.start_at=NEW.old_start AND s.end_at=NEW.old_end
   AND b.status IN('pending','confirmed') AND d.final_status IS NULL
   AND (b.status='pending' OR (s.status='reserved' AND s.booking_id=b.id))
 ) THEN RAISE(ABORT,'stale booking') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM invoices WHERE booking_id=NEW.booking_id)
   OR EXISTS(SELECT 1 FROM trip_shares WHERE booking_id=NEW.booking_id) THEN RAISE(ABORT,'locked booking') END;
 SELECT CASE WHEN substr(NEW.old_start,1,10)<>substr(NEW.new_start,1,10)
 AND EXISTS(SELECT 1 FROM booking_quotes WHERE booking_id=NEW.booking_id AND coalesce(json_extract(snapshot,'$.groupSize'),1)>1)
 THEN RAISE(ABORT,'group date locked') END;
 SELECT CASE WHEN NEW.old_slot=NEW.new_slot OR NEW.new_end<=NEW.new_start
 OR EXISTS(SELECT 1 FROM slots WHERE id<>NEW.new_slot AND start_at<NEW.new_end AND end_at>NEW.new_start)
 OR EXISTS(SELECT 1 FROM slots WHERE id=NEW.new_slot AND (status<>'open' OR start_at<>NEW.new_start OR end_at<>NEW.new_end))
 OR EXISTS(SELECT 1 FROM bookings b LEFT JOIN booking_details d ON d.booking_id=b.id WHERE b.slot_id=NEW.new_slot AND b.status IN('pending','confirmed') AND d.final_status IS NULL)
 THEN RAISE(ABORT,'slot unavailable') END;
END;
CREATE TRIGGER IF NOT EXISTS booking_move_apply AFTER INSERT ON booking_moves
BEGIN
 INSERT INTO slots(id,start_at,end_at,status,note,created_at)
 SELECT NEW.new_slot,NEW.new_start,NEW.new_end,'open','',NEW.created_at
 WHERE NOT EXISTS(SELECT 1 FROM slots WHERE id=NEW.new_slot);
 UPDATE bookings SET slot_id=NEW.new_slot WHERE id=NEW.booking_id;
 UPDATE slots SET status=CASE WHEN NEW.release_old=1 THEN 'open' ELSE 'blocked' END,booking_id=NULL
 WHERE id=NEW.old_slot AND booking_id=NEW.booking_id;
 UPDATE slots SET status='reserved',booking_id=NEW.booking_id
 WHERE id=NEW.new_slot AND EXISTS(SELECT 1 FROM bookings WHERE id=NEW.booking_id AND status='confirmed');
END;

-- RUN-036: only cancelled/declined, non-financial bookings can be deleted.
CREATE TRIGGER IF NOT EXISTS booking_delete_guard BEFORE DELETE ON bookings
BEGIN
 SELECT CASE WHEN OLD.status<>'declined' AND NOT EXISTS(SELECT 1 FROM booking_details WHERE booking_id=OLD.id AND final_status='cancelled')
 THEN RAISE(ABORT,'booking active') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM invoices WHERE booking_id=OLD.id) OR EXISTS(SELECT 1 FROM trip_shares WHERE booking_id=OLD.id)
 THEN RAISE(ABORT,'booking financial lock') END;
 DELETE FROM booking_moves WHERE booking_id=OLD.id;
 DELETE FROM booking_quotes WHERE booking_id=OLD.id;
 DELETE FROM booking_details WHERE booking_id=OLD.id;
 UPDATE slots SET status='open',booking_id=NULL WHERE booking_id=OLD.id AND status='reserved';
END;

-- RUN-037: delivery requests are independent of visit slots.
CREATE TABLE IF NOT EXISTS video_orders (
 id TEXT PRIMARY KEY, service_id TEXT NOT NULL, service TEXT NOT NULL,
 delivery_date TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL,
 phone TEXT NOT NULL DEFAULT '', message TEXT NOT NULL DEFAULT '',
 price_label TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending'
 CHECK(status IN('pending','confirmed','completed','cancelled','declined')),
 notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
 submission_key TEXT UNIQUE, fingerprint TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS video_orders_delivery_idx ON video_orders(delivery_date,status);
 

-- Advance invoices: separate consecutive series A-n, never confuse a bank promise with money received.
CREATE TABLE IF NOT EXISTS prepayment_requests (
 number INTEGER PRIMARY KEY AUTOINCREMENT,
 booking_id TEXT NOT NULL UNIQUE REFERENCES bookings(id),
 amount INTEGER NOT NULL CHECK(amount>0 AND amount<=10000000),
 refunded_amount INTEGER NOT NULL DEFAULT 0 CHECK(refunded_amount>=0 AND refunded_amount<=amount),
 status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN('requested','paid','refunded')),
 document TEXT NOT NULL,
 issued_at TEXT NOT NULL, due_date TEXT NOT NULL,
 paid_at TEXT, refunded_at TEXT, sent_at TEXT, bank_note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS prepayment_requests_status_idx ON prepayment_requests(status);
CREATE TABLE IF NOT EXISTS prepayment_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 booking_id TEXT NOT NULL REFERENCES bookings(id),
 action TEXT NOT NULL CHECK(action IN('requested','paid','refunded')),
 amount INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS prepayment_prevent_delete BEFORE DELETE ON bookings
WHEN EXISTS(SELECT 1 FROM prepayment_requests WHERE booking_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'booking financial lock'); END;
CREATE TRIGGER IF NOT EXISTS prepayment_prevent_move BEFORE INSERT ON booking_moves
WHEN EXISTS(SELECT 1 FROM prepayment_requests WHERE booking_id=NEW.booking_id)
BEGIN SELECT RAISE(ABORT,'locked booking'); END;

-- Stripe-hosted checkout links are created only after the owner issues an advance invoice.
-- Multiple attempts are retained for audit; Stripe payment confirmation comes from a signed webhook.
CREATE TABLE IF NOT EXISTS stripe_checkouts (
 id TEXT PRIMARY KEY,
 booking_id TEXT NOT NULL REFERENCES bookings(id),
 amount INTEGER NOT NULL CHECK(amount>0),
 checkout_url TEXT NOT NULL, expires_at INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN('open','paid')),
 payment_intent TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS stripe_checkouts_booking_idx ON stripe_checkouts(booking_id,created_at);
CREATE INDEX IF NOT EXISTS stripe_checkouts_intent_idx ON stripe_checkouts(payment_intent);

CREATE TABLE IF NOT EXISTS gift_codes (
 code TEXT PRIMARY KEY, kind TEXT NOT NULL, value INTEGER NOT NULL,
 state TEXT NOT NULL, expires TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS gift_redemptions (
 code TEXT PRIMARY KEY REFERENCES gift_codes(code), booking_id TEXT NOT NULL UNIQUE, redeemed_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS gift_redemption_available
BEFORE INSERT ON gift_redemptions
WHEN NOT EXISTS (
 SELECT 1 FROM gift_codes WHERE code=NEW.code AND state IN ('gifted','published')
 AND (expires IS NULL OR expires>=date('now'))
)
BEGIN
 SELECT RAISE(ABORT,'gift code unavailable');
END;

CREATE TABLE IF NOT EXISTS booking_receipt_mail (
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  program TEXT NOT NULL,
  expires INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending',
  first_attempt INTEGER,
  preview_state TEXT NOT NULL DEFAULT 'pending',
  preview_first_attempt INTEGER,
  PRIMARY KEY(booking_id,stage)
);

-- A loyalty bonus is independent from prepaid certificates or ordinary coupons.
CREATE TABLE IF NOT EXISTS booking_bonuses (
 source_booking_id TEXT PRIMARY KEY REFERENCES bookings(id),
 code TEXT UNIQUE NOT NULL REFERENCES gift_codes(code),
 expires_unix INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS booking_bonus_expiry
BEFORE INSERT ON gift_redemptions
WHEN EXISTS(SELECT 1 FROM booking_bonuses a WHERE a.code=NEW.code AND a.expires_unix<=unixepoch('now'))
BEGIN
 SELECT RAISE(ABORT,'gift code unavailable');
END;
-- A friend's booking must use another email. Repeat both identity and source
-- checks atomically with the redemption, after the recipient booking is inserted.
CREATE TRIGGER IF NOT EXISTS booking_bonus_friend_only
BEFORE INSERT ON gift_redemptions
WHEN EXISTS(SELECT 1 FROM booking_bonuses a WHERE a.code=NEW.code)
 AND NOT EXISTS (
  SELECT 1 FROM booking_bonuses a
  JOIN bookings source ON source.id=a.source_booking_id
  JOIN bookings recipient ON recipient.id=NEW.booking_id
  LEFT JOIN booking_details d ON d.booking_id=source.id
  WHERE a.code=NEW.code AND source.status='confirmed' AND COALESCE(d.final_status,'')<>'cancelled'
  AND trim(COALESCE(recipient.email,''))<>''
  AND lower(trim(COALESCE(source.email,'')))<>lower(trim(recipient.email))
 )
BEGIN
 SELECT RAISE(ABORT,'gift code unavailable');
END;
-- Return only loyalty discounts after a rejected or cancelled reservation.
CREATE TRIGGER IF NOT EXISTS booking_bonus_release_on_declined
AFTER UPDATE OF status ON bookings WHEN NEW.status='declined'
BEGIN
 DELETE FROM gift_redemptions WHERE booking_id=NEW.id AND code IN(SELECT code FROM booking_bonuses);
END;
CREATE TRIGGER IF NOT EXISTS booking_bonus_release_on_cancel
AFTER INSERT ON booking_details WHEN NEW.final_status='cancelled'
BEGIN
 DELETE FROM gift_redemptions WHERE booking_id=NEW.booking_id AND code IN(SELECT code FROM booking_bonuses);
END;
CREATE TRIGGER IF NOT EXISTS booking_bonus_release_on_cancel_update
AFTER UPDATE OF final_status ON booking_details WHEN NEW.final_status='cancelled'
BEGIN
 DELETE FROM gift_redemptions WHERE booking_id=NEW.booking_id AND code IN(SELECT code FROM booking_bonuses);
END;

-- Customer portal: verified email is the identity; passwords and codes are never stored.
CREATE TABLE IF NOT EXISTS portal_login_links (
 digest TEXT PRIMARY KEY, email TEXT NOT NULL, expires INTEGER NOT NULL,
 booking_id TEXT REFERENCES bookings(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS portal_verified_bookings (
 booking_id TEXT PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
 email TEXT NOT NULL, verified_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS portal_invite_booking ON portal_login_links(booking_id,expires);
CREATE INDEX IF NOT EXISTS portal_links_expiry ON portal_login_links(expires);
CREATE TABLE IF NOT EXISTS portal_sessions (
 digest TEXT PRIMARY KEY, email TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS portal_sessions_expiry ON portal_sessions(expires);
CREATE TABLE IF NOT EXISTS portal_original_times (
 booking_id TEXT PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
 requested_start TEXT NOT NULL, requested_end TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS bookings_portal_email_idx ON bookings(lower(trim(email)),created_at DESC,id DESC);
CREATE TABLE IF NOT EXISTS portal_order_notes (
 id TEXT PRIMARY KEY, booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
 author TEXT NOT NULL CHECK(author IN ('client','owner')),
 kind TEXT NOT NULL CHECK((author='client' AND kind='wish') OR (author='owner' AND kind IN ('update','meeting'))),
 body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 2000),
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS portal_notes_by_booking ON portal_order_notes(booking_id,created_at,id);
CREATE TRIGGER IF NOT EXISTS portal_note_append_only BEFORE UPDATE ON portal_order_notes
BEGIN SELECT RAISE(ABORT,'portal note is append-only'); END;

-- Preserve original notes and existing customer wishes. An edit appends a revision.
CREATE TABLE IF NOT EXISTS portal_note_revisions (
 version INTEGER PRIMARY KEY,
 note_id TEXT NOT NULL REFERENCES portal_order_notes(id) ON DELETE CASCADE,
 body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 2000),
 edited_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS portal_note_revisions_latest ON portal_note_revisions(note_id,version DESC);
CREATE TRIGGER IF NOT EXISTS portal_note_revision_only_owner BEFORE INSERT ON portal_note_revisions
WHEN NOT EXISTS(SELECT 1 FROM portal_order_notes WHERE id=NEW.note_id AND author='owner')
BEGIN SELECT RAISE(ABORT,'only owner notes have revisions'); END;
CREATE TRIGGER IF NOT EXISTS portal_note_revisions_append_only BEFORE UPDATE ON portal_note_revisions
BEGIN SELECT RAISE(ABORT,'portal note revision is append-only'); END;

-- Wishes and suggested corrections require explicit approval. The previous text remains agreed until approval.
CREATE TABLE IF NOT EXISTS portal_wish_proposals (
 id TEXT PRIMARY KEY, booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
 note_id TEXT REFERENCES portal_order_notes(id) ON DELETE CASCADE,
 body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 2000),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','declined')),
 created_at TEXT NOT NULL, reviewed_at TEXT,
 CHECK((status='pending') = (reviewed_at IS NULL))
);
CREATE INDEX IF NOT EXISTS portal_wish_proposals_booking ON portal_wish_proposals(booking_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS portal_wish_proposals_revision ON portal_wish_proposals(note_id,reviewed_at DESC,id DESC) WHERE status='approved';
CREATE UNIQUE INDEX IF NOT EXISTS portal_wish_proposals_one_pending_edit ON portal_wish_proposals(note_id) WHERE status='pending' AND note_id IS NOT NULL;
CREATE TRIGGER IF NOT EXISTS portal_wish_proposals_initial_state BEFORE INSERT ON portal_wish_proposals
WHEN NEW.status<>'pending' OR (NEW.note_id IS NOT NULL AND NOT EXISTS(
 SELECT 1 FROM portal_order_notes WHERE id=NEW.note_id AND booking_id=NEW.booking_id AND author='client'))
BEGIN SELECT RAISE(ABORT,'invalid client wish proposal'); END;
CREATE TABLE IF NOT EXISTS portal_wish_review_corrections (
 proposal_id TEXT PRIMARY KEY REFERENCES portal_wish_proposals(id) ON DELETE CASCADE,
 declined_at TEXT NOT NULL, corrected_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS portal_wish_proposals_review_transition BEFORE UPDATE ON portal_wish_proposals
WHEN NOT ((OLD.status='pending' AND NEW.status IN ('approved','declined'))
 OR (OLD.status='declined' AND NEW.status='approved')) OR NEW.id<>OLD.id OR NEW.booking_id<>OLD.booking_id
 OR NEW.note_id IS NOT OLD.note_id OR NEW.body<>OLD.body OR NEW.created_at<>OLD.created_at
BEGIN SELECT RAISE(ABORT,'invalid client wish review'); END;
DROP TRIGGER IF EXISTS portal_wish_proposals_finalize_only;
CREATE TRIGGER IF NOT EXISTS portal_wish_proposals_log_correction AFTER UPDATE OF status ON portal_wish_proposals
WHEN OLD.status='declined' AND NEW.status='approved'
BEGIN
 INSERT INTO portal_wish_review_corrections(proposal_id,declined_at,corrected_at)
 VALUES(NEW.id,OLD.reviewed_at,NEW.reviewed_at);
END;
CREATE TRIGGER IF NOT EXISTS portal_wish_proposals_approve_new AFTER UPDATE OF status ON portal_wish_proposals
WHEN NEW.status='approved' AND NEW.note_id IS NULL
BEGIN
 INSERT INTO portal_order_notes(id,booking_id,author,kind,body,created_at)
 VALUES(NEW.id,NEW.booking_id,'client','wish',NEW.body,NEW.created_at);
END;

-- An agreed total may override the running estimate without changing the original quote.
CREATE TABLE IF NOT EXISTS booking_price_overrides (
 booking_id TEXT PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
 total_cents INTEGER NOT NULL CHECK(typeof(total_cents)='integer' AND total_cents BETWEEN 0 AND 10000000),
 updated_at TEXT NOT NULL
);

-- A trip is shared only after the owner has explicitly chosen the addresses.
CREATE TABLE IF NOT EXISTS trip_group_changes (
 id TEXT PRIMARY KEY, anchor_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
 expected_group TEXT, booking_ids TEXT NOT NULL, changed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS trip_group_members (
 booking_id TEXT PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
 group_id TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS trip_group_member_idx ON trip_group_members(group_id);
CREATE TRIGGER IF NOT EXISTS trip_group_validate BEFORE INSERT ON trip_group_changes
BEGIN
 SELECT CASE WHEN NEW.expected_group IS NOT (SELECT group_id FROM trip_group_members WHERE booking_id=NEW.anchor_id)
  OR NOT EXISTS(SELECT 1 FROM json_each(NEW.booking_ids) WHERE value=NEW.anchor_id)
  OR (SELECT COUNT(*) FROM json_each(NEW.booking_ids))<>(SELECT COUNT(DISTINCT value) FROM json_each(NEW.booking_ids))
  OR (SELECT COUNT(*) FROM json_each(NEW.booking_ids)) NOT BETWEEN 1 AND 30
  OR EXISTS(SELECT 1 FROM trip_group_members g JOIN trip_shares t ON t.booking_id=g.booking_id WHERE g.group_id=NEW.expected_group)
  OR EXISTS(
   SELECT 1 FROM json_each(NEW.booking_ids) selected
   WHERE NOT EXISTS(
    SELECT 1 FROM bookings b JOIN slots s ON s.id=b.slot_id JOIN booking_quotes q ON q.booking_id=b.id
    JOIN bookings anchor ON anchor.id=NEW.anchor_id JOIN slots a ON a.id=anchor.slot_id JOIN booking_quotes aq ON aq.booking_id=anchor.id
    LEFT JOIN booking_details d ON d.booking_id=b.id LEFT JOIN trip_shares t ON t.booking_id=b.id
    LEFT JOIN trip_group_members g ON g.booking_id=b.id
    WHERE b.id=selected.value AND b.status='confirmed' AND d.final_status IS NULL AND t.booking_id IS NULL
    AND b.city<>'Kitee' AND b.city=anchor.city AND substr(s.start_at,1,10)=substr(a.start_at,1,10)
    AND json_extract(q.snapshot,'$.mode')=json_extract(aq.snapshot,'$.mode')
    AND json_extract(q.snapshot,'$.remote')=0 AND json_extract(q.snapshot,'$.travel') IS NOT NULL
    AND COALESCE(json_extract(q.snapshot,'$.giftCoversTravel'),0)=0
    AND (g.group_id IS NULL OR g.group_id=NEW.expected_group)
   )
  ) THEN RAISE(ABORT,'trip group changed') END;
END;
CREATE TRIGGER IF NOT EXISTS trip_group_apply AFTER INSERT ON trip_group_changes
BEGIN
 DELETE FROM trip_group_members WHERE group_id=NEW.expected_group;
 INSERT INTO trip_group_members(booking_id,group_id)
 SELECT value,NEW.id FROM json_each(NEW.booking_ids)
 WHERE json_array_length(NEW.booking_ids)>1;
END;
-- Moving the visit to another calendar day removes only that address from its trip.
CREATE TRIGGER IF NOT EXISTS trip_group_unlink_on_day_move AFTER INSERT ON booking_moves
WHEN substr(NEW.old_start,1,10)<>substr(NEW.new_start,1,10)
BEGIN
 DELETE FROM trip_group_members WHERE booking_id=NEW.booking_id;
END;

-- Cash receipts are immutable. Corrections get a new number and refer to the prior receipt.
CREATE TABLE IF NOT EXISTS cash_receipts (
 number INTEGER PRIMARY KEY AUTOINCREMENT, booking_id TEXT NOT NULL REFERENCES bookings(id),
 replaces INTEGER UNIQUE REFERENCES cash_receipts(number), document TEXT NOT NULL,
 cash_cents INTEGER NOT NULL CHECK(typeof(cash_cents)='integer' AND cash_cents>0),
 issued_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS cash_receipts_by_booking ON cash_receipts(booking_id,number DESC);
CREATE TRIGGER IF NOT EXISTS cash_receipt_keep_original BEFORE UPDATE ON cash_receipts
BEGIN SELECT RAISE(ABORT,'cash receipt is immutable'); END;
CREATE TRIGGER IF NOT EXISTS cash_receipt_prevent_delete BEFORE DELETE ON cash_receipts
BEGIN SELECT RAISE(ABORT,'cash receipt is immutable'); END;
-- Optional post-visit customer affirmation; independent of all payment data.
CREATE TABLE IF NOT EXISTS customer_visit_acknowledgements (
 booking_id TEXT PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
 confirmed_at TEXT NOT NULL, statement_version TEXT NOT NULL DEFAULT 'visit-no-current-issues-v1'
);
CREATE TRIGGER IF NOT EXISTS customer_visit_ack_completed_only BEFORE INSERT ON customer_visit_acknowledgements
WHEN NOT EXISTS (
 SELECT 1 FROM bookings b JOIN booking_details d ON d.booking_id=b.id
 WHERE b.id=NEW.booking_id AND b.status='confirmed' AND d.final_status='completed'
)
BEGIN SELECT RAISE(ABORT,'visit not completed'); END;
CREATE TRIGGER IF NOT EXISTS customer_visit_ack_immutable BEFORE UPDATE ON customer_visit_acknowledgements
BEGIN SELECT RAISE(ABORT,'visit acknowledgement is immutable'); END;

-- Track only authenticated actions, not email pixels, IP addresses or devices.
CREATE TABLE IF NOT EXISTS portal_account_activity (
 email TEXT PRIMARY KEY, signed_in_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS portal_order_opened (
 booking_id TEXT PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
 opened_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS portal_note_acknowledgements (
 note_id TEXT PRIMARY KEY REFERENCES portal_order_notes(id) ON DELETE CASCADE,
 version INTEGER NOT NULL, acknowledged_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS portal_note_mail (
 note_id TEXT PRIMARY KEY REFERENCES portal_order_notes(id) ON DELETE CASCADE,
 version INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN ('sent','failed','skipped'))
);

-- Small authenticated revision counters; updates use the same transaction as the source row.
CREATE TABLE IF NOT EXISTS admin_live_revisions (category TEXT PRIMARY KEY, version INTEGER NOT NULL);
CREATE TRIGGER IF NOT EXISTS admin_live_orders_bookings_insert AFTER INSERT ON bookings
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_bookings_update AFTER UPDATE ON bookings
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_bookings_delete AFTER DELETE ON bookings
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_booking_details_insert AFTER INSERT ON booking_details
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_booking_details_update AFTER UPDATE ON booking_details
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_booking_details_delete AFTER DELETE ON booking_details
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_booking_quotes_insert AFTER INSERT ON booking_quotes
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_booking_quotes_update AFTER UPDATE ON booking_quotes
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_booking_quotes_delete AFTER DELETE ON booking_quotes
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_booking_program_insert AFTER INSERT ON booking_program
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_booking_program_update AFTER UPDATE ON booking_program
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_booking_program_delete AFTER DELETE ON booking_program
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_slots_insert AFTER INSERT ON slots
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_slots_update AFTER UPDATE ON slots
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_slots_delete AFTER DELETE ON slots
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_booking_receipt_mail_insert AFTER INSERT ON booking_receipt_mail
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_booking_receipt_mail_update AFTER UPDATE ON booking_receipt_mail
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_booking_receipt_mail_delete AFTER DELETE ON booking_receipt_mail
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_portal_verified_bookings_insert AFTER INSERT ON portal_verified_bookings
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_portal_verified_bookings_update AFTER UPDATE ON portal_verified_bookings
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_portal_verified_bookings_delete AFTER DELETE ON portal_verified_bookings
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_trip_shares_insert AFTER INSERT ON trip_shares
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_trip_shares_update AFTER UPDATE ON trip_shares
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_trip_shares_delete AFTER DELETE ON trip_shares
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_booking_bonuses_insert AFTER INSERT ON booking_bonuses
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_booking_bonuses_update AFTER UPDATE ON booking_bonuses
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_booking_bonuses_delete AFTER DELETE ON booking_bonuses
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_gift_redemptions_insert AFTER INSERT ON gift_redemptions
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_gift_redemptions_update AFTER UPDATE ON gift_redemptions
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_gift_redemptions_delete AFTER DELETE ON gift_redemptions
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_gift_codes_insert AFTER INSERT ON gift_codes
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_gift_codes_update AFTER UPDATE ON gift_codes
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_gift_codes_delete AFTER DELETE ON gift_codes
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_cash_receipts_insert AFTER INSERT ON cash_receipts
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_cash_receipts_update AFTER UPDATE ON cash_receipts
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_cash_receipts_delete AFTER DELETE ON cash_receipts
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_prepayment_requests_insert AFTER INSERT ON prepayment_requests
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_prepayment_requests_update AFTER UPDATE ON prepayment_requests
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_prepayment_requests_delete AFTER DELETE ON prepayment_requests
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_stripe_checkouts_insert AFTER INSERT ON stripe_checkouts
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_stripe_checkouts_update AFTER UPDATE ON stripe_checkouts
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_stripe_checkouts_delete AFTER DELETE ON stripe_checkouts
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_invoices_insert AFTER INSERT ON invoices
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_invoices_update AFTER UPDATE ON invoices
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_invoices_delete AFTER DELETE ON invoices
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_video_video_orders_insert AFTER INSERT ON video_orders
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('video',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_video_video_orders_update AFTER UPDATE ON video_orders
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('video',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_video_video_orders_delete AFTER DELETE ON video_orders
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('video',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_finance_invoices_insert AFTER INSERT ON invoices
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('finance',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_finance_invoices_update AFTER UPDATE ON invoices
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('finance',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_finance_invoices_delete AFTER DELETE ON invoices
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('finance',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_finance_prepayment_requests_insert AFTER INSERT ON prepayment_requests
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('finance',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_finance_prepayment_requests_update AFTER UPDATE ON prepayment_requests
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('finance',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_finance_prepayment_requests_delete AFTER DELETE ON prepayment_requests
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('finance',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_finance_cash_receipts_insert AFTER INSERT ON cash_receipts
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('finance',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_finance_cash_receipts_update AFTER UPDATE ON cash_receipts
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('finance',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_finance_cash_receipts_delete AFTER DELETE ON cash_receipts
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('finance',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_mail_messages_insert AFTER INSERT ON messages
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('mail',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_mail_messages_update AFTER UPDATE ON messages
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('mail',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_mail_messages_delete AFTER DELETE ON messages
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('mail',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_mail_mailbox_meta_insert AFTER INSERT ON mailbox_meta
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('mail',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_mail_mailbox_meta_update AFTER UPDATE ON mailbox_meta
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('mail',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_mail_mailbox_meta_delete AFTER DELETE ON mailbox_meta
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('mail',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_booking_price_overrides_insert AFTER INSERT ON booking_price_overrides
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_booking_price_overrides_update AFTER UPDATE ON booking_price_overrides
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_booking_price_overrides_delete AFTER DELETE ON booking_price_overrides
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_trip_group_changes_insert AFTER INSERT ON trip_group_changes
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_trip_group_changes_update AFTER UPDATE ON trip_group_changes
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_trip_group_changes_delete AFTER DELETE ON trip_group_changes
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_trip_group_members_insert AFTER INSERT ON trip_group_members
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_trip_group_members_update AFTER UPDATE ON trip_group_members
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_trip_group_members_delete AFTER DELETE ON trip_group_members
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_portal_wish_proposals_insert AFTER INSERT ON portal_wish_proposals
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_portal_wish_proposals_update AFTER UPDATE ON portal_wish_proposals
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_portal_wish_proposals_delete AFTER DELETE ON portal_wish_proposals
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_portal_order_notes_insert AFTER INSERT ON portal_order_notes
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_portal_order_notes_update AFTER UPDATE ON portal_order_notes
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_orders_portal_order_notes_delete AFTER DELETE ON portal_order_notes
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;

-- Owner trash preserves records until a separate permanent deletion.
CREATE TABLE IF NOT EXISTS booking_trash (
 booking_id TEXT PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
 trashed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS video_order_trash (
 order_id TEXT PRIMARY KEY REFERENCES video_orders(id) ON DELETE CASCADE,
 trashed_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS booking_restore_reserve AFTER UPDATE OF final_status ON booking_details
WHEN OLD.final_status IN('cancelled','completed') AND NEW.final_status IS NULL
BEGIN
 UPDATE slots SET status='reserved',booking_id=NEW.booking_id
 WHERE id=(SELECT slot_id FROM bookings WHERE id=NEW.booking_id AND status='confirmed');
END;
CREATE TRIGGER IF NOT EXISTS admin_live_booking_trash_insert AFTER INSERT ON booking_trash
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_booking_trash_delete AFTER DELETE ON booking_trash
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('orders',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_video_order_trash_insert AFTER INSERT ON video_order_trash
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('video',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER IF NOT EXISTS admin_live_video_order_trash_delete AFTER DELETE ON video_order_trash
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('video',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;

-- Private bookkeeping only. Importing or marking does not send anything to customers.
CREATE TABLE IF NOT EXISTS finance_imports (
 id TEXT PRIMARY KEY, number TEXT NOT NULL, number_key TEXT NOT NULL UNIQUE,
 pdf_sha256 TEXT NOT NULL UNIQUE, pdf_base64 TEXT NOT NULL CHECK(length(pdf_base64) BETWEEN 16 AND 1398104),
 buyer TEXT NOT NULL, issued_on TEXT NOT NULL,
 amount_cents INTEGER NOT NULL CHECK(typeof(amount_cents)='integer' AND amount_cents BETWEEN 1 AND 10000000),
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS finance_video_invoice_links (
 video_order_id TEXT PRIMARY KEY REFERENCES video_orders(id),
 invoice_id TEXT NOT NULL REFERENCES finance_imports(id)
);
CREATE INDEX IF NOT EXISTS finance_video_invoice_links_invoice ON finance_video_invoice_links(invoice_id);
CREATE TRIGGER IF NOT EXISTS finance_video_keep_document BEFORE DELETE ON video_orders
WHEN EXISTS(SELECT 1 FROM finance_video_invoice_links WHERE video_order_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'video order financial lock'); END;
CREATE TABLE IF NOT EXISTS finance_import_payments (
 import_id TEXT PRIMARY KEY REFERENCES finance_imports(id),
 paid_on TEXT, recorded_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS finance_final_bank_payments (
 invoice_number INTEGER PRIMARY KEY REFERENCES invoices(number),
 paid_on TEXT, recorded_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS finance_video_link_active BEFORE INSERT ON finance_video_invoice_links
WHEN NOT EXISTS(SELECT 1 FROM video_orders WHERE id=NEW.video_order_id AND status NOT IN('cancelled','declined') AND NOT EXISTS(SELECT 1 FROM video_order_trash WHERE order_id=NEW.video_order_id))
BEGIN SELECT RAISE(ABORT,'unavailable finance video'); END;
CREATE TRIGGER IF NOT EXISTS admin_live_finance_imports_insert AFTER INSERT ON finance_imports
BEGIN INSERT INTO admin_live_revisions(category,version) VALUES('finance',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1; END;
CREATE TRIGGER IF NOT EXISTS admin_live_finance_import_payment_insert AFTER INSERT ON finance_import_payments
BEGIN INSERT INTO admin_live_revisions(category,version) VALUES('finance',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1; END;
CREATE TRIGGER IF NOT EXISTS admin_live_finance_import_payment_update AFTER UPDATE ON finance_import_payments
BEGIN INSERT INTO admin_live_revisions(category,version) VALUES('finance',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1; END;
CREATE TRIGGER IF NOT EXISTS admin_live_finance_final_payment_insert AFTER INSERT ON finance_final_bank_payments
BEGIN INSERT INTO admin_live_revisions(category,version) VALUES('finance',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1; END;
CREATE TRIGGER IF NOT EXISTS admin_live_finance_final_payment_update AFTER UPDATE ON finance_final_bank_payments
BEGIN INSERT INTO admin_live_revisions(category,version) VALUES('finance',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1; END;

-- Exact, owner-designated synthetic orders; no name/email heuristics and no changes to source records.
CREATE TABLE IF NOT EXISTS finance_test_order_exclusions (
 order_id TEXT PRIMARY KEY, reason TEXT NOT NULL
);
INSERT INTO finance_test_order_exclusions(order_id,reason) VALUES
 ('c74040e4-3b25-4722-9022-20c0bc5e44e6','Ilya promo-code test'),
 ('c0c9cf29-438b-468d-95f4-ce4aa02e38a2','Jessica confirmed gift test'),
 ('22552dfa-507f-437c-b3e0-d079599c6c2d','Jessica pending/extra test')
 ON CONFLICT DO NOTHING;

CREATE TRIGGER IF NOT EXISTS admin_live_test_order_insert AFTER INSERT ON finance_test_order_exclusions
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('finance',1),('orders',1),('video',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;

CREATE TRIGGER IF NOT EXISTS admin_live_test_order_delete AFTER DELETE ON finance_test_order_exclusions
BEGIN
 INSERT INTO admin_live_revisions(category,version) VALUES('finance',1),('orders',1),('video',1)
 ON CONFLICT(category) DO UPDATE SET version=version+1;
END;

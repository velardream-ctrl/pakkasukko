import {requestEmail,siteUrl} from './request-email.js';

// Resend retains an idempotency key for 24 hours. Leave a margin for in-flight requests.
const retryWindow = 23 * 60 * 60 * 1000;

export async function dispatchReceipt(env, id, stage, recipient, mac) {
  const now = Date.now();
  const preview = recipient === 'owner';
  const stateColumn = preview ? 'preview_state' : 'state';
  const attempt = preview ? 'preview_first_attempt' : 'first_attempt';
  const claim = await env.DB.prepare(`UPDATE booking_receipt_mail
    SET ${attempt}=COALESCE(${attempt},?), expires=CASE WHEN expires=0 AND ? THEN ? ELSE expires END
    WHERE booking_id=? AND stage=? AND ${stateColumn}!='accepted'
    AND EXISTS(SELECT 1 FROM bookings b LEFT JOIN booking_details d ON d.booking_id=b.id
      WHERE b.id=booking_receipt_mail.booking_id AND b.status='pending' AND d.final_status IS NULL)
    AND (stage='confirmed' OR ((expires=0 OR expires>?) AND NOT EXISTS(
      SELECT 1 FROM booking_receipt_mail done WHERE done.booking_id=? AND done.stage='confirmed')))
    AND (${attempt} IS NULL OR ${attempt}>?)`)
    .bind(now, !preview && stage==='verify' ? 1 : 0, now+48*3600000, id, stage, now, id, now - retryWindow).run();
  if (!claim.meta.changes) {
    const row = await env.DB.prepare(`SELECT ${stateColumn} AS state FROM booking_receipt_mail WHERE booking_id=? AND stage=?`).bind(id,stage).first();
    return row?.state === 'accepted' ? 'accepted' : 'blocked';
  }
  const booking = await env.DB.prepare('SELECT b.email,m.program,m.expires FROM bookings b JOIN booking_receipt_mail m ON m.booking_id=b.id WHERE b.id=? AND m.stage=?').bind(id,stage).first();
  if (!booking) return 'blocked';
  let state = 'failed';
  try {
    const payload = id+'.'+booking.expires;
    const token = preview ? 'preview' : payload+'.'+await mac(env.SESSION_SECRET,'booking-confirm/'+payload);
    const message = requestEmail(stage, booking.program, siteUrl+'/confirm-request.html#'+token);
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: 'Bearer ' + env.RESEND_API_KEY,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'booking-receipt/' + recipient + '/' + stage + '/' + id,
      },
      body: JSON.stringify({from: env.FROM_EMAIL, to: [preview ? env.OWNER_EMAIL : booking.email], ...message}),
    });
    if (response.ok) state = 'accepted';
  } catch {
    // A timeout may follow acceptance. Every retry uses the same provider key.
  }
  await env.DB.prepare(`UPDATE booking_receipt_mail SET ${stateColumn}=? WHERE booking_id=? AND stage=? AND ${stateColumn}!='accepted'`)
    .bind(state, id, stage).run();
  return state;
}

export function receiptStatusSql(preview = false) {
  const state = preview ? 'mail.preview_state' : 'mail.state';
  const attempt = preview ? 'mail.preview_first_attempt' : 'mail.first_attempt';
  return `CASE WHEN ${state}!='accepted' AND (
    (mail.stage='verify' AND mail.expires>0 AND mail.expires<=unixepoch()*1000)
    OR ${attempt} <= unixepoch()*1000 - ${retryWindow})
    THEN 'review' ELSE ${state} END`;
}

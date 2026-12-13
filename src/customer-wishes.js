const formatDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Helsinki',year:'numeric',month:'2-digit',day:'2-digit'});

export function wishWindow(start,status,finalStatus,now=new Date()){
 const visit=String(start||'').slice(0,10);
 const today=formatDay.format(now);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(visit))return {can_edit:false,deadline:null,visit_day:false};
 const deadline=new Date(Date.parse(visit+'T00:00:00Z')-86400000).toISOString().slice(0,10);
 return {can_edit:!finalStatus&&['pending','confirmed'].includes(status)&&today<visit,
  deadline,visit_day:today===visit,today};
}

const bookingOpen=`EXISTS(SELECT 1 FROM bookings b LEFT JOIN booking_details d ON d.booking_id=b.id
 WHERE b.id=p.booking_id AND b.status IN ('pending','confirmed') AND d.final_status IS NULL)`;
const notSuperseded=`(p.note_id IS NULL OR NOT EXISTS(
 SELECT 1 FROM portal_wish_proposals newer WHERE newer.booking_id=p.booking_id AND newer.note_id=p.note_id
 AND newer.rowid>p.rowid))`;
const canCorrect=`p.status='declined' AND `+bookingOpen+` AND `+notSuperseded;

export async function listWishProposals(db,id,ownerView=false){
 const correction=ownerView?', ('+canCorrect+') AS can_correct':'';
 const rows=await db.prepare(`SELECT p.id,p.note_id AS target_note_id,p.body,p.status,p.created_at,p.reviewed_at`
 +correction+` FROM portal_wish_proposals p WHERE p.booking_id=? ORDER BY p.created_at DESC,p.id DESC LIMIT 200`).bind(id).all();
 return rows.results||[];
}

export async function correctDeclinedWish(db,booking,proposal,now=new Date()){
 const result=await db.prepare(`UPDATE portal_wish_proposals AS p SET status='approved',reviewed_at=? WHERE p.id=? AND p.booking_id=? AND `+canCorrect)
  .bind(now.toISOString(),proposal,booking).run();
 return result.meta.changes===1;
}

export async function submitWishProposal(db,{id,noteId,body},currentEmail,bookingTables,owns,now=new Date()){
 const requestId=crypto.randomUUID();
 const today=formatDay.format(now);
 const result=await db.prepare(`INSERT INTO portal_wish_proposals(id,booking_id,note_id,body,created_at)
  SELECT ?,b.id,?,?,?`+bookingTables+` WHERE b.id=? AND `+owns+`
  AND b.status IN ('pending','confirmed') AND d.final_status IS NULL AND substr(s.start_at,1,10)>?
  AND (SELECT COUNT(*) FROM portal_wish_proposals WHERE booking_id=b.id)<200
  AND ((? IS NULL AND ((SELECT COUNT(*) FROM portal_order_notes WHERE booking_id=b.id AND author='client')
    +(SELECT COUNT(*) FROM portal_wish_proposals WHERE booking_id=b.id AND note_id IS NULL AND status='pending'))<80)
    OR EXISTS(SELECT 1 FROM portal_order_notes n WHERE n.id=? AND n.booking_id=b.id AND n.author='client'))
  ON CONFLICT DO NOTHING`).bind(requestId,noteId,body,now.toISOString(),id,currentEmail,today,noteId,noteId).run();
 return result.meta.changes===1;
}

export async function reviewWishProposal(db,booking,proposal,decision,now=new Date()){
 const result=await db.prepare(`UPDATE portal_wish_proposals SET status=?,reviewed_at=? WHERE id=? AND booking_id=? AND status='pending'
  AND (?='declined' OR EXISTS(SELECT 1 FROM bookings b LEFT JOIN booking_details d ON d.booking_id=b.id
  WHERE b.id=portal_wish_proposals.booking_id AND b.status IN ('pending','confirmed') AND d.final_status IS NULL))`)
  .bind(decision,now.toISOString(),proposal,booking,decision).run();
 return result.meta.changes===1;
}

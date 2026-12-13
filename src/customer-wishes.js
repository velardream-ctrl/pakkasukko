const formatDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Helsinki',year:'numeric',month:'2-digit',day:'2-digit'});

export function wishWindow(start,status,finalStatus,now=new Date()){
 const visit=String(start||'').slice(0,10);
 const today=formatDay.format(now);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(visit))return {can_edit:false,deadline:null,visit_day:false};
 const deadline=new Date(Date.parse(visit+'T00:00:00Z')-86400000).toISOString().slice(0,10);
 return {can_edit:!finalStatus&&['pending','confirmed'].includes(status)&&today<visit,
  deadline,visit_day:today===visit,today};
}

export async function listWishProposals(db,id){
 const rows=await db.prepare(`SELECT id,note_id AS target_note_id,body,status,created_at,reviewed_at
 FROM portal_wish_proposals WHERE booking_id=? ORDER BY created_at DESC,id DESC LIMIT 200`).bind(id).all();
 return rows.results||[];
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

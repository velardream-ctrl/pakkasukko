const localStamp=new Intl.DateTimeFormat('sv-SE',{
 timeZone:'Europe/Helsinki',year:'numeric',month:'2-digit',day:'2-digit',
 hour:'2-digit',minute:'2-digit',hourCycle:'h23'
});

export function bookingBonusCalendar(now=new Date()){
 const stamp=localStamp.format(now).replace(' ','T');
 const year=Number(stamp.slice(0,4));
 // Finland is on UTC+02:00 at the New Year.
 const cutoff=Date.UTC(year+1,0,1,-2)/1000;
 return {stamp,expires:year+'-12-31',cutoff};
}

// Use the same eligibility predicates to insert the gift and link it; both
// statements run in the same D1 batch, as does a new visit confirmation.
const pendingVisit=`b.status='pending' AND d.final_status IS NULL`;
const confirmedVisit=`b.status='confirmed' AND (d.final_status IS NULL OR d.final_status='completed')`;
function giftStatements(db,bookingId,eligible,now){
 const {expires,cutoff}=bookingBonusCalendar(now);
 const code='BONUS-'+crypto.randomUUID().replaceAll('-','').slice(0,20).toUpperCase();
 const candidate=`FROM bookings b LEFT JOIN booking_details d ON d.booking_id=b.id
  WHERE b.id=? AND `+eligible+`
  AND trim(COALESCE(b.email,''))<>''
  AND NOT EXISTS (SELECT 1 FROM booking_bonuses WHERE source_booking_id=b.id)`;
 return [
  db.prepare(`INSERT INTO gift_codes(code,kind,value,state,expires,created_at)
   SELECT ?,'fixed',500,'gifted',?,? `+candidate)
   .bind(code,expires,now.toISOString(),bookingId),
  db.prepare(`INSERT INTO booking_bonuses(source_booking_id,code,expires_unix)
   SELECT b.id,?,? `+candidate+` AND EXISTS(SELECT 1 FROM gift_codes WHERE code=?)`).bind(code,cutoff,bookingId,code)
 ];
}

// The existing owner-only "Confirm visit" action makes the gift and reserves
// the slot as one transaction. A previously confirmed booking is never filled
// in by a replay of this action; the explicit manual issue button stays available.
export async function confirmBookingWithBonus(db,bookingId,now=new Date()){
 const result=await db.batch([
  ...giftStatements(db,bookingId,pendingVisit,now),
  db.prepare(`UPDATE bookings SET status='confirmed' WHERE id=? AND status='pending'
   AND NOT EXISTS(SELECT 1 FROM booking_details WHERE booking_id=? AND final_status IS NOT NULL)`).bind(bookingId,bookingId)
 ]);
 return result[2].meta.changes===1;
}

// A deliberate one-off activation remains available for an already confirmed visit.
export async function issueBookingBonus(db,bookingId,now=new Date()){
 await db.batch(giftStatements(db,bookingId,confirmedVisit,now));
 return db.prepare(`SELECT a.code,c.expires,c.state FROM booking_bonuses a
  JOIN gift_codes c ON c.code=a.code JOIN bookings b ON b.id=a.source_booking_id
  LEFT JOIN booking_details d ON d.booking_id=b.id
  WHERE b.id=? AND `+confirmedVisit).bind(bookingId).first();
}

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

// Issue only on the owner's explicit acknowledgement of full payment. A completed
// source booking can produce exactly one bonus, even when it used a friend's code.
export async function issueBookingBonus(db,bookingId,now=new Date()){
 const {stamp,expires,cutoff}=bookingBonusCalendar(now);
 const code='BONUS-'+crypto.randomUUID().replaceAll('-','').slice(0,20).toUpperCase();
 await db.batch([
  db.prepare(`INSERT INTO gift_codes(code,kind,value,state,expires,created_at)
   SELECT ?,'fixed',500,'gifted',?,? FROM bookings b
   JOIN booking_details d ON d.booking_id=b.id JOIN slots s ON s.id=b.slot_id
   WHERE b.id=? AND b.status='confirmed' AND d.final_status='completed' AND s.end_at<=?
   AND NOT EXISTS (SELECT 1 FROM booking_bonuses WHERE source_booking_id=b.id)`)
   .bind(code,expires,now.toISOString(),bookingId,stamp),
  db.prepare(`INSERT INTO booking_bonuses(source_booking_id,code,expires_unix)
   SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM gift_codes WHERE code=?)`).bind(bookingId,code,cutoff,code)
 ]);
 return db.prepare(`SELECT a.code,c.expires,c.state FROM booking_bonuses a
  JOIN gift_codes c ON c.code=a.code WHERE a.source_booking_id=?`).bind(bookingId).first();
}

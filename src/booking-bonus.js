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

// The owner can activate one gift for a confirmed booking, independently of
// the visit or payment. Confirming a booking alone does not issue gifts in bulk.
export async function issueBookingBonus(db,bookingId,now=new Date()){
 const {expires,cutoff}=bookingBonusCalendar(now);
 const code='BONUS-'+crypto.randomUUID().replaceAll('-','').slice(0,20).toUpperCase();
 await db.batch([
  db.prepare(`INSERT INTO gift_codes(code,kind,value,state,expires,created_at)
   SELECT ?,'fixed',500,'gifted',?,? FROM bookings b
   LEFT JOIN booking_details d ON d.booking_id=b.id
   WHERE b.id=? AND b.status='confirmed' AND (d.final_status IS NULL OR d.final_status='completed')
   AND trim(COALESCE(b.email,''))<>''
   AND NOT EXISTS (SELECT 1 FROM booking_bonuses WHERE source_booking_id=b.id)`)
   .bind(code,expires,now.toISOString(),bookingId),
  db.prepare(`INSERT INTO booking_bonuses(source_booking_id,code,expires_unix)
   SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM gift_codes WHERE code=?)`).bind(bookingId,code,cutoff,code)
 ]);
 return db.prepare(`SELECT a.code,c.expires,c.state FROM booking_bonuses a
  JOIN gift_codes c ON c.code=a.code JOIN bookings b ON b.id=a.source_booking_id
  LEFT JOIN booking_details d ON d.booking_id=b.id
  WHERE b.id=? AND b.status='confirmed' AND (d.final_status IS NULL OR d.final_status='completed')`).bind(bookingId).first();
}

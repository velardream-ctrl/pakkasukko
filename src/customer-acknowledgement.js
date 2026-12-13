export const customerAcknowledgementStatement='Визитом доволен(а), на момент подтверждения замечаний нет.';

export async function readCustomerAcknowledgement(db,id){
 const record=await db.prepare('SELECT confirmed_at FROM customer_visit_acknowledgements WHERE booking_id=?').bind(id).first();
 return record?{confirmed_at:record.confirmed_at}:null;
}

// The authenticated portal passes shared, server-authored ownership predicates.
// INSERT SELECT tests ownership and the completed state in the same statement.
export async function confirmCustomerAcknowledgement(db,{id,email,bookingTables,owns},now=new Date()){
 await db.prepare(`INSERT INTO customer_visit_acknowledgements(booking_id,confirmed_at)
  SELECT b.id,?`+bookingTables+` WHERE b.id=? AND `+owns+`
  AND b.status='confirmed' AND d.final_status='completed'
  ON CONFLICT(booking_id) DO NOTHING`).bind(now.toISOString(),id,email).run();
 const record=await db.prepare(`SELECT a.confirmed_at`+bookingTables+`
  JOIN customer_visit_acknowledgements a ON a.booking_id=b.id WHERE b.id=? AND `+owns+`
  AND b.status='confirmed' AND d.final_status='completed'`).bind(id,email).first();
 return record?{confirmed_at:record.confirmed_at}:null;
}

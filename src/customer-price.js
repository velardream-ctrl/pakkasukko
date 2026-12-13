import {estimateTripShare} from './trip-cost.js';

const integer=value=>Number.isSafeInteger(value)&&value>=0?value:null;
const totalFields=`SELECT b.status,d.final_status,q.snapshot,t.share,o.total_cents AS override_cents,
 i.document AS invoice,p.amount,p.refunded_amount,(SELECT cash_cents FROM cash_receipts cr WHERE cr.booking_id=b.id ORDER BY number DESC LIMIT 1) AS cash_cents
 FROM bookings b LEFT JOIN booking_details d ON d.booking_id=b.id
 LEFT JOIN booking_quotes q ON q.booking_id=b.id LEFT JOIN trip_shares t ON t.booking_id=b.id
 LEFT JOIN booking_price_overrides o ON o.booking_id=b.id LEFT JOIN invoices i ON i.booking_id=b.id
 LEFT JOIN prepayment_requests p ON p.booking_id=b.id AND p.status IN ('paid','refunded') WHERE b.id=?`;
const eligible=`SELECT b.id FROM bookings b LEFT JOIN booking_details d ON d.booking_id=b.id
 WHERE b.id=? AND b.status IN ('pending','confirmed') AND COALESCE(d.final_status,'')<>'cancelled'
 AND NOT EXISTS(SELECT 1 FROM invoices i WHERE i.booking_id=b.id)
 AND NOT EXISTS(SELECT 1 FROM cash_receipts cr WHERE cr.booking_id=b.id)`;
const parseJson=value=>{try{return JSON.parse(value)||{};}catch{return {};}};
const validId=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);

// Only these amounts/status leave the server; invoicing records and trip participants do not.
export async function readBookingPrice(db,id,{owner=false,ignoreCash=false}={}){
 const b=await db.prepare(totalFields).bind(id).first();
 if(!b)return null;
 const closed=b.final_status==='cancelled'||b.status==='declined';
 const paid=Math.max(0,(integer(b.amount)??0)-(integer(b.refunded_amount)??0));
 const q=parseJson(b.snapshot), invoice=parseJson(b.invoice);
 let total=null,source='unknown',changing=false;
 if(closed)source='closed';
 else if(b.invoice){source='invoice';total=integer(invoice.total);}
 else if(b.override_cents!=null){source='manual';total=integer(b.override_cents);}
 else if(integer(q.total)!==null){
  total=q.total;source=b.share!=null?'departure':'estimate';
  if(integer(q.base)!==null&&integer(b.share)!==null)total=q.base+b.share;
  else if(b.status==='confirmed'&&integer(q.base)!==null){
   const estimate=await estimateTripShare(db,id);
   if(integer(estimate?.share)!==null){changing=true;total=q.base+estimate.share;}
  }
 }
 const prepayment=source==='invoice'?(integer(invoice.advancePaid)??0):paid;
 const due=total===null?null:source==='invoice'?(integer(invoice.remaining)??Math.max(0,total-prepayment)):Math.max(0,total-prepayment);
 const cash=ignoreCash?null:integer(b.cash_cents);
 const display={total_cents:total,due_cents:cash===null||due===null?due:Math.max(0,due-cash),prepaid_cents:prepayment,source:cash===null?source:'cash',trip_may_change:changing,...(cash===null?{}:{cash_paid_cents:cash})};
 return owner?{...display,manual_cents:integer(b.override_cents),editable:!closed&&!b.invoice&&b.cash_cents==null&&['pending','confirmed'].includes(b.status)}:display;
}

export async function ownerBookingPrice(req,url,db,{parse,reply,fail}){
 const input=req.method==='POST'?await parse(req):null;
 const id=req.method==='GET'?url.searchParams.get('id'):input?.id;
 if(!validId(id))return fail('Заявка не найдена.',404);
 if(req.method==='GET'){
  const price=await readBookingPrice(db,id,{owner:true});
  return price?reply({price}):fail('Заявка не найдена.',404);
 }
 if(req.method!=='POST')return fail('Действие недоступно.',405);
 const value=input?.total_cents;
 if(value!==null&&(integer(value)===null||value>10000000))return fail('Укажите сумму в евро с точностью до цента.');
 if(value===null){
  const existing=await db.prepare(eligible).bind(id).first();
  if(!existing)return fail('После выписки счёта, выдачи квитанции или отмены заявки сумму менять нельзя.',409);
  await db.prepare(`DELETE FROM booking_price_overrides WHERE booking_id=? AND booking_id IN (${eligible})`).bind(id,id).run();
 }else{
  const result=await db.prepare(`INSERT INTO booking_price_overrides(booking_id,total_cents,updated_at)
   SELECT b.id,?,? FROM (${eligible}) b WHERE 1
   ON CONFLICT(booking_id) DO UPDATE SET total_cents=excluded.total_cents,updated_at=excluded.updated_at`)
   .bind(value,new Date().toISOString(),id).run();
  if(!result.meta.changes)return fail('После выписки счёта, выдачи квитанции или отмены заявки сумму менять нельзя.',409);
 }
 const price=await readBookingPrice(db,id,{owner:true});
 if(!price?.editable)return fail('После выписки счёта, выдачи квитанции или отмены заявки сумму менять нельзя.',409);
 return reply({price});
}

import {readCustomerAcknowledgement} from './customer-acknowledgement.js';
import {readProfile} from './billing.js';
import {readBookingPrice} from './customer-price.js';
import {invoiceService} from '../docs/invoice-service.js';

const localDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Helsinki'});
const clean=(v,max)=>typeof v==='string'&&v.trim().length<=max?v.trim().replace(/[\u0000-\u001f]/g,' '):'';
const validId=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
export const receiptNumber=number=>'PK-K-'+String(number).padStart(6,'0');
export async function latestCashReceipt(db,id){
 return db.prepare('SELECT number,replaces,document,cash_cents,issued_at FROM cash_receipts WHERE booking_id=? ORDER BY number DESC LIMIT 1').bind(id).first();
}
export async function cashReceiptPdf(row,env,origin,ackBookingId=null){
 const {makeCashReceiptPDF}=await import('./cash-receipt-pdf.js');
 const ack=ackBookingId?await readCustomerAcknowledgement(env.DB,ackBookingId):null;
 const bytes=await makeCashReceiptPDF(JSON.parse(row.document),receiptNumber(row.number),env,origin,ack);
 return new Response(bytes,{headers:{
  'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="'+receiptNumber(row.number)+'.pdf"',
  'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'
 }});
}
const sellerInfo=async(db)=>{
 const p=await readProfile(db);
 const vatRate=String(p.vatRate??'').replace(',','.');
 if(!clean(p.name,200)||!clean(p.address,350)||!/^\d{7}-\d$/.test(p.businessId)||
  !/^\d{1,2}(\.\d{1,2})?$/.test(vatRate)||(+vatRate===0&&!clean(p.vatNote,350)))return null;
 return {name:p.name,businessId:p.businessId,address:p.address,contact:clean(p.contact,250),vatRate:+vatRate,vatNote:clean(p.vatNote,350)};
};
const bookingLookup=db=>db.prepare(`SELECT b.id,b.status,b.service,b.city,b.address,d.final_status,s.start_at,q.snapshot,
 EXISTS(SELECT 1 FROM invoices i WHERE i.booking_id=b.id) AS invoice,
 (SELECT total_cents FROM booking_price_overrides WHERE booking_id=b.id) AS manual_cents
 FROM bookings b JOIN slots s ON s.id=b.slot_id LEFT JOIN booking_details d ON d.booking_id=b.id
 LEFT JOIN booking_quotes q ON q.booking_id=b.id WHERE b.id=?`);
const receiptLink=id=>'/api/admin/bookings/cash-receipt/pdf?id='+encodeURIComponent(id);

export async function ownerCashReceipt(req,env,url,{parse,reply,fail}){
 const db=env.DB;
 const input=req.method==='POST'?await parse(req):null;
 const id=req.method==='GET'?url.searchParams.get('id'):input?.id;
 if(!validId(id))return fail('Заявка не найдена.',404);
 const row=await bookingLookup(db).bind(id).first();
 if(!row)return fail('Заявка не найдена.',404);
 const active=await latestCashReceipt(db,id);
 if(url.pathname.endsWith('/pdf')&&req.method==='GET'){
  const n=url.searchParams.get('number');
  const found=n&&/^\d{1,10}$/.test(n)
   ?await db.prepare('SELECT number,document FROM cash_receipts WHERE booking_id=? AND number=?').bind(id,Number(n)).first():active;
  return found?cashReceiptPdf(found,env,url.origin,found.number===active?.number?id:null):fail('Квитанции ещё нет.',404);
 }
 const draftDay=localDay.format(new Date()),serviceDay=row.start_at.slice(0,10);
 const approved=await readBookingPrice(db,id,{ignoreCash:true});
 const q=row.snapshot?JSON.parse(row.snapshot):{};
 const p=await sellerInfo(db);
 const visit=invoiceService(row.service,q.remote,q);
 const activeDoc=active?JSON.parse(active.document):null;
 const fields=activeDoc?{address:activeDoc.serviceAddress,serviceFi:activeDoc.serviceFi,serviceRu:activeDoc.serviceRu,paidOn:activeDoc.paidOn}:
  {address:[row.address,row.city].filter(Boolean).join(', '),serviceFi:visit.fi,serviceRu:visit.ru,paidOn:draftDay};
 let blocker='';
 if(!active&&row.invoice)blocker='Для этого заказа уже выписан счёт. Эта квитанция предназначена для оплаты без счёта.';
 else if(!active&&serviceDay>draftDay)blocker='Визит запланирован на '+serviceDay.split('-').reverse().join('.')+'. Квитанцию нельзя оформить заранее, даже если заказ уже отмечен «Выполнено». Выпустите её после визита и получения наличных.';
 else if(!active&&(row.status!=='confirmed'||row.final_status!=='completed'))blocker='После визита отметьте заказ «Выполнено».';
 else if(!active&&!p)blocker='Заполните имя продавца, адрес, Y-tunnus и данные ALV в настройках счетов.';
 else if(!active&&!approved?.due_cents)blocker='Нет положительной суммы к оплате. Проверьте сумму заказа и предоплату.';
 else if(!active&&approved.trip_may_change)blocker='Сначала зафиксируйте выезд и итоговую стоимость дороги.';
 if(req.method==='GET'){
  const history=active?(await db.prepare('SELECT number,replaces FROM cash_receipts WHERE booking_id=? ORDER BY number DESC LIMIT 25').bind(id).all()).results||[]:[];
  return reply({fields,serviceDay,draftDay,blocker,acknowledgement:await readCustomerAcknowledgement(db,id),cash_cents:active?.cash_cents??approved?.due_cents??null,
   receipt:active?{number:active.number,label:receiptNumber(active.number),url:receiptLink(id)}:null,
   history:history.slice(1).map(r=>({label:receiptNumber(r.number),url:receiptLink(id)+'&number='+r.number}))});
 }
 if(req.method!=='POST')return fail('Действие недоступно.',405);
 if(blocker)return fail(blocker,409);
 if(input?.acknowledgedCash!==true)return fail('Подтвердите получение наличных.');
 const replaces=input?.replaces??null;
 if(replaces!==(active?.number??null))return fail('Квитанция изменилась в другом окне. Обновите заявку.',409);
 const {paidOn}=input;
 const address=clean(input?.address,300),serviceFi=clean(input?.serviceFi,200),serviceRu=clean(input?.serviceRu,200);
 if(!address||!serviceFi||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(paidOn||'')||paidOn<serviceDay||paidOn>draftDay||
  !Number.isFinite(Date.parse(paidOn+'T12:00:00Z'))||new Date(paidOn+'T12:00:00Z').toISOString().slice(0,10)!==paidOn)
  return fail('Укажите услугу, адрес и фактическую дату оплаты, не раньше визита и не позже сегодняшнего дня.');
 const cash=active?.cash_cents??approved.due_cents;
 if(input?.expected_cash_cents!==cash)return fail('Сумма изменилась. Обновите заявку и подтвердите полученные наличные заново.',409);
 const seller=activeDoc?.seller??p;
 const tax=cash-Math.round(cash/(1+seller.vatRate/100));
 const doc={seller,serviceAddress:address,serviceFi,serviceRu,serviceDay,paidOn,issued:draftDay,cash,tax,
  replaces:active?receiptNumber(active.number):null};
 const result=await db.prepare(`INSERT INTO cash_receipts(booking_id,replaces,document,cash_cents,issued_at)
  SELECT b.id,?,?,?,? FROM bookings b JOIN booking_details d ON d.booking_id=b.id
  WHERE b.id=? AND b.status='confirmed' AND d.final_status='completed'
  AND NOT EXISTS(SELECT 1 FROM invoices WHERE booking_id=b.id)
  AND (SELECT MAX(number) FROM cash_receipts WHERE booking_id=b.id) IS ?
  AND (? IS NOT NULL OR (
   (SELECT total_cents FROM booking_price_overrides WHERE booking_id=b.id) IS ?
   AND COALESCE((SELECT amount-refunded_amount FROM prepayment_requests WHERE booking_id=b.id AND status IN ('paid','refunded')),0)=?
  ))`)
  .bind(replaces,JSON.stringify(doc),cash,new Date().toISOString(),id,replaces,replaces,row.manual_cents??null,approved.prepaid_cents).run();
 if(!result.meta.changes)return fail('Заказ или квитанция изменились. Обновите страницу.',409);
 const fresh=await latestCashReceipt(db,id);
 return reply({receipt:{number:fresh.number,label:receiptNumber(fresh.number),url:receiptLink(id)}},201);
}

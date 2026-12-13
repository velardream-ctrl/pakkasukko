import {financeTripSharesCTE} from './trip-cost.js';
const ROOT='/api/admin/finance';
const PDF_LIMIT=1024*1024;
const JSON_LIMIT=Math.ceil(PDF_LIMIT/3)*4+12000;
const campaign={from:'2026-12-01',to:'2027-01-31'};
const isoDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Helsinki'});
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const day=value=>typeof value==='string'&&/^20\d\d-\d\d-\d\d$/.test(value)&&new Date(value+'T00:00:00Z').toJSON()?.slice(0,10)===value;
const local=value=>day(value)?value:value&&Number.isFinite(+new Date(value))?isoDay.format(new Date(value)):null;
const cents=value=>Number.isSafeInteger(value)&&value>=0?value:0;
const documented=raw=>{try{return JSON.parse(raw)||{};}catch{return {};}};
const trim=(v,max)=>typeof v==='string'&&v.trim().length<=max?v.trim().replace(/[\x00-\x1f\x7f]/g,''):'';
const normalizeNumber=value=>value.normalize('NFKC').toUpperCase().replace(/\s+/gu,'');
const known=value=>Number.isSafeInteger(value)&&value>=0?value:null;
const range=(value,from,to)=>Boolean(value)&&(!from||value>=from)&&(!to||value<=to);

async function smallJSON(req,limit){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('Content-Type')||''))return null;
 if(!req.body||Number(req.headers.get('content-length'))>limit)return null;
 const reader=req.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let n=0,value='';
 try{
  for(;;){
   const {done,value:part}=await reader.read();if(done)break;
   n+=part.byteLength;if(n>limit){await reader.cancel();return null;}
   value+=decoder.decode(part,{stream:true});
  }
  return JSON.parse(value+decoder.decode());
 }catch{return null;}finally{reader.releaseLock();}
}
async function pdfBytes(base64){
 if(typeof base64!=='string'||base64.length<16||base64.length>Math.ceil(PDF_LIMIT/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(base64))return null;
 try{
  const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
  if(bytes.length>PDF_LIMIT||new TextDecoder().decode(bytes.slice(0,8)).match(/^%PDF-[12]\.\d$/)===null)return null;
  const {PDFDocument}=await import('pdf-lib');
  const doc=await PDFDocument.load(bytes,{updateMetadata:false,throwOnInvalidObject:true});
  if(doc.getPageCount()<1||doc.getPageCount()>30)return null;
  return bytes;
 }catch{return null;}
}
const asRows=async (db,sql)=>(await db.prepare(sql).all()).results||[];
const bookingURL=(base,op,id)=>'/api/admin/'+base+'/'+op+'?id='+encodeURIComponent(id);
const payment=(value,kind,amount,issued)=>{
 const date=local(value);
 return {amount,date:date||null,day:date||issued,kind};
};
const testExclusion=(alias,key='booking_id')=>`NOT EXISTS(SELECT 1 FROM finance_test_order_exclusions e WHERE e.order_id=${alias}.${key})`;
function exactVideoPrice(value){
 const found=/^(\d{1,6})(?:[,.](\d{1,2}))?\s*(?:€|EUR)$/i.exec(String(value||'').trim());
 return found?Number(found[1])*100+Number((found[2]||'').padEnd(2,'0')):null;
}
async function forecastOrders(db,from,to,received){
 const [visits,videos]=await Promise.all([
  asRows(db,financeTripSharesCTE+` SELECT s.start_at AS service_day,d.final_status,q.snapshot,t.share AS real_share,e.share AS estimate_share,
   o.total_cents AS override_cents,i.document AS invoice,p.amount,p.refunded_amount,
   EXISTS(SELECT 1 FROM cash_receipts cr WHERE cr.booking_id=b.id) AS cash_paid,
   EXISTS(SELECT 1 FROM finance_final_bank_payments fp WHERE fp.invoice_number=i.number) AS bank_paid
   FROM bookings b JOIN slots s ON s.id=b.slot_id LEFT JOIN booking_details d ON d.booking_id=b.id
   LEFT JOIN booking_quotes q ON q.booking_id=b.id LEFT JOIN trip_shares t ON t.booking_id=b.id
   LEFT JOIN estimated e ON e.id=b.id LEFT JOIN booking_price_overrides o ON o.booking_id=b.id
   LEFT JOIN invoices i ON i.booking_id=b.id LEFT JOIN prepayment_requests p ON p.booking_id=b.id AND p.status IN('paid','refunded')
   WHERE b.status='confirmed' AND (d.final_status IS NULL OR d.final_status='completed')
   AND NOT EXISTS(SELECT 1 FROM booking_trash x WHERE x.booking_id=b.id) AND `+testExclusion('b','id')),
  asRows(db,`SELECT v.id,v.status,v.delivery_date,v.price_label,i.id AS invoice_id,i.amount_cents,
   fp.recorded_at AS imported_paid,(EXISTS(SELECT 1 FROM video_order_trash x WHERE x.order_id=v.id)) AS trashed
   FROM video_orders v LEFT JOIN finance_video_invoice_links l ON l.video_order_id=v.id
   LEFT JOIN finance_imports i ON i.id=l.invoice_id LEFT JOIN finance_import_payments fp ON fp.import_id=i.id
   WHERE (v.status IN('confirmed','completed') OR i.id IS NOT NULL) AND `+testExclusion('v','id'))
 ]);
 const summary={received_cents:received,confirmed_due_cents:0,completed_due_cents:0,confirmed_orders:0,completed_orders:0,unknown_price_orders:0};
 const put=(kind,due,count=1)=>{
  if(due===null){summary.unknown_price_orders+=count;return;}
  summary[kind+'_due_cents']+=Math.max(0,due);
 };
 for(const v of visits){
  if(!range(v.service_day.slice(0,10),from,to))continue;
  const kind=v.final_status==='completed'?'completed':'confirmed';summary[kind+'_orders']++;
  if(v.cash_paid||v.bank_paid)continue;
  if(v.invoice){
   const invoice=documented(v.invoice);
   put(kind,known(invoice.remaining)??(known(invoice.total)===null?null:invoice.total-cents(invoice.advancePaid)));continue;
  }
  const q=documented(v.snapshot),share=known(v.real_share)??known(v.estimate_share);
  const gross=known(v.override_cents)??(known(q.base)!==null&&share!==null?q.base+share:known(q.total));
  put(kind,gross===null?null:gross-Math.max(0,cents(v.amount)-cents(v.refunded_amount)));
 }
 const groups=new Map();
 for(const v of videos){
  const kind=v.status==='completed'?'completed':v.status==='confirmed'?'confirmed':null;
  const inPeriod=kind&&!v.trashed&&range(v.delivery_date,from,to);
  if(inPeriod)summary[kind+'_orders']++;
  if(v.invoice_id){
   if(!groups.has(v.invoice_id))groups.set(v.invoice_id,[]);
   groups.get(v.invoice_id).push({...v,kind,inPeriod});
  }else if(inPeriod)put(kind,exactVideoPrice(v.price_label));
 }
 for(const group of groups.values()){
  const inPeriod=group.filter(v=>v.inPeriod);
  if(!inPeriod.length||group[0].imported_paid)continue;
  // A grouped document is one obligation, not one charge per video. Don't guess a partial allocation.
  const kind=inPeriod.every(v=>v.kind==='completed')?'completed':'confirmed';
  put(kind,inPeriod.length===group.length?known(group[0].amount_cents):null,inPeriod.length);
 }
 return {...summary,potential_total_cents:received+summary.confirmed_due_cents+summary.completed_due_cents};
}
export async function financeLedger(db,from,to){
 const [final,cash,advances,refunds,imports,relations]=await Promise.all([
  asRows(db,`SELECT i.number,i.booking_id,i.document,p.paid_on,p.recorded_at FROM invoices i
   LEFT JOIN finance_final_bank_payments p ON p.invoice_number=i.number WHERE `+testExclusion('i')),
  asRows(db,`SELECT r.number,r.booking_id,r.document,r.cash_cents,b.name FROM cash_receipts r JOIN bookings b ON b.id=r.booking_id
   WHERE NOT EXISTS(SELECT 1 FROM cash_receipts newer WHERE newer.booking_id=r.booking_id AND newer.number>r.number) AND `+testExclusion('r')),
  asRows(db,`SELECT a.number,a.booking_id,a.document,a.amount,a.status,a.paid_at,a.issued_at,a.refunded_amount,a.refunded_at,b.name
   FROM prepayment_requests a JOIN bookings b ON b.id=a.booking_id WHERE `+testExclusion('a')),
  asRows(db,`SELECT booking_id,amount,created_at FROM prepayment_events WHERE action='refunded'`),
  asRows(db,`SELECT i.id,i.number,i.buyer,i.issued_on,i.amount_cents,p.paid_on,p.recorded_at FROM finance_imports i
   LEFT JOIN finance_import_payments p ON p.import_id=i.id`),
  asRows(db,`SELECT l.invoice_id,v.id,v.service,v.delivery_date FROM finance_video_invoice_links l JOIN video_orders v ON v.id=l.video_order_id
   ORDER BY v.delivery_date,v.created_at,v.id`)
 ]);
 const refundsByBooking=new Map(),videosByInvoice=new Map();
 for(const event of refunds){
  if(!refundsByBooking.has(event.booking_id))refundsByBooking.set(event.booking_id,[]);
  refundsByBooking.get(event.booking_id).push(event);
 }
 for(const {invoice_id,...video} of relations){
  if(!videosByInvoice.has(invoice_id))videosByInvoice.set(invoice_id,[]);
  videosByInvoice.get(invoice_id).push(video);
 }
 const rows=[...final.map(row=>{
  const d=documented(row.document),amount=cents(d.remaining??Math.max(0,cents(d.total)-cents(d.advancePaid)));
  const received=row.recorded_at?[payment(row.paid_on,'bank',amount,d.issued)]:[];
  return {type:'final',id:row.number,number:String(row.number),buyer:d.buyer,issued:d.issued,amount,total:cents(d.total),received,
   paid:Boolean(row.recorded_at),paid_on:row.paid_on,can_mark:amount>0,
   view:bookingURL('billing','view',row.booking_id),pdf:bookingURL('billing','pdf',row.booking_id)};
 }),...cash.map(row=>{
  const d=documented(row.document),amount=cents(row.cash_cents);
  return {type:'cash',id:row.number,number:'PK-K-'+String(row.number).padStart(6,'0'),buyer:row.name,issued:d.issued,amount,paid:true,paid_on:d.paidOn,
   received:[payment(d.paidOn,'cash',amount,d.issued)],pdf:bookingURL('bookings/cash-receipt','pdf',row.booking_id)+'&number='+row.number};
 }),...advances.map(row=>{
  const d=documented(row.document),issued=local(d.issued)||local(row.issued_at),amount=cents(row.amount),refunded=cents(row.refunded_amount);
  const received=row.status==='paid'||row.status==='refunded'?[payment(row.paid_at,'advance',amount,issued)]:[];
  let allocated=0;
  // Advance status/balance is the source of truth; audit events only distribute the refund by real recorded dates.
  for(const event of (refundsByBooking.get(row.booking_id)||[]).sort((a,b)=>a.created_at.localeCompare(b.created_at))){
   const part=Math.min(cents(event.amount),Math.max(0,refunded-allocated));
   if(part){allocated+=part;received.push(payment(event.created_at,'refund',-part,issued));}
  }
  if(refunded>allocated)received.push(payment(row.refunded_at,'refund',-(refunded-allocated),issued));
  return {type:'advance',id:row.number,number:'A-'+row.number,buyer:row.name,issued,amount,paid:row.status!=='requested',
   refunded,paid_on:local(row.paid_at),received,view:bookingURL('prepayments','view',row.booking_id),pdf:bookingURL('prepayments','pdf',row.booking_id)};
 }),...imports.map(row=>{
  const amount=cents(row.amount_cents);
  return {type:'import',id:row.id,number:row.number,buyer:row.buyer,issued:row.issued_on,amount,paid:Boolean(row.recorded_at),paid_on:row.paid_on,
   received:row.recorded_at?[payment(row.paid_on,'bank',amount,row.issued_on)]:[],can_mark:true,
   videos:videosByInvoice.get(row.id)||[],pdf:ROOT+'/pdf?id='+encodeURIComponent(row.id)};
 })];
 const totals={received_cents:0,refunds_cents:0,undated_cents:0,invoices:0,receipts:0};
 for(const row of rows){
  if(range(row.issued,from,to))totals[row.type==='cash'?'receipts':'invoices']++;
  for(const event of row.received)if(range(event.day,from,to)){
   totals.received_cents+=event.amount;
   if(event.kind==='refund')totals.refunds_cents-=event.amount;
   if(!event.date)totals.undated_cents+=event.amount;
  }
 }
 const matches=rows.filter(row=>range(row.issued,from,to)||row.received.some(e=>range(e.day,from,to)))
  .sort((a,b)=>(b.issued||'').localeCompare(a.issued||'')||String(b.id).localeCompare(String(a.id)));
 return {totals,forecast:await forecastOrders(db,from,to,totals.received_cents),rows:matches.slice(0,400),truncated:matches.length>400,from:from||null,to:to||null};
}

export async function ownerFinance(req,db,url,{reply,fail}){
 const path=url.pathname.slice(ROOT.length+1),method=req.method;
 if(path==='ledger'&&method==='GET'){
  const unrestricted=url.searchParams.get('all')==='1';
  const from=unrestricted?'':url.searchParams.get('from')||campaign.from,to=unrestricted?'':url.searchParams.get('to')||campaign.to;
  if(!unrestricted&&(!day(from)||!day(to)||from>to))return fail('Проверьте начало и конец периода.');
  return reply(await financeLedger(db,from,to));
 }
 if(path==='video-options'&&method==='GET'){
  const rows=await asRows(db,`SELECT v.id,v.name,v.service,v.delivery_date FROM video_orders v
   WHERE v.status NOT IN ('cancelled','declined') AND NOT EXISTS(SELECT 1 FROM video_order_trash t WHERE t.order_id=v.id) AND NOT EXISTS(SELECT 1 FROM finance_video_invoice_links l WHERE l.video_order_id=v.id)
   ORDER BY v.delivery_date DESC,v.created_at ASC LIMIT 250`);
  return reply({orders:rows});
 }
 if(path==='pdf'&&method==='GET'){
  const id=url.searchParams.get('id');if(!uuid(id))return fail('Документ не найден.',404);
  const row=await db.prepare('SELECT pdf_base64 FROM finance_imports WHERE id=?').bind(id).first();
  if(!row)return fail('Документ не найден.',404);
  return new Response(Uint8Array.from(atob(row.pdf_base64),c=>c.charCodeAt(0)),{headers:{
   'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="Pakkasukko-archived-invoice.pdf"',
   'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'",
   'Cross-Origin-Resource-Policy':'same-origin','X-Robots-Tag':'noindex'
  }});
 }
 if(path==='test-order'&&method==='POST'){
  const input=await smallJSON(req,3000);
  if(!input||!uuid(input.id)||!['booking','video'].includes(input.kind)||typeof input.marked!=='boolean')return fail('Выберите заказ и отметку.');
  const id=input.id,isVisit=input.kind==='booking';
  const base=isVisit?'bookings':'video_orders';
  if(!await db.prepare('SELECT 1 FROM '+base+' WHERE id=?').bind(id).first())return fail('Заказ не найден.',404);
  const existing=Boolean(await db.prepare('SELECT 1 FROM finance_test_order_exclusions WHERE order_id=?').bind(id).first());
  if(existing===input.marked)return reply({ok:true});
  const checks=isVisit?[
   ['invoices','booking_id'],['prepayment_requests','booking_id'],['cash_receipts','booking_id'],
   ['stripe_checkouts','booking_id'],['trip_shares','booking_id'],['trip_group_members','booking_id']
  ]:[['finance_video_invoice_links','video_order_id']];
  const eligible='EXISTS(SELECT 1 FROM '+base+' WHERE id=?) AND '+checks.map(([table,key])=>'NOT EXISTS(SELECT 1 FROM '+table+' WHERE '+key+'=?)').join(' AND ');
  const args=[id,...checks.map(()=>id)];
  const change=input.marked
   ?await db.prepare('INSERT INTO finance_test_order_exclusions(order_id,reason) SELECT ?,? WHERE '+eligible+' ON CONFLICT DO NOTHING').bind(id,'owner-marked test',...args).run()
   :await db.prepare('DELETE FROM finance_test_order_exclusions WHERE order_id=? AND '+eligible).bind(id,...args).run();
  return change.meta.changes?reply({ok:true}):fail('Не удалось изменить отметку. Сначала проверьте, не связан ли заказ со счётом, оплатой или группой поездки.',409);
 }
 if((path==='import'||path==='mark-paid')&&method==='POST'){
  const input=await smallJSON(req,path==='import'?JSON_LIMIT:8000),today=isoDay.format(new Date());
  if(!input||typeof input!=='object')return fail('Проверьте данные и размер файла.');
  const paidOn=input.paidOn===''||input.paidOn==null?null:input.paidOn;
  if(paidOn!==null&&(!day(paidOn)||paidOn>today))return fail('Укажите фактическую дату оплаты, не позже сегодняшнего дня.');
  if(path==='mark-paid'){
   if(input.received!==true)return fail('Подтвердите фактическое поступление денег.');
   const imported=input.type==='import',final=input.type==='final';
   if((!imported&&!final)||(imported?!uuid(input.id):!Number.isSafeInteger(input.id)||input.id<1))return fail('Выберите счёт.');
   const row=imported?await db.prepare('SELECT amount_cents FROM finance_imports WHERE id=?').bind(input.id).first():
    await db.prepare('SELECT document FROM invoices WHERE number=?').bind(input.id).first();
   if(!row)return fail('Счёт не найден.',404);
   const d=documented(row.document);
   const amount=imported?row.amount_cents:cents(d.remaining??Math.max(0,cents(d.total)-cents(d.advancePaid)));
   if(amount!==input.expectedCents||!amount)return fail('Сумма изменилась или остатка к оплате нет. Обновите журнал.',409);
   const [table,key]=imported?['finance_import_payments','import_id']:['finance_final_bank_payments','invoice_number'];
   const previous=await db.prepare(`SELECT paid_on,recorded_at FROM ${table} WHERE ${key}=?`).bind(input.id).first();
   if(previous?.paid_on&&previous.paid_on!==paidOn)return fail('Дата оплаты уже сохранена. Запись не изменена.',409);
   const mark=new Date().toISOString();
   await db.prepare(`INSERT INTO ${table}(${key},paid_on,recorded_at) VALUES(?,?,?)
    ON CONFLICT(${key}) DO UPDATE SET paid_on=COALESCE(${table}.paid_on,excluded.paid_on) WHERE ${table}.paid_on IS NULL`).bind(input.id,paidOn,mark).run();
   return reply({ok:true});
  }
  const number=trim(input.number,90),buyer=trim(input.buyer,160),issued=input.issued;
  const amount=input.amountCents,videoIds=input.videoIds;
  if(!number||!buyer||!day(issued)||issued>today||!Number.isSafeInteger(amount)||amount<1||amount>10000000||
    !Array.isArray(videoIds)||videoIds.length>25||videoIds.some(id=>!uuid(id))||new Set(videoIds).size!==videoIds.length||
    typeof input.received!=='boolean'||(!input.received&&paidOn!==null))return fail('Проверьте номер, дату, клиента, сумму и список связанных заказов.');
  const bytes=await pdfBytes(input.base64);if(!bytes)return fail('Нужен корректный PDF до 1 МБ, не более 30 страниц.');
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const key=normalizeNumber(number);
  const duplicate=async()=>await db.prepare('SELECT id,number FROM finance_imports WHERE number_key=? OR pdf_sha256=?').bind(key,hash).first();
  const existing=await duplicate();
  if(existing)return reply({error:'Этот номер или PDF уже есть в архиве.',id:existing.id},409);
  const id=crypto.randomUUID(),mark=new Date().toISOString();
  // Batch is atomic. SELECT/trigger validation guards races with a second import or video removal.
  const statements=[db.prepare(`INSERT INTO finance_imports(id,number,number_key,pdf_sha256,pdf_base64,buyer,issued_on,amount_cents,created_at)
   VALUES(?,?,?,?,?,?,?,?,?)`).bind(id,number,key,hash,input.base64,buyer,issued,amount,mark)];
  for(const order of videoIds){
   statements.push(db.prepare('INSERT INTO finance_video_invoice_links(video_order_id,invoice_id) VALUES(?,?)').bind(order,id));
  }
  if(input.received)statements.push(db.prepare('INSERT INTO finance_import_payments(import_id,paid_on,recorded_at) VALUES(?,?,?)').bind(id,paidOn,mark));
  try{await db.batch(statements);}
  catch(error){
   const existing=await duplicate();
   if(existing)return reply({error:'Этот номер или PDF уже есть в архиве.',id:existing.id},409);
   if(/FOREIGN KEY|UNIQUE constraint|unavailable finance video/i.test(String(error)))return fail('Один из видеозаказов больше недоступен или уже связан со счётом. Ничего не импортировано.',409);
   throw error;
  }
  return reply({ok:true,id},201);
 }
 return fail('Действие недоступно.',404);
}

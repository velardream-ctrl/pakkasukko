import {renderFinanceForecast} from './finance-campaign-chart.js?v=1';
const root='/api/admin/finance';
const money=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'EUR'});
const euro=cents=>money.format(cents/100);
const date=value=>value?value.split('-').reverse().join('.'):'—';
const localDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Helsinki'}).format(new Date());
const titles={final:'Банковский счёт',advance:'Авансовый счёт',cash:'Квитанция за наличные',import:'Импортированный счёт'};
function encodePdf(win,bytes){
 let value='';
 for(let i=0;i<bytes.length;i+=8192)value+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return win.btoa(value);
}
export function mountFinanceArchive(doc,win,request){
 const $=id=>doc.getElementById(id);
 const el=(tag,text,cls)=>{const node=doc.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;};
 const say=(node,text,error=false)=>{node.textContent=text;node.classList.toggle('error',error);};
 const period=$('financePeriodForm'),list=$('invoiceList'),error=$('financeArchiveStatus');
 const importBox=$('financeImport'),importForm=$('financeImportForm'),importStatus=$('financeImportStatus'),options=$('financeVideoOptions');
 const max=localDay();
 for(const input of importForm.querySelectorAll('input[type=date]'))input.max=max;
 let all=false,read=null,applied={from:period.elements.from.value,to:period.elements.to.value};
 function render(data){
  const t=data.totals;
  $('financeReceived').textContent=euro(t.received_cents);
  $('financeInvoicesIssued').textContent=String(t.invoices);
  $('financeReceiptsIssued').textContent=String(t.receipts);
  $('financePeriodLabel').textContent=data.from&&data.to?date(data.from)+' – '+date(data.to)+' включительно, по времени Финляндии.':'Все даты, по времени Финляндии.';
  $('financeRefunds').textContent=t.refunds_cents?'Учтённые возвраты предоплат: '+euro(t.refunds_cents)+'.':'';
  $('financeUndated').textContent=t.undated_cents?'Оплачено, дата не указана: '+euro(t.undated_cents)+'. Эти оплаты включены по дате документа.':'';
  const fragment=doc.createDocumentFragment();
  for(const row of data.rows){
   const item=el('article',undefined,'record finance-record');
   const title=titles[row.type]+' № '+row.number+(row.buyer?' · '+row.buyer:'');
   item.append(el('h3',title));
   const parts=['Документ: '+date(row.issued),(row.type==='final'?'Остаток по счёту: ':'Сумма: ')+euro(row.amount)];
   if(row.type==='final'&&row.total!==row.amount)parts.push('Всего по счёту: '+euro(row.total));
   if(row.paid)parts.push(row.paid_on?'Оплачено: '+date(row.paid_on):'Оплачено, дата не указана');
   else if(row.type==='final'&&!row.amount)parts.push('К доплате ничего');
   else parts.push('Нет подтверждения поступления');
   if(row.refunded)parts.push('Возвращено: '+euro(row.refunded));
   item.append(el('p',parts.join(' · ')));
   if(row.videos?.length){
    const block=el('details');block.append(el('summary','Связанные видеозаказы: '+row.videos.length));
    const ul=el('ul');
    for(const video of row.videos)ul.append(el('li',date(video.delivery_date)+' · '+video.service+' · № '+video.id.slice(0,8).toUpperCase()));
    block.append(ul);item.append(block);
   }
   const actions=el('div',undefined,'admin-actions');
   for(const [url,label] of [[row.view,'Открыть счёт'],[row.pdf,'Скачать PDF']]){
    if(!url)continue;
    const link=el('a',label);link.href=url;actions.append(link);
   }
   item.append(actions);
   if(row.can_mark&&(!row.paid||!row.paid_on))item.append(markForm(row));
   fragment.append(item);
  }
  if(!data.rows.length)fragment.append(el('p','За выбранный период документов нет.'));
  if(data.truncated)fragment.append(el('p','Показаны 400 последних документов. Сузьте период для просмотра более ранних.'));
  list.replaceChildren(fragment);
  renderFinanceForecast(doc,data.forecast);
 }
 function markForm(row){
  const details=el('details',undefined,'finance-mark-paid');
  details.append(el('summary',row.paid?'Указать дату поступления':'Отметить поступление на счёт'));
  const form=el('form'),dayLabel=el('label','Фактическая дата поступления (можно оставить пустой)'),dayInput=el('input');
  dayInput.type='date';dayInput.max=max;dayLabel.append(dayInput);
  const checkLabel=el('label','Подтверждаю получение '+euro(row.amount)+'. Клиенту письмо не отправится.','finance-check');
  const check=el('input');check.type='checkbox';check.required=true;checkLabel.prepend(check);
  const save=el('button',row.paid?'Сохранить дату':'Записать поступление');save.type='submit';save.className='confirm';
  const feedback=el('p','','status');feedback.setAttribute('role','status');
  form.append(dayLabel,checkLabel,save,feedback);details.append(form);
  form.onsubmit=async event=>{
   event.preventDefault();if(!check.checked||(row.paid&&!dayInput.value))return;
   save.disabled=true;
   try{
    await request(root+'/mark-paid','POST',{id:row.id,type:row.type,expectedCents:row.amount,received:true,paidOn:dayInput.value||null});
    details.open=false;await reload(true);say(error,'Поступление записано. Письмо не отправлялось.');
   }catch(e){say(feedback,e.message,true);}finally{save.disabled=false;}
  };
  return details;
 }
 async function reload(force=false){
  if(read)return false;
  if(!force&&list.querySelector('.finance-mark-paid[open]'))return false;
  const query=all?'all=1':new URLSearchParams(applied).toString();
  read=request(root+'/ledger?'+query);
  try{
   const data=await read;
   if(!force&&list.querySelector('.finance-mark-paid[open]'))return false;
   render(data);say(error,'');return true;
  }catch(e){say(error,e.message,true);return false;}
  finally{read=null;}
 }
 period.onsubmit=event=>{
  event.preventDefault();if(!period.reportValidity())return;
  applied={from:period.elements.from.value,to:period.elements.to.value};all=false;void reload(true);
 };
 $('financeAllDates').onclick=()=>{all=true;void reload(true);};
 async function loadOptions(){
  const checked=new Set([...options.querySelectorAll('input:checked')].map(field=>field.value));
  try{
   const result=await request(root+'/video-options');
   const rows=result.orders.map(v=>{
    const label=el('label',date(v.delivery_date)+' · '+v.name+' · '+v.service+' · № '+v.id.slice(0,8).toUpperCase(),'finance-check');
    const field=el('input');field.type='checkbox';field.value=v.id;field.checked=checked.has(v.id);label.prepend(field);return label;
   });
   options.replaceChildren(...(rows.length?rows:[el('p','Нет доступных видеозаказов для привязки.')]));
  }catch(e){say(importStatus,e.message,true);}
 }
 importBox.addEventListener('toggle',()=>{if(importBox.open)void loadOptions();});
 const paymentDate=importForm.elements.paidOn,received=importForm.elements.received;
 received.onchange=()=>{paymentDate.disabled=!received.checked;if(!received.checked)paymentDate.value='';};
 importForm.onsubmit=async event=>{
  event.preventDefault();
  const file=importForm.elements.pdf.files[0],save=event.submitter||importForm.querySelector('button[type=submit]');
  if(!file||file.size<16||file.size>1024*1024){say(importStatus,'Выберите PDF размером до 1 МБ.',true);return;}
  const moneyValue=importForm.elements.amount.value.replace(',','.');
  if(!/^\d{1,6}(?:\.\d{1,2})?$/.test(moneyValue)){say(importStatus,'Укажите сумму с точностью до двух знаков после запятой.',true);return;}
  const [whole,fraction='']=moneyValue.split('.'),amountCents=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  save.disabled=true;say(importStatus,'Импортируем документ…');
  try{
   await request(root+'/import','POST',{
    number:importForm.elements.number.value,buyer:importForm.elements.buyer.value,issued:importForm.elements.issued.value,
    amountCents,received:received.checked,paidOn:paymentDate.value||null,
    videoIds:[...options.querySelectorAll('input:checked')].map(field=>field.value),
    base64:encodePdf(win,new Uint8Array(await file.arrayBuffer()))
   });
   importForm.reset();paymentDate.disabled=true;await Promise.all([loadOptions(),reload(true)]);
   say(importStatus,'Оригинал сохранён в закрытом архиве. Письмо не отправлялось.');
  }catch(e){say(importStatus,e.message,true);}finally{save.disabled=false;}
 };
 return {reload};
}

const euro=n=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'EUR'}).format(n/100);
const el=(doc,tag,text)=>{const node=doc.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
const path='/api/admin/bookings/cash-receipt';

export function appendCashReceipt(card,booking,request){
 if(booking.status!=='confirmed'||booking.final_status==='cancelled')return;
 const doc=card.ownerDocument,panel=el(doc,'details'),content=el(doc,'div'),feedback=el(doc,'p','');
 panel.className='booking-money-settings';
 feedback.setAttribute('role','status');
 panel.append(el(doc,'summary','Квитанция за наличные'),content,feedback);card.append(panel);
 function draw(data,{editing=false}={}){
  content.replaceChildren();feedback.textContent='';
  if(data.acknowledgement?.confirmed_at){
   const when=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Helsinki',dateStyle:'short',timeStyle:'short'}).format(new Date(data.acknowledgement.confirmed_at));
   content.append(el(doc,'p','Клиент сам подтвердил, что доволен визитом · '+when+' (Финляндия).'));
  }
  const link=(title,url)=>{const node=el(doc,'a',title);node.href=url;node.className='btn';content.append(node);return node;};
  if(data.receipt){
   content.append(el(doc,'p','Получено наличными: '+euro(data.cash_cents)+' · '+data.receipt.label));
   link('Скачать PDF',data.receipt.url);
   if(data.history.length){
    const past=el(doc,'details');past.append(el(doc,'summary','Предыдущие квитанции'));
    for(const entry of data.history){const a=el(doc,'a',entry.label);a.href=entry.url;const row=el(doc,'p');row.append(a);past.append(row);}
    content.append(past);
   }
   if(!editing){
    const revise=el(doc,'button','Исправить данные квитанции');revise.type='button';revise.onclick=()=>draw(data,{editing:true});
    content.append(revise);
    return;
   }
   content.append(el(doc,'p','Исправленная квитанция получит новый номер. Предыдущая сохранится в истории. Зафиксированная сумма наличных не меняется.'));
  }else if(data.blocker){
   content.append(el(doc,'p',data.blocker));return;
  }else{content.append(el(doc,'p','Проверьте адрес, программу и дату. Подтверждайте только после получения наличных. Сумма берётся из заказа за вычетом учтённой предоплаты.'));}
  const form=el(doc,'form'),fields={};
  for(const [key,label,type,max] of [['address','Адрес оказания услуги','text',300],['serviceFi','Программа по-фински','text',200],['serviceRu','Программа по-русски','text',200],['paidOn','Фактическая дата оплаты','date',10]]){
   const wrapper=el(doc,'label',label),field=el(doc,'input');field.type=type;
   field.value=data.fields[key]||'';field.required=key!=='serviceRu';field.maxLength=max;
   if(type==='date'){field.min=data.serviceDay;field.max=data.draftDay;}
   wrapper.append(field);fields[key]=field;form.append(wrapper);
  }
  content.append(el(doc,'p','Сумма наличными: '+euro(data.cash_cents)),form);
  if(!data.receipt)content.append(el(doc,'p','Если итоговая цена изменилась, исправьте её в разделе «Сумма для клиента» до выдачи квитанции.'));
  const save=el(doc,'button',data.receipt?'Выпустить исправленную квитанцию':'Получил наличные — создать квитанцию');save.type='submit';save.className='confirm';form.append(save);
  form.onsubmit=async e=>{
   e.preventDefault();
   const action=data.receipt?'Выпустить исправленную квитанцию?':'Подтвердить, что '+euro(data.cash_cents)+' уже получено наличными? Квитанция появится в кабинете.';
   if(!doc.defaultView.confirm(action))return;
   save.disabled=true;
   try{
    await request(path,'POST',{id:booking.id,replaces:data.receipt?.number??null,acknowledgedCash:true,expected_cash_cents:data.cash_cents,
     ...Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value]))});
    await refresh();feedback.textContent='Квитанция доступна для скачивания.';
   }catch(error){feedback.textContent=error.message;}finally{save.disabled=false;}
  };
 }
 async function refresh(){
  feedback.textContent='Загружаем данные…';
  try{const data=await request(path+'?id='+encodeURIComponent(booking.id));draw(data);}
  catch(error){feedback.textContent=error.message;}
 }
 panel.addEventListener('toggle',()=>{if(panel.open)refresh();});
}

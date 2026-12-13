const euro=n=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'EUR'}).format(n/100);
const el=(doc,tag,text)=>{const node=doc.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
const makeButton=(doc,text,action)=>{const node=el(doc,'button',text);node.type='button';node.onclick=action;return node;};

export function appendBookingPrice(card,booking,request){
 if(!booking.email&&!booking.quote_snapshot)return;
 const doc=card.ownerDocument, panel=el(doc,'details');
 panel.className='booking-money-settings';
 const title=el(doc,'summary','Сумма для клиента'),content=el(doc,'div');
 const status=el(doc,'p','');status.setAttribute('role','status');
 panel.append(title,content,status);card.append(panel);
 const path='/api/admin/bookings/customer-price';
 function draw(price){
  content.replaceChildren();status.textContent='';
  const total=price.total_cents===null?'Сумма уточняется.':'Сумма заказа: '+euro(price.total_cents);
  const source={invoice:' · по выписанному счёту',manual:' · согласовано вручную',departure:' · дорога зафиксирована',estimate:' · по расчёту'}[price.source]||'';
  content.append(el(doc,'p',total+source));
  if(price.prepaid_cents>0&&price.due_cents!==null)
   content.append(el(doc,'p','Учтённая предоплата: '+euro(price.prepaid_cents)+' · Остаток: '+euro(price.due_cents)));
  if(!price.editable){content.append(el(doc,'p','Изменить сумму здесь нельзя: заказ закрыт или счёт уже выписан.'));return;}
  const form=el(doc,'form'),label=el(doc,'label','Согласованная сумма всего заказа, €');
  const input=el(doc,'input');input.type='text';input.inputMode='decimal';input.maxLength=10;input.placeholder='Например: 129,84';
  input.value=price.manual_cents===null?'':(price.manual_cents/100).toFixed(2).replace('.',',');label.append(input);
  const save=el(doc,'button','Сохранить сумму для клиента');save.type='submit';save.className='confirm';
  const reset=makeButton(doc,'Вернуть автоматический расчёт',()=>write(null));
  reset.hidden=price.manual_cents===null;
  async function write(cents){
   if(!doc.defaultView.confirm(cents===null?'Вернуть расчёт стоимости по программе и дороге?':'Показать клиенту общую сумму '+euro(cents)+' и использовать её в новом счёте?'))return;
   save.disabled=reset.disabled=true;
   try{const response=await request(path,'POST',{id:booking.id,total_cents:cents});draw(response.price);status.textContent='Сумма обновлена в кабинете клиента.';}
   catch(error){status.textContent=error.message;}finally{save.disabled=reset.disabled=false;}
  }
  form.onsubmit=event=>{
   event.preventDefault();const raw=input.value.trim().replace(',','.');
   if(!/^\d{1,6}(\.\d{1,2})?$/.test(raw)||Number(raw)>100000){status.textContent='Введите сумму в евро с точностью до цента.';return;}
   write(Math.round(Number(raw)*100));
  };
  form.append(label,save,reset);content.append(form,el(doc,'p','Предоплата вычитается отдельно. Исходная цена при бронировании не меняется. Ручная сумма не пересчитывается при добавлении заказов в поездку.'));
 }
 async function refresh(){
  content.replaceChildren();status.textContent='Загружаем расчёт…';
  try{const response=await request(path+'?id='+encodeURIComponent(booking.id));draw(response.price);}
  catch(error){status.textContent=error.message;}
 }
 panel.addEventListener('toggle',()=>{if(panel.open)refresh();});
}

export function appendTripGroup(card,booking,request){
 if(booking.status!=='confirmed'||booking.final_status||booking.share!=null||!booking.quote_snapshot)return;
 const q=JSON.parse(booking.quote_snapshot);
 if(q.remote||q.giftCoversTravel||!q.mode||q.travel==null||booking.city==='Kitee')return;
 const doc=card.ownerDocument,panel=el(doc,'details'),content=el(doc,'div'),feedback=el(doc,'p','');
 panel.className='booking-money-settings';feedback.setAttribute('role','status');
 const summary=el(doc,'summary','Связать заказы в поездку');
 panel.append(summary,content,feedback);card.append(panel);
 const path='/api/admin/bookings/trip-group';
 function draw({group,candidates}){
  summary.textContent='Связать заказы в поездку'+(group?' · заказов: '+candidates.filter(x=>x.linked).length:'');
  content.replaceChildren();
  content.append(el(doc,'p','Отметьте адреса, которые войдут в одну поездку. Заказы с другой датой, городом или видом транспорта здесь не показываются. Неотмеченные адреса оплачивают дорогу отдельно.'));
  if(candidates.length<2&&!group){content.append(el(doc,'p','Пока нет других подтверждённых заказов, которые можно связать.'));return;}
  const controls=[];
  const form=el(doc,'form');
  for(const entry of candidates){
   const label=el(doc,'label');label.className='trip-choice';
   const check=el(doc,'input');check.type='checkbox';check.checked=Boolean(entry.linked);check.disabled=entry.id===booking.id;
   const line=el(doc,'span',entry.start_at.slice(11,16)+' · '+entry.address+' · '+entry.name+(entry.id===booking.id?' (этот заказ)':''));
   label.append(check,line);controls.push({check,id:entry.id});form.append(label);
  }
  const save=el(doc,'button','Сохранить состав поездки');save.type='submit';save.className='confirm';
  form.append(save);content.append(form);
  form.onsubmit=async event=>{
   event.preventDefault();const ids=controls.filter(x=>x.check.checked).map(x=>x.id);
   if(!doc.defaultView.confirm(ids.length>1?'Связать выбранные заказы и пересчитать стоимость дороги?':'Оставить заказ отдельным и разъединить прежнюю поездку?'))return;
   save.disabled=true;
   try{
    const response=await request(path,'POST',{id:booking.id,group,booking_ids:ids});draw(response);
    feedback.textContent=ids.length>1?'Заказы связаны. Стоимость дороги пересчитана.':'Общая поездка не назначена. Дорога считается отдельно.';
   }catch(error){feedback.textContent=error.message;}finally{save.disabled=false;}
  };
 }
 panel.addEventListener('toggle',async()=>{
  if(!panel.open)return;content.replaceChildren();feedback.textContent='Загружаем адреса…';
  try{draw(await request(path+'?id='+encodeURIComponent(booking.id)));feedback.textContent='';}
  catch(error){feedback.textContent=error.message;}
 });
}

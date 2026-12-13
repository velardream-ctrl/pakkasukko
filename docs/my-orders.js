const $=id=>document.getElementById(id);
const status=$('status'), login=$('loginPanel'), list=$('listPanel'), detail=$('detailPanel');
const base='/api/customer';
let page=1,selected=null,view=0,bonusCode='';
const fragment=location.hash.slice(1);
const params=new URLSearchParams(location.search);
const forceLogin=params.get('login')==='1';
const orderParam=params.get('order')||'';
const noticeOrder=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(orderParam)?orderParam:null;
if(fragment)history.replaceState(null,'',location.pathname);
let signIn=/^[a-f0-9]{64}$/.test(fragment)?fragment:null;

function line(tag,text,cls){
 const node=document.createElement(tag);node.textContent=text;
 if(cls)node.className=cls;
 return node;
}
function say(node,text='',error=false){node.textContent=text;node.classList.toggle('error',error);}
function mode(current){
 login.hidden=current!=='login';list.hidden=current!=='list';detail.hidden=current!=='detail';
 $('logout').hidden=current==='login';
 $('switchAccount').hidden=current==='login';
 $('activeAccount').hidden=current==='login';
 if(current==='login')$('activeAccount').textContent='';
}
async function request(path,data){
 const response=await fetch(base+path,{method:data?'POST':'GET',headers:{'Content-Type':'application/json'},
  body:data?JSON.stringify(data):undefined,credentials:'same-origin',cache:'no-store'});
 const payload=await response.json().catch(()=>({}));
 if(!response.ok){const e=Error(payload.error||'Не удалось загрузить данные. Попробуйте ещё раз.');e.status=response.status;throw e;}
 return payload;
}
function authScreen(){
 mode('login');
 $('linkLogin').hidden=!signIn;
 $('newLink').hidden=!signIn;
 $('loginForm').hidden=Boolean(signIn);
}
const fmt=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Helsinki',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
const stamp=v=>{
 if(!v)return '—';
 const [ymd,channel]=String(v).split('T');
 return ymd.split('-').reverse().join('.')+(channel?' · '+channel.slice(0,5):'');
};
const instant=v=>{const d=new Date(v);return Number.isNaN(+d)?'':fmt.format(d);};
function label(order){
 if(order.final_status==='cancelled')return ['Заявка отменена','closed'];
 if(order.final_status==='completed')return ['Визит состоялся','ok'];
 if(order.status==='declined')return ['Заявка отклонена','closed'];
 if(order.status==='confirmed')return ['Визит подтверждён','ok'];
 return ['Ожидает согласования',''];
}
async function showList(){
 const version=++view;
 selected=null;
 say(status,'Загружаем заявки…');
 try{
  const result=await request('/orders?page='+page);
  if(version!==view)return;
  $('activeAccount').textContent=result.account_email?'Вы вошли как '+result.account_email:'';
  mode('list');say(status);$('orders').replaceChildren();$('empty').hidden=result.orders.length!==0;
  $('paging').hidden=!result.hasMore&&page===1;$('page').textContent=String(page);
  $('prev').disabled=page===1;$('next').disabled=!result.hasMore;
  for(const order of result.orders){
   const item=line('li',''),button=line('button',order.service,'order-row');
   button.type='button';button.append(line('span',stamp(order.start_at)+' · '+label(order)[0]));
   button.onclick=()=>open(order.id,{focus:true});
   item.append(button);$('orders').append(item);
  }
 }catch(error){
  if(version!==view)return;
  if(error.status===401){say(status);authScreen();}else say(status,error.message,true);
 }
}
function noteCard(note,windowInfo=null,proposal=null){
 const isWish=note.author==='client';
 const header=note.kind==='meeting'?'Дед Мороз · инструкция по встрече':isWish?'Ваше пожелание':'Дед Мороз · дополнение';
 const node=line('article','','note '+(isWish?'client':'owner'));
 const heading=line('div','','wish-card-heading');
 heading.append(line('strong',header));
 const pending=isWish&&proposal?.status==='pending';
 const declined=isWish&&proposal?.status==='declined';
 if(isWish)heading.append(line('span',pending?'На согласовании':declined?'Правка не согласована':'Согласовано','pill '+(pending?'wish-pending':declined?'closed':'ok')));
 const stamp=pending?proposal.created_at:declined?proposal.reviewed_at:note.edited_at||note.created_at;
 node.append(heading,line('div',instant(stamp),'note-date'),line('p',pending?proposal.body:note.body));
 if(pending){
  node.append(line('small','Пока действует прежний согласованный текст.','hint'));
  if(note.body!==proposal.body){
   const previous=line('details','','wish-previous');previous.append(line('summary','Прежний согласованный текст'),line('p',note.body));node.append(previous);
  }
 }else{
  if(declined)node.append(line('small','Действует прежний согласованный текст.','hint'));
  if(isWish&&windowInfo?.can_edit){
   const edit=line('button','Редактировать','secondary');edit.type='button';
   edit.onclick=()=>openWishEditor(node,note,edit);
   node.append(edit);
  }
 }
 if(!isWish){
  if(note.acknowledged_at){
   node.append(line('small','Вы подтвердили ознакомление: '+instant(note.acknowledged_at),'hint'));
  }else{
   const ack=line('button','Я ознакомился с этой информацией','secondary');ack.type='button';
   const feedback=line('small','','hint');feedback.setAttribute('role','status');
   ack.onclick=async()=>{
    const id=selected;
    if(!id)return;
    ack.disabled=true;
    try{
     communicationEpoch++;
     await request('/acknowledge-note',{id,noteId:note.id,version:note.version});
     ack.remove();say(feedback,'Ознакомление подтверждено.');
    }catch(error){say(feedback,error.message,true);ack.disabled=false;}
   };
   node.append(ack,feedback);
  }
 }
 return node;
}
function openWishEditor(card,note,control){
 const id=selected;
 if(!id)return;
 control.hidden=true;
 const form=line('form',''),label=line('label','Предложенный текст');
 const input=line('textarea','');input.value=note.body;input.required=true;input.maxLength=2000;input.rows=4;
 const submit=line('button','Отправить правку на согласование');submit.type='submit';
 const cancel=line('button','Отмена','secondary');cancel.type='button';
 const feedback=line('p','','hint');feedback.setAttribute('role','status');
 label.append(input);form.append(label,submit,cancel,feedback);card.append(form);input.focus();
 cancel.onclick=()=>{form.remove();control.hidden=false;control.focus();};
 form.onsubmit=async event=>{
  event.preventDefault();
  const body=input.value.trim();
  if(!body){say(feedback,'Напишите текст пожелания.',true);return;}
  if(body===note.body){form.remove();control.hidden=false;control.focus();return;}
  submit.disabled=cancel.disabled=true;input.readOnly=true;
  try{
   communicationEpoch++;
   await request('/add-note',{id,noteId:note.id,body});
   if(selected===id){await open(id);say($('wishStatus'),'Правка на согласовании. Пока действует прежний текст.');}
  }catch(error){say(feedback,error.message,true);}finally{submit.disabled=cancel.disabled=false;input.readOnly=false;}
 };
}
function newWishCard(entry){
 const node=line('article','','note client');
 const heading=line('div','','wish-card-heading'),pending=entry.status==='pending';
 heading.append(line('strong','Ваше пожелание'),line('span',pending?'На согласовании':'Не согласовано','pill '+(pending?'wish-pending':'closed')));
 node.append(heading,line('div',instant(entry.reviewed_at||entry.created_at),'note-date'),line('p',entry.body));
 return node;
}
const formatPrice=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'EUR'});
const money=n=>formatPrice.format(n/100);
function paintCashLink(id,ready){
 const box=$('cashReceipt'),link=$('downloadCashReceipt');
 box.hidden=!ready;
 if(ready)link.href=base+'/cash-receipt/pdf?id='+encodeURIComponent(id);
 else link.removeAttribute('href');
}
function paintPrice(price,statusLine=''){
 const panel=$('pricePanel');
 panel.hidden=!price||price.source==='closed';
 if(panel.hidden)return;
 const title=price.source==='cash'?'Оплачено наличными':price.source==='invoice'?'К оплате по счёту':'К оплате сейчас';
 if($('priceLabel').textContent!==title)$('priceLabel').textContent=title;
 const shown=price.source==='cash'?money(price.cash_paid_cents):price.due_cents==null?'Уточняется':money(price.due_cents);
 if($('priceValue').textContent!==shown)$('priceValue').textContent=shown;
 $('priceExplanation').textContent=({
  invoice:'Сумма указана по выписанному счёту.',
  cash:'Оплата подтверждена Дедом Морозом. Квитанцию можно скачать ниже.',
  manual:'Сумма уточнена Дедом Морозом.',
  departure:'Расходы на дорогу зафиксированы.',
  estimate:price.trip_may_change?'Текущая доля расходов на дорогу. Если состав поездки изменится, сумма обновится.':'Текущий расчёт. Если Дед Мороз объединит заказы в поездку, сумма может измениться.',
  unknown:'Дед Мороз уточнит стоимость.'
 })[price.source]||'';
 $('pricePrepaid').textContent=price.prepaid_cents>0?'Предоплата учтена: '+money(price.prepaid_cents):'';
 $('priceRefreshStatus').textContent=statusLine;
}
let priceReadInProgress=false;
async function refreshPrice(interactive=false){
 if(!selected||detail.hidden||priceReadInProgress)return;
 const id=selected,version=view;
 priceReadInProgress=true;$('refreshPrice').disabled=interactive;
 try{
  const result=await request('/order-price?id='+encodeURIComponent(id));
  if(version===view&&selected===id){paintPrice(result.price,interactive?'Сумма обновлена.':'');paintCashLink(id,result.price?.source==='cash');if(Object.hasOwn(result,'bonus'))paintBonus(result);}
 }catch(error){
  if(version===view&&selected===id){
   if([401,404].includes(error.status)){$('pricePanel').hidden=true;paintBonus({});}
   else $('priceRefreshStatus').textContent='Не удалось обновить сумму. Показан последний расчёт.';
  }
 }finally{priceReadInProgress=false;$('refreshPrice').disabled=false;}
}
$('refreshPrice').onclick=()=>refreshPrice(true);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshPrice();});
window.setInterval(()=>{if(!document.hidden)refreshPrice();},15000);

function drawVisitAcknowledgement(order){
 const show=order?.status==='confirmed'&&order.final_status==='completed';
 const confirmedAt=order?.visit_acknowledgement?.confirmed_at;
 $('visitAckPanel').hidden=!show;
 $('visitAckConfirm').hidden=Boolean(confirmedAt);
 $('visitAckConfirm').disabled=false;
 say($('visitAckStatus'),show&&confirmedAt?'Вы подтвердили, что визитом довольны: '+instant(confirmedAt)+' (Финляндия).':'');
}
function paintBonus(order){
 const code=order.bonus?.code||'';
 const used=order.bonus_used_at||'';
 const pending=Boolean(order.friend_gift_pending);
 const panel=$('bonusPanel'),title=$('bonusHeading'),description=$('bonusExpiry'),field=$('bonusText');
 const expires=code?(order.bonus.expires||'').split('-').reverse().join('.'):'';
 const key=JSON.stringify([code,used,pending,expires]);
 bonusCode=code;
 if(panel.dataset.bonusState===key)return;
 panel.dataset.bonusState=key;
 panel.hidden=!code&&!used&&!pending;
 $('bonusActive').hidden=!code;
 title.textContent=used&&!code?'Промокод использован':'Подарочный бонус 5 €';
 description.textContent=used&&!code
  ?'Использован: '+instant(used)+' (время Финляндии). По этой заявке активных промокодов нет.'
  :pending&&!code?'Подарочный код на 5 € для друзей появится здесь после того, как Дед Мороз подтвердит визит. Подтверждение email само по себе не подтверждает визит.':'';
 field.value='';
 say($('bonusStatus'));
 if(code){
  description.textContent='Один заказ, до '+expires+' включительно по времени Финляндии. Подарите его друзьям: код не действует на ваш заказ.';
  field.value='Подарок от Pakkasukko: скидка 5 € на один заказ. Код '+code+'. Действует до '+expires+' включительно. Введите код при заказе: '+location.origin+'/#booking';
 }
}
// Reuse unchanged cards; keep the exact focused/editor node until the owner of
// the draft leaves it, even when a newer revision has arrived from the server.
const noteKeys=new WeakMap();
function reconcileNotes(container,rows,force){
 const existing=new Map([...container.children].map(node=>[node.dataset.noteId,node]));
 const protectedNode=node=>!force&&(node.contains(document.activeElement)||Boolean(node.querySelector('form')));
 for(const row of rows){
  const old=existing.get(row.id);
  if(old&&(noteKeys.get(old)===row.key||protectedNode(old))){existing.delete(row.id);continue;}
  const node=row.create();node.dataset.noteId=row.id;noteKeys.set(node,row.key);
  if(old)old.replaceWith(node);else container.append(node);
  existing.delete(row.id);
 }
 for(const node of existing.values())if(!protectedNode(node))node.remove();
}
function drawCommunication(order,force=false){
 const meeting=order.notes.filter(n=>n.kind==='meeting');
 const updates=order.notes.filter(n=>n.kind!=='meeting');
 const meetingRows=meeting.map(note=>({id:note.id,key:JSON.stringify(note),create:()=>noteCard(note)}));
 reconcileNotes($('meetingNotes'),meetingRows,force);
 $('meetingPanel').hidden=$('meetingNotes').children.length===0;
 const windowInfo=order.wish_window||{};
 const proposals=order.wish_proposals||[];
 const revisions=new Map();
 for(const proposal of proposals){
  const id=proposal.target_note_id;
  if(id&&(!revisions.has(id)||proposal.status==='pending'))revisions.set(id,proposal);
 }
 const newWishes=proposals.filter(p=>!p.target_note_id&&['pending','declined'].includes(p.status));
 const rows=[...updates.map(note=>{
  const proposal=revisions.get(note.id);
  return {id:note.id,when:proposal?.created_at||note.created_at,key:JSON.stringify([note,Boolean(windowInfo.can_edit),proposal]),
   create:()=>noteCard(note,windowInfo,proposal)};
 }),...newWishes.map(wish=>({id:wish.id,when:wish.created_at,key:JSON.stringify(wish),create:()=>newWishCard(wish)}))];
 rows.sort((a,b)=>String(a.when||'').localeCompare(String(b.when||'')));
 reconcileNotes($('notes'),rows,force);
 $('noNotes').hidden=$('notes').children.length!==0;
 const wish=$('wish'),submit=$('wishForm').querySelector('button');
 $('wishForm').hidden=!windowInfo.can_edit&&!wish.value&&document.activeElement!==wish;
 submit.disabled=!windowInfo.can_edit||wishSubmitting;
 $('wishDeadline').textContent=windowInfo.can_edit&&windowInfo.deadline
  ?'Пожелания и правки можно отправлять до '+stamp(windowInfo.deadline)+' включительно по времени Финляндии.'
  :windowInfo.visit_day&&!order.final_status&&['pending','confirmed'].includes(order.status)
   ?'Сегодня день визита. Изменения согласовывайте напрямую с Дедом Морозом.'
   :'Онлайн-уточнения по этой заявке закрыты.';
}
let communicationRead=false,wishSubmitting=false,communicationEpoch=0,displayedOrder=null;
async function refreshCommunication(){
 if(!selected||selected!==displayedOrder||detail.hidden||document.hidden||communicationRead)return false;
 const id=selected,version=view,epoch=communicationEpoch;
 communicationRead=true;
 try{
  const result=await request('/order-communication?id='+encodeURIComponent(id));
  if(version!==view||selected!==id||epoch!==communicationEpoch)return false;
  drawCommunication(result);return true;
 }catch(error){
  if(version===view&&selected===id&&[401,404].includes(error.status)){
   selected=null;view++;$('notes').replaceChildren();$('meetingNotes').replaceChildren();
   $('wish').value='';$('details').replaceChildren();$('originalMessage').textContent='';
   paintBonus({});drawVisitAcknowledgement(null);paintCashLink('',false);
   if(error.status===401){authScreen();say(status,error.message);}
   else{await showList();say(status,'Эта заявка больше недоступна.');}
  }
  return false;
 }finally{communicationRead=false;}
}
window.setInterval(()=>refreshCommunication(),4000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshCommunication();});
function drawOrder(order,focus){
 displayedOrder=order.id;
 if(order.email)$('activeAccount').textContent='Вы вошли как '+order.email;
 mode('detail');say(status);paintPrice(order.price);
 paintCashLink(order.id,Boolean(order.cash_receipt));drawVisitAcknowledgement(order);
 $('number').textContent='Заявка № '+order.id.slice(0,8).toUpperCase();
 $('program').textContent=order.service;
 const [caption,mood]=label(order);
 $('visitStatus').textContent=caption;$('visitStatus').className='pill '+mood;
 $('statusExplanation').textContent=mood?'':'Заявка подтверждена по email. Дата и время визита ещё не согласованы.';
 $('details').replaceChildren();
 const add=(name,value)=>{if(value)$('details').append(line('dt',name),line('dd',value));};
 add('Запрошенное время',stamp(order.requested_start)+'–'+(order.requested_end||'').slice(11,16));
 if(order.status==='confirmed'&&order.final_status!=='cancelled')add('Время визита',stamp(order.start_at)+'–'+(order.end_at||'').slice(11,16));
 if(order.cast)add('Состав программы',order.cast);
 if(order.duration_minutes)add('Длительность',order.duration_minutes+' мин.');
 add('Имя',order.name);add('Email',order.email);add('Телефон',order.phone);add('Адрес',[order.city,order.address].filter(Boolean).join(', '));
 $('originalMessage').textContent=order.message||'В исходной заявке дополнительные пожелания не указаны.';
 paintBonus(order);
 drawCommunication(order,true);
 if(focus)$('program').focus();
}
async function open(id,{focus=false,fromNotice=false}={}){
 const version=++view;selected=id;say(status,'Открываем заявку…');
 try{
  const {order}=await request('/order?id='+encodeURIComponent(id));
  if(version===view)drawOrder(order,focus);
 }catch(error){if(version===view){
  const needsLogin=error.status===401||(fromNotice&&error.status===404);
  if(needsLogin){selected=null;authScreen();}
  say(status,fromNotice&&needsLogin?'Войдите с email из этой заявки, чтобы открыть дополнение.':error.message,!needsLogin);
 }}
}
$('visitAckConfirm').onclick=async()=>{
 const id=selected, currentView=view, button=$('visitAckConfirm');
 if(!id||button.hidden||button.disabled||$('visitAckPanel').hidden)return;
 button.disabled=true;
 try{
  const {visit_acknowledgement}=await request('/acknowledge-visit',{id,acknowledged:true});
  if(selected===id&&view===currentView)drawVisitAcknowledgement({status:'confirmed',final_status:'completed',visit_acknowledgement});
 }catch(error){if(selected===id&&view===currentView)say($('visitAckStatus'),error.message,true);}
 finally{if(selected===id&&view===currentView)button.disabled=false;}
};
$('copyBonus').onclick=async()=>{
 if(!bonusCode)return;
 try{await navigator.clipboard.writeText(bonusCode);say($('bonusStatus'),'Код скопирован.');}
 catch{const box=$('bonusText');const start=box.value.indexOf(bonusCode);box.focus();box.setSelectionRange(start,start+bonusCode.length);say($('bonusStatus'),'Код выделен: его можно скопировать.');}
};
$('loginForm').onsubmit=async event=>{
 event.preventDefault();const button=event.submitter;button.disabled=true;
 try{
  await request('/request-link',{email:$('email').value});
  say(status,'Если к этому email привязана подтверждённая заявка, ссылка придёт на почту. Проверьте также папку «Спам».');
 }catch(error){say(status,error.message,true);}finally{button.disabled=false;}
};
$('newLink').onclick=()=>{signIn=null;authScreen();say(status);};
$('linkLogin').onclick=async()=>{
 if(!signIn)return;
 const button=$('linkLogin');button.disabled=true;
 try{await request('/redeem',{token:signIn});signIn=null;history.replaceState(null,'',location.pathname);await showList();}
 catch(error){say(status,error.message,true);}finally{button.disabled=false;}
};
$('logout').onclick=async()=>{
 try{await request('/logout',{});selected=null;view++;drawVisitAcknowledgement(null);paintCashLink('',false);$('notes').replaceChildren();$('wishDeadline').textContent='';$('meetingNotes').replaceChildren();$('details').replaceChildren();$('originalMessage').textContent='';$('wish').value='';paintBonus({});$('orders').replaceChildren();authScreen();say(status,'Вы вышли из личного кабинета.');}
 catch(error){say(status,error.message,true);}
};
$('back').onclick=()=>{ $('wish').value='';say($('wishStatus'));showList(); };
$('prev').onclick=()=>{if(page>1){page--;showList();}};
$('next').onclick=()=>{page++;showList();};
$('wishForm').onsubmit=async event=>{
 event.preventDefault();
 const id=selected,currentView=view,button=event.submitter,body=$('wish').value;
 if(!id)return;
 button.disabled=true;wishSubmitting=true;communicationEpoch++;
 try{await request('/add-note',{id,body});if(selected===id&&view===currentView){$('wish').value='';await open(id);if(selected===id)say($('wishStatus'),'Пожелание отправлено на согласование.');}}
 catch(error){if(selected===id&&view===currentView)say($('wishStatus'),error.message,true);}finally{wishSubmitting=false;button.disabled=false;}
};
authScreen();
if(forceLogin&&!signIn)say(status,'Укажите email из заявки или откройте отдельную ссылку для входа из письма.');
if(!signIn&&!forceLogin){if(noticeOrder)open(noticeOrder,{focus:true,fromNotice:true});else showList();}

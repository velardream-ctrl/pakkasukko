import {duoMeetingGuide} from './meeting-guide.js?v=1';
const types={wish:'Клиент · пожелание',update:'Дед Мороз · договорённость',meeting:'Дед Мороз · инструкция по встрече'};
const template='Я позвоню перед приездом. Если вы приготовили подарки, держите их отдельно от детей и передайте мне после звонка. Если в программе будем зажигать ёлочку, заранее проверьте гирлянду. Если нужен реквизит, договоримся о нём отдельно.';
const time=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Helsinki',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});

export function appendCustomerNotes(card,booking,request){
 const doc=card.ownerDocument;
 let meetingExample=template;
 try{if(JSON.parse(booking.quote_snapshot||'{}').performerCast==='duo')meetingExample=duoMeetingGuide;}catch{}
 const make=(tag,text,cls)=>{const node=doc.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;};
 const panel=make('details',undefined,'customer-notes-panel');
 const caption=make('summary','Связь с клиентом'+(booking.customer_note_count?' · пожелания: '+booking.customer_note_count:''));
 const explain=make('p','Эти записи увидит клиент в «Моих заявках». Внутренние заметки и подготовка программы не видны. Опубликованные записи не редактируются; уточнение можно добавить отдельным сообщением.');
 const feed=make('div',undefined,'customer-note-feed');feed.setAttribute('aria-live','polite');
 const form=make('form');form.hidden=true;
 const kindLabel=make('label','Что добавить');
 const kind=make('select');
 for(const [value,title] of [['update','Договорённость или уточнение'],['meeting','Как встретить Деда Мороза']]){
  const option=make('option',title);option.value=value;kind.append(option);
 }
 kindLabel.append(kind);
 const bodyLabel=make('label','Текст для клиента');
 const body=make('textarea');body.maxLength=2000;body.rows=4;body.required=true;
 bodyLabel.append(body);
 const example=make('button','Вставить пример инструкции');example.type='button';example.hidden=true;
 kind.onchange=()=>{example.hidden=kind.value!=='meeting';body.placeholder=kind.value==='update'?'Например: заявка на 19:00. По телефону обсудили 18:30. Окончательное время согласуем ближе к дате.':'';};
 kind.onchange();
 example.onclick=()=>{
  if(!body.value.trim()){body.value=meetingExample;body.focus();}
  else{body.value+='\n\n'+meetingExample;body.value=body.value.slice(0,2000);body.focus();}
 };
 const publish=make('button','Добавить для клиента','confirm');publish.type='submit';
 const load=make('button','Обновить переписку');load.type='button';
 const feedback=make('p','','status');feedback.setAttribute('role','status');
 form.append(kindLabel,example,bodyLabel,publish,feedback);
 panel.append(caption,explain);
 if(booking.email&&!booking.portal_email_verified&&booking.receipt_stage!=='confirmed'&&!booking.final_status&&['pending','confirmed'].includes(booking.status)){
  const invite=make('button','Отправить приглашение в «Мои заявки»');invite.type='button';
  const delivery=make('p','','status');delivery.setAttribute('role','status');
  invite.onclick=async()=>{
   if(!doc.defaultView.confirm('Отправить приглашение на '+booking.email+'? Дата и статус визита не изменятся.'))return;
   invite.disabled=true;
   try{await request('/api/admin/bookings/portal-invite','POST',{id:booking.id});delivery.textContent='Приглашение отправлено. Ссылка действует 48 часов.';}
   catch(error){delivery.textContent=error.message;invite.disabled=false;}
  };
  panel.append(invite,delivery);
 }
 panel.append(feed,load,form);
 card.append(panel);
 function renderNotes(notes){
  feed.replaceChildren();
  form.hidden=false;
  caption.textContent='Связь с клиентом'+(notes.some(x=>x.author==='client')?' · пожелания: '+notes.filter(x=>x.author==='client').length:'');
  if(!notes.length){feed.append(make('p','Пока нет сообщений по этой заявке.'));return;}
  for(const entry of notes){
   const item=make('article',undefined,'customer-note '+(entry.author==='client'?'customer-note-client':'customer-note-owner'));
   const stamp=new Date(entry.created_at);
   item.append(make('strong',types[entry.kind]),make('small',Number.isNaN(+stamp)?'':time.format(stamp)),make('p',entry.body));
   feed.append(item);
  }
 }
 async function refresh(){
  load.disabled=true;
  try{const response=await request('/api/admin/bookings/customer-notes?id='+encodeURIComponent(booking.id));renderNotes(response.notes);}
  catch(error){feed.replaceChildren(make('p',error.message,'error'));}
  finally{load.disabled=false;}
 }
 let opened=false;
 panel.addEventListener('toggle',()=>{if(panel.open&&!opened){opened=true;refresh();}});
 load.onclick=refresh;
 form.onsubmit=async event=>{
  event.preventDefault();const text=body.value.trim();
  if(!text)return;
  publish.disabled=true;feedback.textContent='Сохраняем…';
  try{
   const response=await request('/api/admin/bookings/customer-notes','POST',{id:booking.id,kind:kind.value,body:text});
   body.value='';renderNotes(response.notes);feedback.textContent='Дополнение доступно клиенту.';
  }catch(error){feedback.textContent=error.message;}finally{publish.disabled=false;}
 };
 return panel;
}

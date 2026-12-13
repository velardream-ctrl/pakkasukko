const types={wish:'Клиент · пожелание',update:'Дед Мороз · договорённость',meeting:'Дед Мороз · инструкция по встрече'};
const template='Я позвоню перед приездом. Если вы приготовили подарки, держите их отдельно от детей и передайте мне после звонка. Если в программе будем зажигать ёлочку, заранее проверьте гирлянду. Если нужен реквизит, договоримся о нём отдельно.';
const time=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Helsinki',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});

const livePanels=new WeakMap();
function watchCommunication(doc,poll){
 let watcher=livePanels.get(doc);
 if(!watcher){
  const callbacks=new Set();
  const run=()=>{if(!doc.hidden)for(const callback of callbacks)callback();};
  const interval=doc.defaultView.setInterval(run,4000);
  doc.addEventListener('visibilitychange',run);
  watcher={callbacks,stop:()=>{
   doc.defaultView.clearInterval(interval);doc.removeEventListener('visibilitychange',run);livePanels.delete(doc);
  }};
  livePanels.set(doc,watcher);
 }
 watcher.callbacks.add(poll);
 return ()=>{
  watcher.callbacks.delete(poll);
  if(!watcher.callbacks.size)watcher.stop();
 };
}

export function appendCustomerNotes(card,booking,request){
 const doc=card.ownerDocument;
 const make=(tag,text,cls)=>{const node=doc.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;};
 const panel=make('details',undefined,'customer-notes-panel');
 const caption=make('summary');
 function updateCaption(wishes,pending){
  caption.replaceChildren(doc.createTextNode('Связь с клиентом'+(wishes?' · пожелания: '+wishes:'')));
  if(pending)caption.append(make('strong',' · На согласовании: '+pending,'customer-wish-pending'));
 }
 updateCaption(booking.customer_note_count,booking.customer_pending_wish_count);
 const explain=make('p','Пожелания и правки клиента вступают в силу только после вашего согласования. Свои записи можно исправлять. Исходная заявка, время и стоимость не меняются. При добавлении или правке записи клиенту с подтверждённым email автоматически отправляется уведомление.');
 const proposalsFeed=make('section',undefined,'customer-wish-list');
 proposalsFeed.hidden=true;
 const activityLine=make('div',undefined,'customer-activity-banner');
 activityLine.hidden=true;activityLine.setAttribute('role','status');
 const noticeLabel=state=>({sent:'Письмо передано почтовому сервису.',failed:'Письмо не отправилось. Дополнение сохранено в кабинете.',skipped:'Письмо не отправлено: email не подтверждён или заявка закрыта.'})[state]||'';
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
  if(!body.value.trim()){body.value=template;body.focus();}
  else{body.value+='\n\n'+template;body.value=body.value.slice(0,2000);body.focus();}
 };
 const publish=make('button','Добавить для клиента','confirm');publish.type='submit';
 const load=make('button','Обновить переписку');load.type='button';
 const feedback=make('p','','status');feedback.setAttribute('role','status');
 form.append(kindLabel,example,bodyLabel,publish,feedback);
 panel.append(caption,activityLine,explain);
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
 let editing=false,reviewing=false,reading=false,loaded=false;
 let activityKey='',captionKey='',notesKey='',proposalsKey='',stopWatching=null,mutation=0;
 panel.append(proposalsFeed,feed,load,form);
 card.append(panel);
 function renderNotes(notes,proposals=[],activity,background=false){
  const newActivity=JSON.stringify(activity||null);
  if(activity&&newActivity!==activityKey){
   activityKey=newActivity;
   activityLine.hidden=false;
   const stamp=value=>value&&!Number.isNaN(+new Date(value))?time.format(new Date(value)):'нет отметки';
   const detail=(label,value)=>{
    const part=make('span',undefined,'customer-activity-detail');
    part.append(make('strong',label),doc.createTextNode(' '),make('span',stamp(value)));
    return part;
   };
   activityLine.replaceChildren(detail('Последний вход:',activity.signed_in_at),
    detail('Открытие этой заявки:',activity.opened_at),make('small','Время Финляндии'));
  }
  const counts=[notes.filter(x=>x.author==='client').length,proposals.filter(x=>x.status==='pending').length];
  if(captionKey!==String(counts)){captionKey=String(counts);updateCaption(...counts);}
  const editingFocus=doc.activeElement;
  const proposalVersion=JSON.stringify([proposals,notes.filter(note=>note.author==='client')]);
  if(proposalsKey!==proposalVersion&&(!background||!proposalsFeed.contains(editingFocus))){
   proposalsKey=proposalVersion;renderProposals(notes,proposals);
  }
  form.hidden=false;
  const noteVersion=JSON.stringify(notes);
  if(notesKey===noteVersion||(background&&(editing||feed.contains(editingFocus))))return;
  notesKey=noteVersion;feed.replaceChildren();
  if(!notes.length){feed.append(make('p','Пока нет сообщений по этой заявке.'));return;}
  for(const entry of notes){
   const item=make('article',undefined,'customer-note '+(entry.author==='client'?'customer-note-client':'customer-note-owner'));
   const stamp=new Date(entry.created_at);
   const edited=entry.edited_at?new Date(entry.edited_at):null;
   const content=make('p',entry.body);
   item.append(make('strong',types[entry.kind]),make('small',Number.isNaN(+stamp)?'':time.format(stamp)),content);
   if(edited&&!Number.isNaN(+edited))item.append(make('small','Изменено: '+time.format(edited)));
   if(entry.author==='owner'){
    item.append(make('small',entry.acknowledged_at?'Ознакомление подтверждено: '+time.format(new Date(entry.acknowledged_at)):'Ознакомление не подтверждено'));
    if(entry.mail_state)item.append(make('small',noticeLabel(entry.mail_state)));
    const actions=make('div',undefined,'customer-note-actions');
    const edit=make('button','Редактировать');edit.type='button';
    edit.onclick=()=>beginEdit(entry,item,content,edit);
    actions.append(edit);item.append(actions);
   }
   feed.append(item);
  }
 }
 function renderProposals(notes,proposals){
  proposalsFeed.hidden=!proposals.length;
  proposalsFeed.replaceChildren(make('h4','Согласование пожеланий'));
  for(const entry of proposals){
   const item=make('article',undefined,'customer-note customer-note-client');
   const state={pending:'На согласовании',approved:'Согласовано',declined:'Не согласовано'}[entry.status];
   item.append(make('strong',(entry.target_note_id?'Правка к пожеланию':'Новое пожелание')+' · '+state,entry.status==='pending'?'customer-wish-pending':undefined));
   const stamp=new Date(entry.reviewed_at||entry.created_at);
   if(!Number.isNaN(+stamp))item.append(make('small',time.format(stamp)));
   if(entry.status==='pending'||entry.can_correct){
    const previous=notes.find(x=>x.id===entry.target_note_id&&x.author==='client');
    if(previous)item.append(make('small','Текущий согласованный текст'),make('p',previous.body));
    item.append(make('small',previous?'Предложенный текст':'Пожелание клиента'));
   }
   item.append(make('p',entry.body));
   if(entry.status==='pending'||entry.can_correct){
    const actions=make('div',undefined,'customer-note-actions');
    const correcting=entry.status==='declined';
    const approve=make('button',correcting?'Исправить отказ и согласовать':'Прочитал и согласовал','confirm');
    approve.type='button';
    const result=make('p','','status');result.setAttribute('role','status');
    async function decide(decision){
     if(editing||reviewing||load.disabled||publish.disabled)return;
     if(correcting&&!doc.defaultView.confirm('Исправить отказ и согласовать именно этот текст клиента?'))return;
     reviewing=true;mutation++;
     const controls=[...panel.querySelectorAll('button:not(:disabled)')];
     for(const button of controls)button.disabled=true;
     result.textContent='Сохраняем решение…';
     try{
      const payload=correcting?{id:booking.id,action:'correct-declined-wish',proposalId:entry.id}:
       {id:booking.id,action:'review-wish',proposalId:entry.id,decision};
      const data=await request('/api/admin/bookings/customer-notes','POST',payload);
      renderNotes(data.notes,data.wishProposals,data.activity);
      feedback.textContent=correcting?'Отказ исправлен. Пожелание согласовано.':
       decision==='approved'?'Пожелание согласовано.':'Клиент увидит, что пожелание не согласовано.';
      feedback.tabIndex=-1;feedback.focus();
     }catch(error){result.textContent=error.message;}finally{
      reviewing=false;
      for(const button of controls)button.disabled=false;
     }
    }
    approve.onclick=()=>decide('approved');
    actions.append(approve);
    if(!correcting){
     const decline=make('button','Не согласовать');decline.type='button';
     decline.onclick=()=>decide('declined');actions.append(decline);
    }
    item.append(actions,result);
   }
   proposalsFeed.append(item);
  }
 }
 function beginEdit(entry,item,content,edit){
  if(editing||reviewing||load.disabled||publish.disabled)return;
  editing=true;content.hidden=true;edit.hidden=true;
  const otherButtons=[...panel.querySelectorAll('.customer-note-feed button,.customer-wish-list button')].filter(button=>button!==edit);
  for(const button of [load,publish,...otherButtons])button.disabled=true;
  const editor=make('form',undefined,'customer-note-edit');
  const label=make('label','Текст для клиента');
  const input=make('textarea');input.value=entry.body;input.required=true;input.maxLength=2000;input.rows=4;
  label.append(input);
  const controls=make('div',undefined,'customer-note-actions');
  const save=make('button','Сохранить изменения','confirm');save.type='submit';
  const cancel=make('button','Отмена');cancel.type='button';
  const result=make('p','','status');result.setAttribute('role','status');
  controls.append(save,cancel);
  editor.append(label,controls,result);item.append(editor);
  const finish=()=>{
   editing=false;editor.remove();content.hidden=false;edit.hidden=false;
   for(const button of [load,publish,...otherButtons])button.disabled=false;
  };
  cancel.onclick=()=>{finish();edit.focus();};
  editor.onsubmit=async event=>{
   event.preventDefault();
   const text=input.value.trim();
   if(!text){result.textContent='Напишите текст дополнения.';return;}
   if(text===entry.body){finish();edit.focus();return;}
   mutation++;save.disabled=true;cancel.disabled=true;input.readOnly=true;result.textContent='Сохраняем…';
   try{
    const response=await request('/api/admin/bookings/customer-notes','PATCH',{id:booking.id,noteId:entry.id,version:entry.version,body:text});
    finish();renderNotes(response.notes,response.wishProposals,response.activity);
    feedback.textContent='Изменения сохранены. Клиент увидит новый текст. '+noticeLabel(response.notes.find(note=>note.id===entry.id)?.mail_state);
    feedback.tabIndex=-1;feedback.focus();
   }catch(error){result.textContent=error.message;save.disabled=false;cancel.disabled=false;input.readOnly=false;}
  };
  input.focus();
 }
 function visible(){
  const outer=panel.parentElement?.closest('details.booking-disclosure');
  return panel.isConnected&&panel.open&&(!outer||outer.open)&&!panel.closest('[hidden]');
 }
 async function refresh(background=false){
  if(reading||reviewing||(publish.disabled&&!editing)||(!background&&(editing||load.disabled)))return;
  if(background&&(!visible()||doc.hidden))return;
  reading=true;const generation=mutation;
  if(!background)load.disabled=true;
  try{
   const response=await request('/api/admin/bookings/customer-notes?id='+encodeURIComponent(booking.id));
   if(!visible()||reviewing||(publish.disabled&&!editing)||generation!==mutation)return;
   renderNotes(response.notes,response.wishProposals,response.activity,background);loaded=true;
  }catch(error){
   if(!background&&!loaded)feed.replaceChildren(make('p',error.message,'error'));
   else if(!background)feedback.textContent=error.message;
  }finally{reading=false;if(!background)load.disabled=false;}
 }
 function tick(){
  if(!panel.isConnected){stopWatching?.();stopWatching=null;return;}
  if(visible())refresh(loaded);
 }
 function onVisibilityChange(){
  if(!visible()){if(!panel.open){stopWatching?.();stopWatching=null;}return;}
  if(!stopWatching)stopWatching=watchCommunication(doc,tick);
  refresh(loaded);
 }
 panel.addEventListener('toggle',onVisibilityChange);
 const order=card.closest('details.booking-disclosure');
 order?.addEventListener('toggle',onVisibilityChange);
 load.onclick=()=>refresh();
 form.onsubmit=async event=>{
  event.preventDefault();const text=body.value.trim();
  if(!text||editing||reviewing)return;
  mutation++;publish.disabled=true;feedback.textContent='Сохраняем…';
  try{
   const response=await request('/api/admin/bookings/customer-notes','POST',{id:booking.id,kind:kind.value,body:text});
   body.value='';renderNotes(response.notes,response.wishProposals,response.activity);feedback.textContent='Дополнение доступно клиенту. '+noticeLabel(response.notes.filter(note=>note.author==='owner').slice(-1)[0]?.mail_state);
  }catch(error){feedback.textContent=error.message;}finally{publish.disabled=false;}
 };
 return panel;
}

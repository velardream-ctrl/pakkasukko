import {messageFilterFromHash} from './admin-shell.js?v=6';

const messagesAPI='/api/admin/messages';
const emptyText={inbox:'Входящих писем пока нет.',unread:'Непрочитанных писем нет.',read:'Прочитанных писем нет.',sent:'Здесь будут новые письма, отправленные через форму «Написать письмо от Дедушки Мороза».',spam:'В спаме писем нет.',trash:'Корзина пуста.'};
const dateFormat=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Helsinki',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});

export function mountMailbox(doc,win,request,publishUnread){
 const $=id=>doc.getElementById(id);
 const list=$('messageList'), reader=$('mailReader'), status=$('mailStatus'), empty=$('messageEmpty');
 const panel=$('mailboxPanel'), compose=$('mailCompose');
 const listView=$('mailListView'), paginate=$('mailPagination'), readAll=$('mailReadAll'), unreadLink=$('mailUnread');
 let page=1,folder=null,serial=0,selected=null,unread=0,loaded=false;
 const node=(tag,text,className)=>{
  const item=doc.createElement(tag);
  if(text!==undefined)item.textContent=text;
  if(className)item.className=className;
  return item;
 };
 function btn(text,cb){
  const button=node('button',text);
  button.type='button';
  button.addEventListener('click',cb);
  return button;
 }
 const current=()=>/^#messages(?:\/|$)/.test(win.location.hash)&&!$('dashboard').classList.contains('hidden');
 function feedback(text='',error=false){
  status.textContent=text;status.classList.toggle('error',error);
 }
 function badges(count){
  unread=count;
  unreadLink.textContent='Непрочитанные'+(unread?' ('+unread+')':'');
  readAll.disabled=!unread;
  publishUnread(count);
 }
 const timestamp=value=>{
  const date=new Date(value);
  return Number.isNaN(+date)?'':dateFormat.format(date);
 };
 function closeReader({focus=false}={}){
  const prior=selected;
  selected=null;
  panel.classList.remove('mailbox-reading');compose?.classList.remove('mail-compose-reading');
  reader.hidden=true;reader.replaceChildren();
  listView.hidden=false;
  if(focus){
   const same=[...list.querySelectorAll('button[data-mail-id]')].find(button=>button.dataset.mailId===prior);
   (same||list.querySelector('button')||$('mailReload')).focus();
  }
 }
 async function refresh({reset=false,focus=false}={}){
  if(!current())return;
  const next=messageFilterFromHash(win.location.hash);
  const target=next==='all'?'inbox':next;
  if(folder!==target||reset)page=1;
  folder=target;
  const rev=++serial;
  closeReader();
  feedback('Загружаем письма…');list.replaceChildren();empty.hidden=true;paginate.hidden=true;
  const inbox=['inbox','unread','read'].includes(folder);
  readAll.hidden=!inbox;unreadLink.hidden=!inbox;
  unreadLink.classList.toggle('active',folder==='unread');
  if(folder==='unread')unreadLink.setAttribute('aria-current','page');else unreadLink.removeAttribute('aria-current');
  doc.querySelectorAll('#mailboxPanel [data-message-filter]').forEach(link=>{
   const active=link.dataset.messageFilter===(inbox?'all':folder);
   if(active)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
  });
  try {
   const result=await request(messagesAPI+'/list?folder='+folder+'&page='+page);
   if(rev!==serial||!current())return;
   loaded=true;page=result.page;badges(result.unread);
   for(const letter of result.messages){
    const row=node('li');
    const control=btn(undefined,()=>openLetter(letter.id));
    control.dataset.mailId=letter.id;
    control.className='mail-row';
    if(letter.status==='unread'&&letter.folder==='inbox')control.classList.add('mail-unread');
    const contact=node('span',letter.contact||letter.name,'mail-contact');
    const subject=node('span',letter.subject||'(без темы)','mail-subject');
    if(letter.attachment_count){const clip=node('span','📎','mail-clip');clip.setAttribute('aria-label','Есть вложения');subject.append(' ',clip);}
    const date=node('span',timestamp(letter.created_at),'mail-date');
    control.append(contact,subject,date);row.append(control);list.append(row);
   }
   feedback();
   empty.hidden=result.messages.length!==0;
   empty.textContent=emptyText[folder];
   paginate.hidden=result.pages<=1;
   $('mailPage').textContent=page+' / '+result.pages;
   $('mailPrev').disabled=page===1;$('mailNext').disabled=page===result.pages;
   if(focus)(list.querySelector('button')||$('mailReload')).focus();
  } catch(error) {
   if(rev===serial&&current())feedback(error.message,true);
  }
 }
 async function act(id,action,success){
  try{
   await request(messagesAPI+'/action','POST',{id,action});
   await refresh({focus:true});if(current()&&!status.textContent)feedback(success);
  }catch(error){feedback(error.message,true);}
 }
 async function showFiles(letter,region,rev){
  region.hidden=false;region.replaceChildren(node('p','Загружаем список вложений…'));
  try{
   const {files}=await request(messagesAPI+'/files?id='+encodeURIComponent(letter.id));
   if(rev!==serial||selected!==letter.id)return;
   region.replaceChildren();
   if(!files.length){region.append(node('p','Доступных вложений нет.'));return;}
   const items=node('ul');
   for(const file of files){
    const item=node('li');
    const link=node('a','Скачать '+file.name);
    link.href=messagesAPI+'/files?id='+encodeURIComponent(letter.id)+'&attachment='+encodeURIComponent(file.id);
    link.download='';
    item.append(link);
    if(file.size!==null)item.append(' · '+(file.size>=1024?Math.ceil(file.size/1024)+' КБ':file.size+' Б'));
    items.append(item);
   }
   region.append(items,node('p','Открывайте файлы только от отправителей, которым доверяете.','muted'));
  }catch(error){
   if(rev===serial&&selected===letter.id)region.replaceChildren(node('p',error.message));
  }
 }
 async function openLetter(id){
  const rev=++serial;selected=id;
  feedback('Открываем письмо…');
  try{
   const {message:letter,unread:remaining}=await request(messagesAPI+'/open','POST',{id});
   if(rev!==serial||!current())return;
   badges(remaining);feedback();
   const row=[...list.querySelectorAll('button[data-mail-id]')].find(button=>button.dataset.mailId===id);
   if(row&&letter.status==='read')row.classList.remove('mail-unread');
   listView.hidden=true;reader.hidden=false;
   panel.classList.add('mailbox-reading');compose?.classList.add('mail-compose-reading');
   const back=btn('‹ К списку',()=>refresh({focus:true}));
   const title=node('h3',letter.subject||'(без темы)');title.tabIndex=-1;
   const outgoing=letter.id.startsWith('sent:');
   const contact=node('p',(outgoing?'Кому: ':'От кого: ')+(letter.contact||letter.name),'mail-meta');
   const date=node('p',timestamp(letter.created_at),'mail-meta');
   const body=node('div',letter.message,'mail-body');
   const toolbar=node('div',undefined,'mail-toolbar');
   const run=(label,action,text)=>{
    const button=btn(label,async()=>{
     const actions=[...toolbar.querySelectorAll('button')];actions.forEach(item=>{item.disabled=true;});
     await act(letter.id,action,text);
     actions.forEach(item=>{item.disabled=false;});
    });
    toolbar.append(button);
   };
   if(letter.folder==='inbox'){
    run(letter.status==='read'?'Сделать непрочитанным':'Отметить прочитанным',letter.status==='read'?'unread':'read','Статус изменён.');
    run('В спам','spam','Письмо перемещено в спам.');
   }
   if(['spam','trash'].includes(letter.folder))run(letter.folder==='spam'?'Не спам':'Восстановить','restore','Письмо восстановлено.');
   if(letter.folder!=='trash')run('В корзину','trash','Письмо перемещено в корзину.');
   reader.replaceChildren(back,title,contact,date,body);
   if(letter.attachment_count){
    const region=node('div',undefined,'mail-files');region.hidden=true;
    const show=btn('Показать вложения',()=>showFiles(letter,region,rev));
    reader.append(show,region);
   }
   reader.append(toolbar);title.focus({preventScroll:true});
   if(typeof panel.scrollIntoView==='function')panel.scrollIntoView({block:'start'});
  }catch(error){
   if(rev===serial&&current()){selected=null;feedback(error.message,true);}
  }
 }
 $('mailPrev').onclick=()=>{page--;refresh({focus:true});};
 $('mailNext').onclick=()=>{page++;refresh({focus:true});};
 $('mailReload').onclick=()=>refresh({reset:true});
 readAll.onclick=async()=>{
  if(!unread||!win.confirm('Отметить все входящие письма прочитанными?'))return;
  readAll.disabled=true;
  try{await request(messagesAPI+'/all-read','POST',{});await refresh({reset:true});}
  catch(error){readAll.disabled=false;feedback(error.message,true);}
 };
 win.addEventListener('hashchange',()=>{
  if(!current()){serial++;loaded=false;closeReader();return;}
  if(!loaded||folder!==(messageFilterFromHash(win.location.hash)==='all'?'inbox':messageFilterFromHash(win.location.hash)))refresh({reset:true});
 });
 return {refresh,clear(){serial++;loaded=false;folder=null;closeReader();list.replaceChildren();empty.hidden=true;paginate.hidden=true;feedback();}};
}

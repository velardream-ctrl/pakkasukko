export const pageTitles={overview:'Обзор',orders:'Заказы',calendar:'Календарь',messages:'Сообщения',finance:'Финансы',pricing:'Тарифы и программы',gifts:'Сертификаты',website:'Редактор сайта',settings:'Настройки',more:'Все разделы'};
export const orderFilterTitles={all:'Заказы',pending:'Ожидают согласования',confirmed:'Подтверждённые заказы',completed:'Выполненные заказы',history:'Архив заказов',trash:'Корзина заказов'};
export function bookingGroup(booking){
 if(booking.trashed_at)return 'trash';
 if(booking.final_status==='completed')return 'completed';
 return !booking.final_status&&['pending','confirmed'].includes(booking.status)?booking.status:'history';
}
// Keep the list scannable while preserving every existing action in the card body.
export function bookingDisclosure(doc,booking,slotLabel,open=false){
 const make=(tag,cls,label)=>{
  const element=doc.createElement(tag);element.className=cls;
  if(label!==undefined)element.textContent=label;
  return element;
 };
 const card=make('details','record booking-disclosure');
 card.dataset.bookingGroup=bookingGroup(booking);
 card.open=open;
 const summary=make('summary','booking-disclosure-heading');
 const title=make('span','booking-disclosure-title');
 title.append(make('strong','booking-disclosure-name',booking.name+' · '+booking.service),
  make('span','booking-disclosure-time',slotLabel));
 const badges=make('span','booking-header-status');
 const state=booking.trashed_at?'В корзине':booking.final_status?({completed:'Выполнено',cancelled:'Отменено'}[booking.final_status]||booking.final_status):
  booking.deposit_status==='requested'?'Резерв · ожидает предоплату':booking.deposit_status==='paid'?'Предоплата получена':
  ({pending:'Ожидает',confirmed:'Подтверждено',declined:'Отклонено'}[booking.status]||booking.status);
 badges.append(make('span','pill '+booking.status,state));
 if(booking.is_test)badges.append(make('span','pill order-test-badge','Тестовый заказ'));
 appendBookingEmailStatus(badges,booking.portal_email_verified?'confirmed':booking.receipt_stage);
 const marker=make('span','booking-disclosure-marker');
 marker.setAttribute('aria-hidden','true');
 summary.append(title,badges,marker);
 const body=make('div','booking-disclosure-body');
 card.append(summary,body);
 return {card,body};
}
export function orderFilterFromHash(hash){
 const key=hash.replace(/^#/,'').split('/');
 return key[0]==='orders'&&Object.hasOwn(orderFilterTitles,key[1])?key[1]:'all';
}
export function applyOrderFilter(doc,filter){
 if(!Object.hasOwn(orderFilterTitles,filter))filter='all';
 const cards=[...doc.querySelectorAll('#bookingList [data-booking-group]')];
 let visible=0;
 for(const card of cards){card.hidden=filter==='all'?!['pending','confirmed'].includes(card.dataset.bookingGroup):card.dataset.bookingGroup!==filter;if(!card.hidden)visible++;}
 for(const link of doc.querySelectorAll('[data-order-filter]')){
  if(link.dataset.orderFilter===filter)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
 }
 let visibleVideo=0;
 for(const card of doc.querySelectorAll('#videoOrderList [data-video-order-group]')){
  card.hidden=filter==='all'?!['pending','confirmed'].includes(card.dataset.videoOrderGroup):card.dataset.videoOrderGroup!==filter;
  if(!card.hidden)visibleVideo++;
 }
 const video=doc.getElementById('videoOrdersPanel');
 const videoError=doc.querySelector('#videoOrderList [data-load-error]');
 if(video)video.hidden=filter!=='all'&&visibleVideo===0&&!videoError;
 visible+=visibleVideo;
 const empty=doc.getElementById('bookingEmpty');if(empty){
  empty.hidden=visible!==0||Boolean(videoError);
  empty.textContent=({all:'Нет активных заявок.',pending:'Нет заявок, ожидающих согласования.',confirmed:'Нет подтверждённых заказов.',completed:'Нет выполненных заказов.',history:'Архив пока пуст.',trash:'Корзина пуста.'})[filter];
 }
 return visible;
}
export function messageFilterFromHash(hash){
 const match=/^#messages\/(inbox|unread|read|sent|spam|trash)$/.exec(hash);return match?match[1]:'all';
}
export function applyMessageFilter(doc,filter){
 let visible=0;
 for(const card of doc.querySelectorAll('#messageList [data-message-status]')){
  card.hidden=filter!=='all'&&card.dataset.messageStatus!==filter;if(!card.hidden)visible++;
 }
 for(const link of doc.querySelectorAll('[data-message-filter]')){
  if(link.dataset.messageFilter===filter)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
 }
 const empty=doc.getElementById('messageEmpty');if(empty){empty.hidden=visible!==0;empty.textContent=filter==='unread'?'Новых сообщений нет.':filter==='read'?'Прочитанных сообщений нет.':'Сообщений пока нет.';}
}
export function mountAdminNavigation(doc,win){
 const root=doc.getElementById('dashboard'),title=doc.getElementById('adminPageTitle');
 const panels=[...root.querySelectorAll('[data-admin-page]')],links=[...root.querySelectorAll('[data-admin-link]')];
 let current=null;
 function route(){
  let key=win.location.hash.slice(1);
  if(/^orders\/(pending|confirmed|completed|history|trash|all)$/.test(key))return 'orders';
  if(/^messages\/(inbox|unread|read|sent|spam|trash)$/.test(key))return 'messages';
  if(!Object.hasOwn(pageTitles,key)){
   const old=doc.getElementById(key);
   key=old?.closest('[data-admin-page]')?.dataset.adminPage||'overview';
  }
  return key;
 }
 function showCurrent({focus=false}={}){
  const key=route(),filter=orderFilterFromHash(win.location.hash),messageFilter=messageFilterFromHash(win.location.hash),identity=key==='orders'?key+'/'+filter:key==='messages'?key+'/'+messageFilter:key,changed=identity!==current;current=identity;
  for(const panel of panels)panel.hidden=panel.dataset.adminPage!==key;
  for(const link of links){
   const active=link.dataset.adminLink===key||link.dataset.adminLink==='more'&&['finance','pricing','gifts','website','settings'].includes(key);
   if(active)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
  }
  title.textContent=key==='orders'?orderFilterTitles[filter]:pageTitles[key];
  if(key==='orders')applyOrderFilter(doc,filter);
  if(key==='messages')applyMessageFilter(doc,messageFilter);
  if(changed&&focus&&!root.classList.contains('hidden')){title.focus({preventScroll:true});win.scrollTo(0,0);}
  return key;
 }
 win.addEventListener('hashchange',()=>showCurrent({focus:true}));
 showCurrent();return {showCurrent};
}
export function updateAdminOverview(doc,state){
 const bookings=state.bookings||[],slots=state.slots||[],messages=state.messages||[];
 const active=bookings.filter(b=>['pending','confirmed'].includes(bookingGroup(b)));
 const used=new Set(active.map(b=>b.slot_id));
 const localNow=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Helsinki',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date()).replace(' ','T');
 const orders=active.concat((state.videoOrders||[]).filter(v=>!v.trashed_at&&['pending','confirmed'].includes(v.status)));
 const values={pending:orders.filter(b=>b.status==='pending').length,confirmed:orders.filter(b=>b.status==='confirmed').length,free:slots.filter(s=>s.status==='open'&&!used.has(s.id)&&s.start_at>localNow).length,unread:state.unreadMessages??messages.filter(m=>m.status==='unread').length};
 for(const [key,value] of Object.entries(values)){const node=doc.getElementById('metric-'+key);if(node)node.textContent=String(value);}
 for(const badge of doc.querySelectorAll('[data-admin-count]')){const value=badge.dataset.adminCount==='orders'?values.pending:values.unread;badge.hidden=!value;badge.textContent=String(value);}
 return values;
}

const submittedAtFormatter=new Intl.DateTimeFormat('ru-RU',{
 timeZone:'Europe/Helsinki',year:'numeric',month:'2-digit',day:'2-digit',
 hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
});
export function appendSubmittedAt(card,createdAt){
 const row=card.ownerDocument.createElement('p');
 row.textContent='Подано: ';
 const stamp=new Date(createdAt||NaN);
 if(Number.isFinite(stamp.getTime())){
  const time=card.ownerDocument.createElement('time');
  time.dateTime=stamp.toISOString();
  time.textContent=submittedAtFormatter.format(stamp);
  row.append(time,' (время Финляндии)');
 }else row.append('дата и время не указаны');
 card.append(row);
}

// The email badge describes the customer's action, not approval of the visit.
export function appendBookingEmailStatus(header,stage){
 if(stage!=='verify'&&stage!=='confirmed')return null;
 const badge=header.ownerDocument.createElement('span');
 const confirmed=stage==='confirmed';
 badge.className='booking-email-badge '+(confirmed?'email-verified':'email-unverified');
 badge.textContent=confirmed?'Клиент подтвердил заявку по email':'Клиент ещё не подтвердил заявку по email';
 header.append(badge);
 return badge;
}

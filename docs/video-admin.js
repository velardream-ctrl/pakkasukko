import {appendTestOrderToggle} from './test-order-admin.js?v=2';
import {appendOrderHistoryActions} from './order-history-admin.js?v=1';
import {markControlValues,reconcileCards} from './admin-live.js?v=1';
import {appendSubmittedAt} from './admin-shell.js?v=11-test-order';

export async function renderVideoOrders(box,request,onLoaded){
 const doc=box.ownerDocument;
 const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const labels={pending:'Ожидает подтверждения',confirmed:'В работе',completed:'Готово / отправлено',declined:'Отклонён',cancelled:'Отменён'};
 const transitions={pending:['pending','confirmed','declined','cancelled'],confirmed:['confirmed','completed','cancelled'],completed:['completed'],declined:['declined'],cancelled:['cancelled']};
 try{
 const {orders}=await request('/api/admin/video-orders');
 const fragment=doc.createDocumentFragment();
 const openIds=new Set([...box.querySelectorAll('details.booking-disclosure[open]')].map(card=>card.id));
 if(!orders.length)fragment.append(el('p','Заказов по дате получения пока нет.'));
 for(const v of orders){
  const card=el('details',undefined,'record booking-disclosure');
  card.id='video-order-'+v.id;card.open=openIds.has(card.id);card.dataset.snapshot=JSON.stringify(v);
  card.dataset.videoOrderGroup=v.trashed_at?'trash':['pending','confirmed','completed'].includes(v.status)?v.status:'history';
  const heading=el('summary',undefined,'booking-disclosure-heading');
  const title=el('span',undefined,'booking-disclosure-title');
  title.append(el('strong',v.name+' · '+v.service,'booking-disclosure-name'),
   el('span','Получение: '+v.delivery_date.split('-').reverse().join('.'),'booking-disclosure-time'));
  const badge=el('span',undefined,'booking-header-status');
  badge.append(el('span',v.trashed_at?'В корзине':labels[v.status]||v.status,'pill '+v.status));
  if(v.is_test)badge.append(el('span','Тестовый заказ','pill order-test-badge'));
  const marker=el('span',undefined,'booking-disclosure-marker');marker.setAttribute('aria-hidden','true');
  heading.append(title,badge,marker);
  const item=el('div',undefined,'booking-disclosure-body');
  item.append(el('p',v.name+' · '+v.email+' · '+(v.phone||'—')),el('p','Стоимость при заказе: '+v.price_label),el('p',v.message));
  card.append(heading,item);
  appendSubmittedAt(item,v.created_at);
  item.append(el('small','Заявка: '+v.id));
  const actions={id:v.id,trashed:Boolean(v.trashed_at),canTrash:['cancelled','declined'].includes(v.status),base:'/api/admin/video-orders/',request,refresh:()=>renderVideoOrders(box,request,onLoaded)};
  if(v.trashed_at){appendOrderHistoryActions(item,actions);fragment.append(card);continue;}
  appendTestOrderToggle(item,v,'video',request,()=>renderVideoOrders(box,request,onLoaded));
  const field=(title,node)=>{const l=el('label',title);l.append(node);item.append(l);return node;};
  const date=field('Дата получения',el('input'));date.type='date';date.value=v.delivery_date;date.disabled=!['pending','confirmed'].includes(v.status);
  const status=field('Статус',el('select'));for(const s of transitions[v.status]||[]){const o=el('option',labels[s]);o.value=s;status.append(o);}status.value=v.status;
  const notes=field('Заметки / согласованная стоимость',el('textarea'));notes.value=v.notes||'';notes.maxLength=1500;
  const message=el('p');message.setAttribute('role','status');
  const button=(text,fn)=>{const b=el('button',text);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn();await renderVideoOrders(box,request,onLoaded);}catch(e){message.textContent=e.message;}finally{b.disabled=false;}};item.append(b);};
  button('Сохранить',async()=>{if(!date.value)throw Error('Укажите дату.');const finishing=v.status!=='completed'&&status.value==='completed';
  if(status.value!==v.status&&!finishing){
   const prompt=status.value==='confirmed'?'Поставить заказ в работу и отправить уведомление клиенту?':'Изменить статус заказа?';
   if(!doc.defaultView.confirm(prompt))throw Error('Изменения отменены.');
  }
  const result=await request('/api/admin/video-orders/update','POST',{id:v.id,deliveryDate:date.value,status:status.value,notes:notes.value});
  if(finishing){
   card.open=false;
   card.dataset.videoOrderGroup='completed';
   const current=doc.querySelector('[data-order-filter][aria-current="page"]')?.dataset.orderFilter;
   if(current&&current!=='completed')card.hidden=true;
   const updateStatus=doc.getElementById('videoOrderUpdateStatus');
   if(updateStatus)updateStatus.textContent='Статус сохранён. Заказ теперь в разделе «Выполненные».';
  }
  if(result.notification==='failed')doc.defaultView.alert('Заказ поставлен в работу. Письмо не удалось отправить. Сообщите клиенту вручную.');});
  if(['cancelled','declined','completed'].includes(v.status))appendOrderHistoryActions(item,actions);
  item.append(message);markControlValues(item);fragment.append(card);
 }
 reconcileCards(box,fragment);
 onLoaded(orders);
 }catch(e){
  const error=el('p','Не удалось загрузить заказы: '+e.message);
  error.dataset.loadError='';
  box.querySelector('[data-load-error]')?.remove();
  box.append(error);
  onLoaded();
 }
}
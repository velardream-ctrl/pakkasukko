import {appendOrderHistoryActions} from './order-history-admin.js?v=1';
import {markControlValues} from './admin-live.js?v=1';
import {appendSubmittedAt} from './admin-shell.js?v=5';

export async function renderVideoOrders(box,request,onLoaded){
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const labels={pending:'Ожидает подтверждения',confirmed:'В работе',completed:'Готово / отправлено',declined:'Отклонён',cancelled:'Отменён'};
 const transitions={pending:['pending','confirmed','declined','cancelled'],confirmed:['confirmed','completed','cancelled'],completed:['completed'],declined:['declined'],cancelled:['cancelled']};
 box.replaceChildren();
 try{
 const {orders}=await request('/api/admin/video-orders');
 if(!orders.length)box.append(el('p','Заказов по дате получения пока нет.'));
 for(const v of orders){
  const item=el('article');item.className='record';item.dataset.videoOrderGroup=v.trashed_at?'trash':['pending','confirmed','completed'].includes(v.status)?v.status:'history';item.append(el('h3','Получение: '+v.delivery_date),el('p',labels[v.status]+' · '+v.service),el('p',v.name+' · '+v.email+' · '+(v.phone||'—')),el('p','Стоимость при заказе: '+v.price_label),el('p',v.message));
  appendSubmittedAt(item,v.created_at);
  item.append(el('small','Заявка: '+v.id));
  const actions={id:v.id,trashed:Boolean(v.trashed_at),canTrash:['cancelled','declined'].includes(v.status),base:'/api/admin/video-orders/',request,refresh:()=>renderVideoOrders(box,request,onLoaded)};
  if(v.trashed_at){appendOrderHistoryActions(item,actions);box.append(item);continue;}
  const field=(title,node)=>{const l=el('label',title);l.append(node);item.append(l);return node;};
  const date=field('Дата получения',el('input'));date.type='date';date.value=v.delivery_date;date.disabled=!['pending','confirmed'].includes(v.status);
  const status=field('Статус',el('select'));for(const s of transitions[v.status]||[])status.add(new Option(labels[s],s));status.value=v.status;
  const notes=field('Заметки / согласованная стоимость',el('textarea'));notes.value=v.notes||'';notes.maxLength=1500;
  const message=el('p');message.setAttribute('role','status');
  const button=(text,fn)=>{const b=el('button',text);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn();await renderVideoOrders(box,request,onLoaded);}catch(e){message.textContent=e.message;}finally{b.disabled=false;}};item.append(b);};
  button('Сохранить',async()=>{if(!date.value)throw Error('Укажите дату.');if(status.value!==v.status){
   const prompt=status.value==='confirmed'?'Поставить заказ в работу и отправить уведомление клиенту?':'Изменить статус заказа?';
   if(!confirm(prompt))throw Error('Изменения отменены.');
  }
  const result=await request('/api/admin/video-orders/update','POST',{id:v.id,deliveryDate:date.value,status:status.value,notes:notes.value});
  if(result.notification==='failed')alert('Заказ поставлен в работу. Письмо не удалось отправить. Сообщите клиенту вручную.');});
  if(['cancelled','declined','completed'].includes(v.status))appendOrderHistoryActions(item,actions);
  item.append(message);markControlValues(item);box.append(item);
 }
 onLoaded(orders);
 }catch(e){
  const error=el('p','Не удалось загрузить заказы: '+e.message);
  error.dataset.loadError='';
  box.append(error);
  onLoaded();
 }
}
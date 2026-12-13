import {requestReceipt} from './request-receipt.js';
export function showBookingReceipt(result,service,city){
 const visits=result.receipts||[],payments=visits.filter(v=>v.paymentUrl);
 const dialog=document.createElement('dialog');dialog.className='booking-receipt';
 dialog.setAttribute('aria-labelledby','booking-receipt-title');dialog.setAttribute('aria-describedby','booking-receipt-description');
 const node=(tag,value,parent=dialog,cls)=>{const n=document.createElement(tag);if(value!==null)n.textContent=value;if(cls)n.className=cls;parent.append(n);return n;};
 const previous=document.activeElement;
 const dismiss=()=>{if(dialog.open&&typeof dialog.close==='function')dialog.close();else cleanup();};
 function cleanup(){dialog.remove();if(previous&&document.contains(previous))previous.focus();}
 const topClose=node('button','×',dialog,'receipt-close');topClose.type='button';topClose.setAttribute('aria-label','Закрыть подтверждение');topClose.addEventListener('click',dismiss);
 const decoration=node('div','✦　❄　✧　❄　✦',dialog,'receipt-stars');decoration.setAttribute('aria-hidden','true');
 const title=node('h2','🎄 Заявка принята!',dialog,'receipt-title');title.id='booking-receipt-title';
 const intro=node('p',requestReceipt,dialog,'receipt-intro');
 const pendingGift='Подарок друзьям: одноразовый промокод на 5 € появится после подтверждения визита Дедом Морозом.';
 const body=node('div',null,dialog,'receipt-layout');
 const portrait=node('div',null,body,'receipt-portrait');portrait.setAttribute('aria-hidden','true');
 const photo=node('img',null,portrait);photo.src='./assets/pakkasukko-ded-moroz.webp';photo.alt='';photo.decoding='async';
 const gifts=node('div','🎁',portrait,'receipt-gifts');
 const content=node('div',null,body,'receipt-content');
 node('h3','✦  Ваш заказ  ✦',content,'receipt-order-heading');
 const dateLabel=date=>{const [y,m,d]=date.split('-');const months=['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];return months[Number(m)-1]?Number(d)+' '+months[Number(m)-1]+' '+y:date;};
 function row(parent,icon,label,value,cls){
  const line=node('div',null,parent,'receipt-row');
  const symbol=node('span',icon,line,'receipt-symbol');symbol.setAttribute('aria-hidden','true');
  node('dt',label,line);node('dd',value,line,cls);return line;
 }
 for(const [index,visit] of visits.entries()){
  const card=node('section',null,content,'receipt-visit');
  if(visits.length>1)node('h4','Визит '+(index+1)+' из '+visits.length,card);
  const list=node('dl',null,card);
  const [date,time]=(visit.time||'').split('T');
  row(list,'🎁','Программа',service);
  row(list,'▦','Дата',dateLabel(date));
  row(list,'◷','Время',(time||'')+' (Финляндия)');
  if(city||visit.address)row(list,'⌂','Адрес',[city,visit.address].filter(Boolean).join(', '));
  row(list,'✓','Статус',visit.paymentUrl?'Ожидает предоплату':'Ожидает согласования','receipt-status');
  if(visit.summary)node('p',visit.summary,card,'receipt-summary');
  if(visit.friendGiftPending===true)node('p',pendingGift,card,'receipt-gift-pending');
  if(visit.paymentUrl){const a=node('a','Открыть счёт предоплаты',card,'receipt-payment');a.href=visit.paymentUrl;}
 }
 const info=node('p',payments.length?'Выбранное время временно зарезервировано. Для окончательного подтверждения оплатите предоплату по указанному счёту.':'Выбранное время зарезервировано. Дед Мороз свяжется с вами для уточнения деталей праздника. Это ещё не окончательное подтверждение.',dialog,'receipt-info');
 info.id='booking-receipt-description';
 const close=node('button','❄　Понятно　❄',dialog,'receipt-done');close.type='button';close.addEventListener('click',dismiss);
 node('p','До встречи в зимней сказке!',dialog,'receipt-signoff');
 dialog.addEventListener('close',cleanup,{once:true});
 document.body.append(dialog);
 if(typeof dialog.showModal==='function'){dialog.showModal();close.focus({preventScroll:true});}
 else{dialog.remove();alert(requestReceipt+' '+(payments.length?'Откройте счёт по ссылке под формой.':'Ожидайте согласования.')+' '+visits.map(v=>v.time.replace('T',' ')+' — '+v.address).join('; ')+(visits.some(v=>v.friendGiftPending===true)?' '+pendingGift:''));}
 return dialog;
}

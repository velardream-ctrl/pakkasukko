export function mountLocalBookingNotice(doc,slots,eligible,text){
 const banner=doc.createElement('aside');banner.className='local-booking-notice';banner.hidden=true;banner.setAttribute('role','status');
 const heading=doc.createElement('strong');heading.textContent='🎅 Особенности выездов до 24 декабря';
 const copy=doc.createElement('p');copy.textContent=text;banner.append(heading,copy);slots.before(banner);
 let current='',acknowledged=false,active=null;
 function update(date){if(date!==current){current=date;acknowledged=false;}banner.hidden=!eligible(date);}
 function onTimeSelected(date){
  if(!eligible(date)||acknowledged||active)return;
  acknowledged=true;
  const dialog=doc.createElement('dialog');dialog.className='local-booking-dialog';dialog.setAttribute('aria-labelledby','local-booking-title');
  if(typeof dialog.showModal!=='function'){doc.defaultView.alert(text);return;}
  const title=doc.createElement('h2');title.id='local-booking-title';title.textContent='🎅 Важно перед бронированием';
  const para=doc.createElement('p');para.textContent=text;
  const button=doc.createElement('button');button.type='button';button.textContent='Понятно, продолжить';button.className='btn btn-dark';
  dialog.append(title,para,button);doc.body.append(dialog);active=dialog;
  dialog.addEventListener('close',()=>{active=null;dialog.remove();},{once:true});
  button.addEventListener('click',()=>dialog.close());
  try{dialog.showModal();}catch{dialog.remove();active=null;doc.defaultView.alert(text);}
 }
 return {update,onTimeSelected};
}

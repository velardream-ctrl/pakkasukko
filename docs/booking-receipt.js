export function showBookingReceipt(result,service,city){
 const visits=result.receipts||[],payments=visits.filter(v=>v.paymentUrl);
 const dialog=document.createElement('dialog');dialog.className='booking-receipt';dialog.setAttribute('aria-labelledby','booking-receipt-title');
 const node=(tag,value,parent=dialog)=>{const n=document.createElement(tag);n.textContent=value;parent.append(n);return n;};
 node('div','✓').className='receipt-check';
 const title=node('h2','Заявка принята!');title.id='booking-receipt-title';
 node('p',payments.length?'Время временно зарезервировано. Для окончательного подтверждения оплатите предоплату по счёту.':'Выбранное время зарезервировано за вашей заявкой. Ожидайте согласования с Дедом Морозом. Это ещё не окончательное подтверждение.');
 node('h3',service);
 for(const visit of visits){
  const card=node('section','');card.className='receipt-visit';
  const [date,time]=visit.time.split('T');
  node('strong',date.split('-').reverse().join('.')+' в '+time+' (Финляндия)',card);
  node('p',[city,visit.address].filter(Boolean).join(', '),card);
  node('p',visit.summary||'',card);
  if(visit.paymentUrl){const a=node('a','Открыть счёт предоплаты',card);a.href=visit.paymentUrl;a.className='btn btn-dark';}
 }
 node('p','Спасибо! С вами свяжутся по указанным контактам.');
 const close=node('button','Понятно');close.type='button';close.className='btn btn-dark';
 close.addEventListener('click',()=>dialog.close());
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 document.body.append(dialog);
 if(typeof dialog.showModal==='function'){dialog.showModal();close.focus();}
 else{dialog.remove();alert('Заявка принята! '+(payments.length?'Откройте счёт по ссылке под формой.':'Ожидайте согласования.')+' '+visits.map(v=>v.time.replace('T',' ')+' — '+v.address).join('; '));}
}

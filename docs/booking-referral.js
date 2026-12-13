export const referralCardId=id=>'booking-'+id;
function localStamp(value){
 const match=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(value||'');
 return match?match[3]+'.'+match[2]+'.'+match[1]+' в '+match[4]+' (Финляндия)':'';
}

export function focusReferralBooking(doc,id){
 const el=doc.getElementById(referralCardId(id));
 if(!el||el.hidden)return false;
 const summary=el.tagName==='DETAILS'&&el.querySelector('summary');
 if(summary)el.open=true;else el.tabIndex=-1;
 const target=summary||el;
 target.focus({preventScroll:true});
 target.scrollIntoView?.({block:'center'});
 return true;
}

export function appendBookingReferral(card,booking,openSource=null){
 if(!booking.referral_booking_id||!booking.referral_code)return null;
 const doc=card.ownerDocument;
 const block=doc.createElement('section');
 block.className='booking-referral';
 const title=doc.createElement('strong');title.textContent=booking.referral_name?'Заказ по рекомендации: '+booking.referral_name:'Заказ по рекомендации';
 const details=doc.createElement('p');
 details.append(doc.createTextNode('Применён код '));
 const code=doc.createElement('code');code.textContent=booking.referral_code;
 details.append(code,doc.createTextNode('.'));
 block.append(title,details);
 const place=[booking.referral_city,booking.referral_address].filter(Boolean).join(', ');
 const time=localStamp(booking.referral_requested_start);
 const sourceLabel=[place,time].filter(Boolean).join(' · ');
 if(sourceLabel){
  const source=doc.createElement('small');source.textContent='Исходная заявка № '+booking.referral_booking_id.slice(0,8).toUpperCase()+': '+sourceLabel;
  block.append(source);
 }
 if(openSource){
  const lead=doc.createElement('p');
  const link=doc.createElement('button');link.type='button';link.textContent='Открыть исходный заказ';
  link.addEventListener('click',()=>openSource());
  lead.append(link);block.append(lead);
 }
 card.append(block);
 return block;
}

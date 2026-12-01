export const emailValid=s=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s||'').trim());
export const phoneValid=s=>String(s||'').replace(/\D/g,'').length>=5&&/^[+\d\s().-]+$/.test(String(s||'').trim());
function message(field){
 if(field.disabled||!field.willValidate)return '';
 if(field.required&&(field.type==='checkbox'?!field.checked:!String(field.value).trim()))return field.type==='checkbox'?'Подтвердите согласие.':'Заполните обязательное поле.';
 if(field.name==='email'&&!emailValid(field.value))return 'Укажите действительный email, например name@example.com.';
 if(field.name==='phone'&&!phoneValid(field.value))return 'Укажите номер телефона с кодом страны или города.';
 if(!field.validity.valid)return field.validity.tooShort?'Введите больше символов.':'Проверьте значение этого поля.';
 return '';
}
function mark(field,error){
 let hint=field.parentElement.querySelector(':scope > .booking-field-error');
 if(error){
  if(!hint){hint=field.ownerDocument.createElement('span');hint.className='booking-field-error';hint.setAttribute('role','alert');field.parentElement.append(hint);}
  hint.textContent=error;field.setAttribute('aria-invalid','true');
 }else{hint?.remove();field.removeAttribute('aria-invalid');}
}
export function attachBookingValidation(form){
 const fields=()=>Array.from(form.elements).filter(f=>['INPUT','SELECT','TEXTAREA'].includes(f.tagName));
 const clear=()=>fields().forEach(f=>{if(f.hasAttribute('aria-invalid'))mark(f,'');});
 form.addEventListener('reset',clear);
 for(const event of ['input','change'])form.addEventListener(event,e=>{if(e.target.hasAttribute?.('aria-invalid'))mark(e.target,message(e.target));});
 return function validate(status){
  let first=null;
  for(const field of fields()){
   if(field.hidden||field.closest('[hidden]'))continue;
   const error=message(field);if(error&&!first)first=field;
   if(error||field.hasAttribute('aria-invalid'))mark(field,error);
  }
  if(first){status.textContent='Заявка не отправлена. Заполните выделенные красным поля.';first.scrollIntoView?.({block:'center',behavior:'auto'});first.focus?.({preventScroll:true});return false;}
  return true;
 };
}
export function submissionId(){
 if(typeof crypto.randomUUID==='function')return crypto.randomUUID();
 const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
 const hex=Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');return hex.slice(0,8)+'-'+hex.slice(8,12)+'-'+hex.slice(12,16)+'-'+hex.slice(16,20)+'-'+hex.slice(20);
}

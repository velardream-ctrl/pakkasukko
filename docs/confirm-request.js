let token;
const button=document.getElementById('confirm-action');
const status=document.getElementById('confirm-status');
const title=document.getElementById('confirm-title');
const intro=document.querySelector('.intro');
const portal=document.getElementById('open-my-orders');
function notice(text,state=''){
 status.textContent=text;
 status.dataset.state=state;
}
function readLink() {
  token=location.hash.slice(1);
  history.replaceState(null,'',location.pathname);
  title.textContent='Вы отправили заявку?';
  intro.hidden=false;
  button.hidden=false;
  portal.hidden=true;
  button.disabled=!token||token==='preview';
  notice(token==='preview'?'Вы открыли письмо для проверки оформления.':token?'':'Откройте ссылку из письма.');
}
readLink();
window.addEventListener('hashchange',readLink);
button.onclick=async()=>{
 if(!token||token==='preview'||button.disabled)return;
 button.disabled=true;
 notice('Подтверждаем заявку…');
 try{
  const response=await fetch('/api/confirm-request',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})});
  const result=await response.json();
  if(!response.ok||result.ok!==true)throw Error(result.error||'Подтверждение не удалось. Попробуйте ещё раз.');
  title.textContent='Заявка подтверждена вами';
  intro.hidden=true;
  notice('Дед Мороз свяжется с вами, чтобы согласовать дату и время. Визит ещё не подтверждён, оплата не производилась. При первом подтверждении сайт отправляет отдельное письмо со ссылкой для входа в «Мои заявки». Если оно не придёт, запросите ссылку в кабинете.','success');
  button.hidden=true;
  portal.hidden=false;
 }catch(error){
  notice(error.message,'error');
  button.disabled=false;
 }
};

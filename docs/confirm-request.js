let token;
const button = document.querySelector('button');
const status = document.querySelector('[role=status]');
function readLink() {
  token = location.hash.slice(1);
  history.replaceState(null, '', location.pathname);
  button.disabled = !token || token === 'preview';
  status.textContent = token === 'preview' ? 'Вы открыли письмо для проверки оформления.' : token ? '' : 'Откройте ссылку из письма.';
}
readLink();
window.addEventListener('hashchange', readLink);
button.onclick = async () => {
  button.disabled = true;
  try {
    const response = await fetch('/api/confirm-request', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({token})});
    const result = await response.json();
    if (!response.ok) throw Error(result.error);
    status.textContent = 'Заявка подтверждена вами. Дед Мороз свяжется с вами, чтобы согласовать дату и время.';
  } catch (error) {
    status.textContent = error.message;
    button.disabled = false;
  }
};

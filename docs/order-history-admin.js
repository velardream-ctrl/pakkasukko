export function appendOrderHistoryActions(container,{id,trashed=false,canTrash=false,base,request,refresh}){
 const doc=container.ownerDocument,controls=doc.createElement('div'),line=doc.createElement('p');
 controls.className='admin-actions';line.className='status';line.setAttribute('role','status');
 const make=(label,action,style)=>{
  const button=doc.createElement('button');button.type='button';button.textContent=label;
  if(style)button.className=style;
  button.onclick=action;controls.append(button);return button;
 };
 async function run(action,success){
  const buttons=[...controls.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);
  line.classList.remove('error');line.textContent='Сохраняем…';
  try{
   await request(base+action,'POST',{id});line.textContent=success;
   await refresh();
  }catch(error){line.classList.add('error');line.textContent=error.message||'Не удалось выполнить действие.';}
  finally{buttons.forEach(b=>b.disabled=false);}
 }
 if(trashed){
  make('Восстановить в архив',()=>run('untrash','Заказ восстановлен в архиве.'));
  const remove=make('Очистить этот заказ',()=>{
   remove.hidden=true;confirm.hidden=false;cancel.hidden=false;
   line.textContent='Окончательно удалить только этот заказ? Восстановить его после этого нельзя.';
   confirm.focus();
  },'decline');
  const confirm=make('Удалить окончательно',()=>run('purge','Заказ удалён.'),'decline');
  const cancel=make('Не удалять',()=>{
   remove.hidden=false;confirm.hidden=true;cancel.hidden=true;line.textContent='';remove.focus();
  });
  confirm.hidden=true;cancel.hidden=true;
 }else{
  const restore=make('Вернуть в работу',()=>{
   restore.hidden=true;really.hidden=false;back.hidden=false;
   line.textContent='Вернуть заказ? Если время свободно, оно снова будет занято этой заявкой.';
   really.focus();
  });
  const really=make('Подтвердить возврат',()=>run('restore','Заказ возвращён в работу.'));
  const back=make('Не возвращать',()=>{
   restore.hidden=false;really.hidden=true;back.hidden=true;line.textContent='';restore.focus();
  });
  really.hidden=true;back.hidden=true;
  if(canTrash)make('Переместить в корзину',()=>run('delete','Заказ в корзине. Его можно восстановить.'),'decline');
 }
 container.append(line,controls);return controls;
}

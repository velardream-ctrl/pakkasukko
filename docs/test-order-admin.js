export function appendTestOrderToggle(container,order,kind,request,onChanged){
 const doc=container.ownerDocument, form=doc.createElement('form'),label=doc.createElement('label');
 const field=doc.createElement('input'), save=doc.createElement('button'),feedback=doc.createElement('p');
 form.className='order-test-control';
 field.type='checkbox';field.checked=Boolean(order.is_test);
 label.append(field,doc.createTextNode(' Тестовый заказ — не учитывать в выручке и поездках'));
 save.type='submit';save.textContent='Сохранить отметку';feedback.setAttribute('role','status');
 form.append(label,save,feedback);container.append(form);
 form.onsubmit=async event=>{
  event.preventDefault();
  const marked=field.checked;
  if(marked===Boolean(order.is_test)){feedback.textContent='Отметка не изменилась.';return;}
  field.disabled=save.disabled=true;
  try{
   await request('/api/admin/finance/test-order','POST',{id:order.id,kind,marked});
   feedback.textContent=marked?'Заказ помечен как тестовый.':'Отметка снята.';
   await onChanged();
  }catch(error){feedback.textContent=error.message||'Не удалось сохранить отметку.';}
  finally{field.disabled=save.disabled=false;}
 };
 return form;
}

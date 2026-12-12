const details=document.getElementById('reviewSettings'),form=document.getElementById('review-form'),items=document.getElementById('review-items'),status=document.getElementById('review-status'),add=document.getElementById('review-add'),save=document.getElementById('review-save');
let revision='',loaded=false,working=false;
function el(tag,props={}){return Object.assign(document.createElement(tag),props);}
function label(text,input){const wrap=el('label',{textContent:text});wrap.append(input);return wrap;}
function state(){add.disabled=!loaded||working||items.children.length>=20; save.disabled=!loaded||working;}
async function request(data){
 const response=await fetch('/api/admin/reviews',data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{});
 const result=await response.json();
 if(!response.ok)throw Error(result.error||'Не удалось открыть отзывы.');
 return result;
}
function addRow({id=crypto.randomUUID(),quote='',credit='',published=false}={}){
 const row=el('fieldset',{className:'review-editor-row'}), legend=el('legend',{textContent:published?'На сайте':'Черновик'});
 row.dataset.id=id;
 const text=el('textarea',{name:'quote',maxLength:650,rows:3,value:quote});
 const signature=el('input',{name:'credit',maxLength:65,value:credit,placeholder:'Например: Семья из Китее'});
 const publish=el('input',{name:'published',type:'checkbox',checked:published});
 publish.addEventListener('change',()=>{legend.textContent=publish.checked?'К публикации':'Черновик';});
 const publishLabel=el('label',{className:'review-inline'});publishLabel.append(publish,el('span',{textContent:'Показывать на сайте'}));
 const remove=el('button',{type:'button',className:'review-remove',textContent:'Удалить'});
 const actions=el('div',{className:'review-actions'});actions.append(publishLabel,remove);
 remove.addEventListener('click',()=>{if(confirm('Убрать этот отзыв? Изменение вступит в силу после сохранения.')){row.remove();state();}});
 row.append(legend,label('Имя или подпись',signature),label('Текст отзыва',text),actions);
 items.append(row);state();
}
function render(result){revision=result.revision;items.replaceChildren();result.reviews.forEach(addRow);}
details.addEventListener('toggle',async()=>{
 if(!details.open||loaded||working)return;
 working=true;status.textContent='Загружаем отзывы…';state();
 try{render(await request());loaded=true;status.textContent=items.children.length?'':'Отзывов пока нет. На главной раздел скрыт.';}
 catch(e){status.textContent=e.message;}finally{working=false;state();}
});
add.addEventListener('click',()=>{if(items.children.length<20){addRow();items.lastElementChild.querySelector('[name=credit]').focus();}});
form.addEventListener('submit',async e=>{
 e.preventDefault();if(!loaded||working)return;
 working=true;state();status.textContent='Сохраняем отзывы…';
 const confirmBox=form.elements.confirmPermission;
 const reviews=Array.from(items.children,row=>({id:row.dataset.id,quote:row.querySelector('[name=quote]').value,credit:row.querySelector('[name=credit]').value,published:row.querySelector('[name=published]').checked}));
 try{
  render(await request({revision,reviews,confirmPermission:confirmBox.checked}));confirmBox.checked=false;
  status.textContent='Сохранено. На сайте показаны только отмеченные отзывы.';
 } catch(e){status.textContent=e.message;}
 finally{working=false;state();}
});

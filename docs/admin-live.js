export function reconcileCards(list,next,{preserve=()=>false}={}){
 const byId=new Map([...list.children].filter(card=>card.id).map(card=>[card.id,card]));
 const result=[...next.children].map(card=>{
  const previous=byId.get(card.id);
  if(!previous)return card;
  byId.delete(card.id);
  if(previous.dataset.snapshot===card.dataset.snapshot){delete previous.dataset.deferred;return previous;}
  if(preserve(previous)){previous.dataset.deferred='1';return previous;}
  return card;
 });
 const retained=new Set(result);
 for(const child of [...list.children])if(!retained.has(child))child.remove();
 let cursor=list.firstElementChild;
 for(const card of result){
  if(card!==cursor)list.insertBefore(card,cursor);
  cursor=card.nextElementSibling;
 }
}
export function localDraft(card){
 if(card.querySelector('[aria-busy="true"]'))return true;
 return [...card.querySelectorAll('input,textarea,select')].some(control=>{
  if(control.disabled)return false;
  if(control instanceof card.ownerDocument.defaultView.HTMLSelectElement)return control.dataset.savedValue!==undefined&&control.value!==control.dataset.savedValue;
  return ['checkbox','radio'].includes(control.type)?String(control.checked)!==(control.dataset.savedChecked??String(control.defaultChecked)):control.value!==(control.dataset.savedValue??control.defaultValue);
 });
}
export function markControlValues(root){
 for(const control of root.querySelectorAll('input,textarea,select')){control.dataset.savedValue=control.value;control.dataset.savedChecked=String(control.checked);}
}

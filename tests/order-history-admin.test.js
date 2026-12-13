import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {appendOrderHistoryActions} from '../docs/order-history-admin.js';
test('archive delete is reversible and permanent deletion needs a separate explicit click in trash',async()=>{
 const dom=new JSDOM('<section id="archive"></section><section id="trash"></section>');
 try{
  const {document}=dom.window,ops=[],request=async (...args)=>ops.push(args);
  const control=(section,text)=>[...section.querySelectorAll('button')].find(x=>x.textContent===text);
  const params={id:'synthetic',request,refresh:async()=>{},base:'/api/admin/bookings/'};
  const archive=document.getElementById('archive'),trash=document.getElementById('trash');
  appendOrderHistoryActions(archive,{...params,canTrash:true});
  assert.equal(control(archive,'Удалить окончательно'),undefined);
  await control(archive,'Переместить в корзину').onclick();
  assert.equal(ops[0][0],'/api/admin/bookings/delete');
  appendOrderHistoryActions(trash,{...params,trashed:true});
  assert.equal(control(trash,'Восстановить в архив').hidden,false);
  assert.equal(control(trash,'Удалить окончательно').hidden,true);
  control(trash,'Очистить этот заказ').click();
  assert.equal(ops.length,1);
  assert.equal(control(trash,'Удалить окончательно').hidden,false);
  await control(trash,'Удалить окончательно').onclick();
  assert.equal(ops[1][0],'/api/admin/bookings/purge');
 }finally{dom.window.close();}
});

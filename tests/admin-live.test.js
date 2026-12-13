import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {reconcileCards,localDraft,markControlValues} from '../docs/admin-live.js';

test('new order appears without recreating an open edited order or dropping user focus',()=>{
 const dom=new JSDOM('<div id="list"><details id="old" open data-snapshot="before"><textarea>исходный</textarea></details></div><div id="next"><details id="new" data-snapshot="new"></details><details id="old" data-snapshot="after"></details></div>');
 const d=dom.window.document;
 try{
  const list=d.getElementById('list'), next=d.getElementById('next'),old=list.firstElementChild,field=old.querySelector('textarea');
  markControlValues(old);
  field.value='не сохранять пока';field.focus();assert.equal(localDraft(old),true);
  reconcileCards(list,next,{preserve:card=>card.open||localDraft(card)});
  assert.deepEqual([...list.children].map(c=>c.id),['new','old']);
  assert.equal(list.lastElementChild,old);assert.equal(d.activeElement,field);
  assert.equal(field.value,'не сохранять пока');assert.equal(old.dataset.deferred,'1');
  field.value='исходный';old.open=false;assert.equal(localDraft(old),false);
  next.innerHTML='<details id="new" data-snapshot="new"></details><details id="old" data-snapshot="after"></details>';
  reconcileCards(list,next,{preserve:card=>card.open||localDraft(card)});
  assert.notEqual(list.lastElementChild,old);
  assert.equal(list.lastElementChild.dataset.snapshot,'after');
 }finally{dom.window.close();}
});

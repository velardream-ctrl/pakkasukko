import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
const read=p=>readFileSync(new URL('../docs/'+p,import.meta.url),'utf8');

test('review editor puts signature first and keeps publish and confirmed delete together',async()=>{
 const dom=new JSDOM(read('admin.html'),{runScripts:'outside-only',url:'https://example.test/admin'});
 const {window:w}=dom,{document:d}=w;
 const original={id:'review-1',quote:'Example review',credit:'Клиент 1',published:false};
 const calls=[];
 w.fetch=async (_url,opts)=>{
  if(opts.body){
   const data=JSON.parse(opts.body);calls.push(data);
   return {ok:true,json:async()=>({revision:'r2',reviews:data.reviews})};
  }
  return {ok:true,json:async()=>({revision:'r1',reviews:[original]})};
 };
 try{
  w.eval(read('reviews-admin.js'));
  const details=d.querySelector('#reviewSettings');
  details.open=true;details.dispatchEvent(new w.Event('toggle'));
  await new Promise(resolve=>setTimeout(resolve,10));
  const row=d.querySelector('.review-editor-row');
  assert.deepEqual([...row.querySelectorAll('input,textarea')].map(e=>e.name),['credit','quote','published']);
  const toggle=row.querySelector('.review-actions input[type=checkbox]');
  const remove=row.querySelector('.review-actions button.review-remove');
  assert.equal(toggle.checked,false);
  w.confirm=()=>false;remove.click();assert.equal(row.isConnected,true);
  row.querySelector('[name=credit]').value='Example';
  toggle.click();
  const form=d.querySelector('#review-form');
  form.querySelector('[name=confirmPermission]').checked=true;
  form.dispatchEvent(new w.Event('submit',{cancelable:true}));
  await new Promise(resolve=>setTimeout(resolve,10));
  assert.deepEqual(calls[0],{revision:'r1',reviews:[{...original,credit:'Example',published:true}],confirmPermission:true});
  w.confirm=()=>true;
  d.querySelector('.review-remove').click();
  assert.equal(d.querySelectorAll('.review-editor-row').length,0);
 }finally{w.close();}
});

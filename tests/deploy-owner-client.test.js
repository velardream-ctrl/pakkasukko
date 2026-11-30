import test from 'node:test';
import assert from 'node:assert/strict';
import {makeOwnerClient} from '../scripts/deploy-owner-client.mjs';
test('every authenticated migration refreshes stale sessions and preserves POST body',async()=>{
 let logins=0;const calls=[];const counts=new Map();
 const client=makeOwnerClient({url:'https://example.test',password:'test-password',sleep:async()=>{},fetcher:async(url,init)=>{
  const path=new URL(url).pathname;
  if(path.endsWith('/login')){logins++;return new Response('{}',{headers:{'Set-Cookie':'session='+logins+'; HttpOnly'}});}
  calls.push({path,method:init.method,body:init.body,cookie:init.headers.Cookie,origin:init.headers.Origin});
  const n=(counts.get(path)||0)+1;counts.set(path,n);
  return new Response('{}',{status:n===1?401:200});
 }});
 await client.login();
 for(const path of ['/api/admin/tariffs/competitive-2026','/api/admin/tariffs/doorstep-2026','/api/admin/editor/intro-copy-2026']){
  assert.equal((await client.request(path,{method:'POST',body:'{}'})).status,200);
 }
 assert.equal(logins,4);assert.equal(calls.length,6);
 for(let i=0;i<calls.length;i+=2){assert.notEqual(calls[i].cookie,calls[i+1].cookie);assert.equal(calls[i+1].method,'POST');assert.equal(calls[i+1].body,'{}');assert.equal(calls[i+1].origin,'https://example.test');}
});
test('non-authentication errors are not retried',async()=>{
 let requests=0;
 const client=makeOwnerClient({url:'https://example.test',password:'test',sleep:async()=>{},fetcher:async(url)=>{
  if(url.endsWith('/login'))return new Response('{}',{headers:{'Set-Cookie':'session=1'}});
  requests++;return new Response('{}',{status:500});
 }});
 assert.equal((await client.request('/api/admin/dashboard')).status,500);assert.equal(requests,1);
});

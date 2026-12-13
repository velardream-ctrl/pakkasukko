import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import worker from '../src/worker.js';
import {searchDiscovery,publicSearchPage} from '../src/public-search.js';

const host='https://pakkasukko.velardream.workers.dev';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');

test('only the two public marketing pages are discoverable from the canonical hostname',async()=>{
 const txt=await searchDiscovery(new URL('/robots.txt',host),'GET').text();
 assert.match(txt,/Disallow: \/api\//);assert.match(txt,/Sitemap: https:/);
 assert.doesNotMatch(txt,/Disallow: \/\n/);
 const sitemap=await searchDiscovery(new URL('/sitemap.xml',host),'GET').text();
 assert.deepEqual([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1]),[host+'/',host+'/joulupukki']);
 assert.match(await searchDiscovery(new URL('https://staging.example.test/robots.txt'),'GET').text(),/Disallow: \/\n/);
 assert.equal(searchDiscovery(new URL('https://staging.example.test/sitemap.xml'),'GET').status,404);
 assert.equal(searchDiscovery(new URL('/robots.txt',host),'POST'),null);
 const html=new Response('sample',{headers:{'Content-Type':'text/html'}});
 for(const path of ['/admin','/my-orders','/confirm-request.html','/prepayment','/payment-result','/video','/editor','/api/admin/dashboard'])
  assert.equal(publicSearchPage(new URL(path,host),html),false,path);
 assert.equal(publicSearchPage(new URL('/','https://staging.example.test'),html),false);
 assert.equal(publicSearchPage(new URL('/joulupukki',host),new Response('',{status:404,headers:{'Content-Type':'text/html'}})),false);
});
test('Russian and Finnish pages are cross-linked, honest and private by default in source copies',()=>{
 const ru=new JSDOM(read('docs/index.html'));
 const fi=new JSDOM(read('docs/joulupukki.html'));
 try {
  for(const [dom,lang,path] of [[ru,'ru','/'],[fi,'fi','/joulupukki']]){
   const doc=dom.window.document;
   assert.equal(doc.documentElement.lang,lang);
   assert.equal(doc.querySelector('link[rel="canonical"]').href,host+path);
   assert.equal(doc.querySelector('meta[name="robots"]').content,'noindex,nofollow');
   assert.equal(doc.querySelector('link[hreflang="ru"]').href,host+'/');
   assert.equal(doc.querySelector('link[hreflang="fi"]').href,host+'/joulupukki');
  }
  assert.match(ru.window.document.title,/Дед Мороз в Финляндии/);
  assert.match(fi.window.document.title,/Laulava joulupukki Kiteellä ja Joensuussa/);
  assert.match(fi.window.document.querySelector('main').textContent,/Varauslomake on venäjäksi/);
 }finally{ru.window.close();fi.window.close();}
});
test('worker opens only canonical public HTML and leaves private and preview pages noindex',async()=>{
 const Original=globalThis.HTMLRewriter;
 globalThis.HTMLRewriter=class{
  on(selector,handler){this.selector=selector;this.handler=handler;return this;}
  async transform(page){
   const dom=new JSDOM(await page.text());
   try{
    for(const node of dom.window.document.querySelectorAll(this.selector))this.handler.element(node);
    return new Response(dom.serialize(),{status:page.status,headers:page.headers});
   } finally {dom.window.close();}
  }
 };
 const env={ASSETS:{fetch(req){
  const u=new URL(req.url);
  const html=u.pathname.includes('joulupukki')?'docs/joulupukki.html':u.pathname.startsWith('/admin')?'docs/admin.html':'docs/index.html';
  return new Response(req.method==='HEAD'?null:read(html),{headers:{'Content-Type':'text/html; charset=utf-8','X-Robots-Tag':'noindex,nofollow'}});
 }}};
 try{
  for(const path of ['/','/joulupukki']){
   const response=await worker.fetch(new Request(host+path),env,{});
   assert.equal(response.headers.get('X-Robots-Tag'),null);
   assert.doesNotMatch(await response.text(),/name="robots"/);
  }
  for(const url of [host+'/admin',host+'/my-orders','https://other.example.test/']){
   const response=await worker.fetch(new Request(url),env,{});
   assert.equal(response.headers.get('X-Robots-Tag'),'noindex,nofollow');
   assert.match(await response.text(),/noindex,nofollow/);
  }
  const head=await worker.fetch(new Request(host+'/',{method:'HEAD'}),env,{});
  assert.equal(head.headers.get('X-Robots-Tag'),null);assert.equal(await head.text(),'');
 }finally{globalThis.HTMLRewriter=Original;}
});

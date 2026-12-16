import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM,ResourceLoader,VirtualConsole} from 'jsdom';
const read=(path)=>readFileSync(new URL('../docs/'+path,import.meta.url));
const videoId='00000000-0000-4000-8000-000000000001';
const liveLikeSite={
  cards:[{id:videoId,title:'Видеопоздравление от Деда Мороза',price:'25 €',description:'Пример видеопоздравления'}],
  pictures:{
   intro:{id:'829e5af3-18f6-4497-8b7b-78cde916c1c6',video:false},
   about:{id:'faec17ff-7544-4aa5-9d84-02edfa22c414',video:false},
   routes:{id:'477dbb8d-1de2-472a-af74-00071d715510',video:false}
  }
};
const slot={id:'legacy-test',start_at:'2099-12-24T10:00',end_at:'2099-12-24T10:30',status:'open'};
async function until(fn){for(let i=0;i<80;i++){if(fn())return;await new Promise(r=>setTimeout(r,25));}assert.fail('Expected control did not appear');}
class Fixture extends ResourceLoader{
 fetch(url){
  if(url.startsWith('https://challenges.cloudflare.com/'))return Promise.resolve(Buffer.from("window.turnstile={render:function(el,o){o.callback('mock-token');return 1},reset:function(){},remove:function(){}};"));
  const u=new URL(url);
  if(u.origin!=='https://test.pakkasukko.example')return null;
  try{return Promise.resolve(read(u.pathname.slice(1)));}catch{return null;}
 }
}
function create(file,forceLegacy,calls,errors){
 const logger=new VirtualConsole();
 logger.on('jsdomError',e=>errors.push(String(e)));
 logger.on('warn',e=>errors.push(String(e)));
 return new JSDOM(read(file.split('?')[0]).toString(),{
  url:'https://test.pakkasukko.example/'+file,
  pretendToBeVisual:true,resources:new Fixture(),runScripts:'dangerously',virtualConsole:logger,
  beforeParse(w){
   w.CSS={supports:()=>!forceLegacy};
   if(forceLegacy){
    delete w.Element.prototype.replaceChildren;
    delete w.Object.fromEntries;
    delete w.Object.hasOwn;
    delete w.Array.prototype.flatMap;
   }
   w.WebSocket=undefined;
   w.HTMLCanvasElement.prototype.getContext=()=>null;
   w.HTMLElement.prototype.scrollIntoView=()=>{};
   w.alert=()=>{};
   w.fetch=async(path,init)=>{
    calls.push({path,init});
    let data={},status=200;
    if(path==='/api/public-config')data={bookingsEnabled:true,turnstileSiteKey:'fixture',site:liveLikeSite,interviewEnabled:true,interviewVideoUrl:'https://youtu.be/Q-93_4ePMUU',fares:{km:{Kitee:0}}};
    else if(path==='/api/slots')data={slots:[slot]};
    else if(path==='/api/bookings'){data={summary:'50 €',receipts:[]};status=201;}
    else if(path==='/api/messages'){status=201;}
    else status=401;
    return {ok:status<300,status,json:async()=>data};
   };
  }
 });
}
test('legacy iPad loader opens real appointment form and retains CAPTCHA-backed submission',async t=>{
 const calls=[],errors=[],{window:w}=create('index.html',true,calls,errors),d=w.document;
 t.after(()=>w.close());
 await until(()=>d.querySelector('#slots button')&&d.querySelector('#bookingForm').dataset.captcha);
 const f=d.querySelector('#bookingForm');
 assert.equal(d.documentElement.classList.contains('pk-legacy'),true);
 assert.equal(d.querySelector('#dateSelect').value,'2099-12-24');
 assert.equal(d.querySelectorAll('#programs .card').length,4);
 assert.match(d.querySelector('.extra-card a').href,/video.html\?service=/);
 assert.match(d.querySelector('#intro-title').closest('section').querySelector('.section-media').src,/legacy-intro\.jpg$/);
 assert.match(d.querySelector('.about-photo').src,/legacy-about\.jpg$/);
 assert.match(d.querySelector('#routes .section-media').src,/legacy-routes\.jpg$/);
 assert.match(d.querySelector('[data-interview-play] img').src,/legacy-interview\.jpg$/);
 assert.equal(d.querySelector('#santa-interview').hidden,false);
 d.querySelector('[data-interview-play]').click();
 assert.match(d.querySelector('#santa-interview iframe').src,/youtube-nocookie\.com\/embed\/Q-93_4ePMUU/);
 assert.equal(d.querySelector('link[href*="legacy-ipad.css"]')!==null,true);
 d.querySelector('#slots button').click();
 d.querySelector('#slots button').blur();
 f.elements.name.value='Test Client';
 const address=f.querySelector('input[placeholder="Улица и дом"]:not([name])');
 address.value='Road 1';
 address.dispatchEvent(new w.Event('input'));
 f.elements.phone.value='+358401234567';
 f.elements.email.value='client@example.test';
 f.elements.consent.checked=true;
 delete f.dataset.captcha;
 f.dispatchEvent(new w.Event('submit',{cancelable:true}));
 assert.match(d.querySelector('#bookingMessage').textContent,/ещё не отправлена/,JSON.stringify([...f.querySelectorAll('[aria-invalid=true]')].map(e=>[e.outerHTML,e.parentElement.textContent])));
 assert.equal(calls.some(x=>x.path==='/api/bookings'),false);
 f.dataset.captcha='mock-token';
 f.dispatchEvent(new w.Event('submit',{cancelable:true}));
 await until(()=>calls.some(x=>x.path==='/api/bookings'));
 const data=JSON.parse(calls.find(x=>x.path==='/api/bookings').init.body);
 assert.equal(data.turnstileToken,'mock-token');
 assert.equal(data.visits[0].slotId,slot.id);
 assert.deepEqual(errors,[]);
});
test('modern browsers retain their original modules and do not load legacy styles',async t=>{
 const {window:w}=create('index.html',false,[],[]),d=w.document;
 t.after(()=>w.close());
 await until(()=>d.querySelector('script[type="module"][src*="/app.js?"]')||[...d.scripts].find(s=>s.src.includes('/app.js?')));
 assert.equal(d.documentElement.classList.contains('pk-legacy'),false);
 assert.equal(d.querySelector('link[href*="legacy-ipad.css"]'),null);
 assert.equal(d.querySelector('script[src*="app-legacy"]'),null);
 assert.equal([...d.scripts].find(s=>s.src.includes('/app.js?')).type,'module');
});
test('legacy contact page loads its separate protected form',async t=>{
 const calls=[],errors=[],{window:w}=create('contact.html',true,calls,errors),d=w.document;
 t.after(()=>w.close());
 await until(()=>!d.querySelector('#letterSend').disabled);
 assert.ok(d.documentElement.classList.contains('pk-legacy'));
 assert.equal(d.querySelector('#letterFields').disabled,false);
 assert.equal(calls.filter(x=>x.path==='/api/public-config').length,1);
 assert.deepEqual(errors,[]);
});

test('legacy video programme opens the protected order form',async t=>{
 const calls=[],errors=[],{window:w}=create('video.html?service='+videoId,true,calls,errors),d=w.document;
 t.after(()=>w.close());
 await until(()=>!d.querySelector('#videoSend').disabled);
 assert.ok(d.documentElement.classList.contains('pk-legacy'));
 assert.equal(d.querySelector('#videoTitle').textContent,liveLikeSite.cards[0].title);
 assert.equal(d.querySelector('#videoFields').disabled,false);
 assert.ok(d.querySelector('input[name="deliveryDate"]').min);
 assert.deepEqual(errors,[]);
});

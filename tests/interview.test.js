import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {interviewTextDefaults,parseInterviewVideo} from '../docs/interview-copy.js';
import {applyInterview,mountInterviewSettings} from '../docs/interview.js';
import {bindPage,initial,renderPage} from '../docs/site.js';
import worker from '../src/worker.js';

test('interview stays hidden by default, sits after About, and loads YouTube only on click',()=>{
 const {document:doc}=new JSDOM(readFileSync(new URL('../docs/index.html',import.meta.url),'utf8')).window;
 doc.querySelectorAll('canvas').forEach(canvas=>canvas.remove());
 const section=doc.querySelector('#santa-interview');
 assert.equal(section.hidden,true);
 renderPage(doc,initial(),bindPage(doc),'phone');
 assert.equal(section.hidden,true);
 assert.equal(section.previousElementSibling.id,'about');
 applyInterview(doc,true,{...interviewTextDefaults,title:'Новогодняя встреча',description:'<b>Текст без разметки</b>'});
 assert.equal(section.hidden,false);
 assert.equal(section.querySelector('[data-interview-text="title"]').textContent,'Новогодняя встреча');
 assert.equal(section.querySelector('[data-interview-text="description"]').textContent,'<b>Текст без разметки</b>');
 assert.equal(section.querySelector('[data-interview-text="description"] b'),null);
 assert.equal(section.querySelector('iframe'),null);
 section.querySelector('[data-interview-play]').click();
 assert.match(section.querySelector('iframe').src,/youtube-nocookie\.com\/embed\/Q-93_4ePMUU/);
 assert.equal(section.querySelector('iframe').allowFullscreen,true);
 applyInterview(doc,true,interviewTextDefaults,'https://www.youtube.com/watch?v=AbcDEF_1234');
 assert.equal(section.querySelector('iframe'),null);
 assert.equal(section.querySelector('[data-interview-play] img').hidden,true);
 assert.equal(section.querySelector('.interview-source').href,'https://youtu.be/AbcDEF_1234');
 section.querySelector('[data-interview-play]').click();
 assert.match(section.querySelector('iframe').src,/youtube-nocookie\.com\/embed\/AbcDEF_1234/);

 applyInterview(doc,false);
 assert.equal(section.hidden,true);
 assert.equal(section.querySelector('iframe'),null);
 assert.equal(section.querySelector('[data-interview-play]').hidden,false);
});

test('owner can persist text, video and visibility; previous clients preserve video',async()=>{
 const token='a'.repeat(72), password='test-password', enc=new TextEncoder();
 const key=await crypto.subtle.importKey('raw',enc.encode(password),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const digest=Buffer.from(await crypto.subtle.sign('HMAC',key,enc.encode('pakkasukko-owner-session:v2:'+token))).toString('hex');
 const rows=new Map();
 const env={ADMIN_PASSWORD:password,SESSION_SECRET:'test-secret',DB:{prepare(sql){
  return{bind(...params){
   return{async first(){
    if(sql.includes('FROM sessions'))return params[0]===digest?{expires:Date.now()+10000}:null;
    return rows.has(params[0])?{value:rows.get(params[0])}:null;
   },async run(){assert.match(sql,/INSERT INTO booking_settings/);rows.set(...params);}};
  },async first(){return null;}};
 },async batch(statements){for(const item of statements)await item.run();}
 }};
 const base='https://santa.example';
 const call=(path,{auth=true,value,origin=base}={})=>worker.fetch(new Request(base+path,{
  method:value===undefined?'GET':'POST',
  headers:{...(auth?{Cookie:'pakkasukko_session='+token}:{}),...(value===undefined?{}:{Origin:origin})},
  body:value===undefined?undefined:JSON.stringify(value)
 }),env,{});
 const path='/api/admin/interview';
 assert.equal((await call(path,{auth:false,value:{enabled:true}})).status,401);
 assert.equal((await call(path,{value:{enabled:true},origin:'https://other.example'})).status,403);
 assert.equal((await call(path,{value:{enabled:'yes'}})).status,400);
 assert.deepEqual(await (await call(path)).json(),{enabled:true,text:interviewTextDefaults,videoUrl:'https://youtu.be/Q-93_4ePMUU'});
 const text={...interviewTextDefaults,title:'Новогодняя встреча',accent:'',description:'Новый текст.'};
 assert.equal((await call(path,{value:{enabled:false,text:{...text,description:' '}}})).status,400);
 const videoUrl='https://youtu.be/AbcDEF_1234';
 assert.equal((await call(path,{value:{enabled:false,text,videoUrl:'https://example.com/watch?v=AbcDEF_1234'}})).status,400);
 assert.equal(rows.size,0);
 assert.deepEqual(await (await call(path,{value:{enabled:true,text,videoUrl:videoUrl+'?si=example'}})).json(),{enabled:true,text,videoUrl});
 const config=await (await call('/api/public-config',{auth:false})).json();
 assert.equal(config.interviewEnabled,true);
 assert.deepEqual(config.interviewText,text);
 assert.equal(config.interviewVideoUrl,videoUrl);
 assert.deepEqual(await (await call(path,{value:{enabled:false}})).json(),{enabled:false,text,videoUrl});
 assert.equal((await (await call('/api/public-config',{auth:false})).json()).interviewEnabled,false);
 assert.deepEqual([...rows],[['homepage_interview','0'],['homepage_interview_text',JSON.stringify(text)],['homepage_interview_video','AbcDEF_1234']]);
});

test('short, watch and Shorts links parse; unrelated URLs do not',()=>{
 for(const url of ['https://youtu.be/AbcDEF_1234','https://youtube.com/watch?v=AbcDEF_1234','https://www.youtube.com/shorts/AbcDEF_1234']){
  assert.equal(parseInterviewVideo(url),'AbcDEF_1234');
 }
 for(const url of ['https://youtube.com/@channel','https://www.youtube.com/playlist?list=PLabc','https://youtu.be/no','http://youtu.be/AbcDEF_1234','https://youtube.com.example.org/watch?v=AbcDEF_1234']){
  assert.equal(parseInterviewVideo(url),null);
 }
});

test('admin form shows the current link and submits the replacement',async()=>{
 const {window}=new JSDOM(readFileSync(new URL('../docs/admin.html',import.meta.url),'utf8'));
 const panel=window.document.querySelector('#interviewSettings');
 const form=panel.querySelector('form');
 const calls=[];
 mountInterviewSettings(panel,{request:async(path,method,payload)=>{
  calls.push({path,method,payload});
  return payload??{enabled:true,text:interviewTextDefaults,videoUrl:'https://youtu.be/Q-93_4ePMUU'};
 },report(){}});
 panel.open=true;
 panel.dispatchEvent(new window.Event('toggle'));
 await Promise.resolve();
 assert.equal(form.elements.videoUrl.value,'https://youtu.be/Q-93_4ePMUU');
 assert.equal(form.querySelector('fieldset').disabled,false);
 form.elements.videoUrl.value='https://youtu.be/AbcDEF_1234';
 form.dispatchEvent(new window.Event('submit',{cancelable:true}));
 await Promise.resolve();
 assert.equal(calls[1].payload.videoUrl,'https://youtu.be/AbcDEF_1234');
 assert.equal(calls[1].payload.text.title,interviewTextDefaults.title);
 window.close();
});

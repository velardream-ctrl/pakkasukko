import {defaultInterviewVideoId,parseInterviewVideo,interviewVideoUrl} from './interview-copy.js';
export function applyInterview(doc,enabled,text,videoUrl){
 const section=doc.getElementById('santa-interview');
 if(!section)return;
 section.hidden=enabled!==true;
 for(const node of section.querySelectorAll('[data-interview-text]')){
  const value=text?.[node.dataset.interviewText];
  if(typeof value==='string')node.textContent=value;
 }
 const poster=section.querySelector('[data-interview-play]');
 const frame=section.querySelector('[data-interview-frame]');
 if(section.hidden){frame?.replaceChildren();if(poster)poster.hidden=false;return;}
 if(!poster||!frame)return;
 const id=parseInterviewVideo(videoUrl)||defaultInterviewVideoId;
 const link=section.querySelector('[data-interview-text="source"]');
 if(link)link.href=interviewVideoUrl(id);
 if(poster.dataset.videoId!==id){
  frame.replaceChildren();
  poster.hidden=false;
  poster.dataset.videoId=id;
 }
 const cover=poster.querySelector('img');
 if(cover){
  cover.hidden=id!==defaultInterviewVideoId;
  if(doc.documentElement.classList.contains('pk-legacy')&&cover.getAttribute('src')!=='./assets/legacy-interview.jpg')
   cover.setAttribute('src','./assets/legacy-interview.jpg');
 }
 poster.classList.toggle('interview-play-generic',id!==defaultInterviewVideoId);
 if(poster.dataset.bound)return;
 poster.dataset.bound='true';
 poster.addEventListener('click',()=>{
  const player=doc.createElement('iframe');
  player.title=section.querySelector('h2')?.textContent?.trim()||'Видео Деда Мороза';
  player.src='https://www.youtube-nocookie.com/embed/'+poster.dataset.videoId+'?autoplay=1&playsinline=1';
  player.referrerPolicy='strict-origin-when-cross-origin';
  player.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';
  player.allowFullscreen=true;
  frame.append(player);
  poster.hidden=true;
  player.focus();
 });
}

export function mountInterviewSettings(panel,{request,report}){
 if(!panel)return;
 const form=panel.querySelector('form');
 const fields=form.querySelector('fieldset');
 let ready=false,loading=false;
 const update=result=>{
  form.elements.enabled.checked=result.enabled===true;
  form.elements.videoUrl.value=result.videoUrl??interviewVideoUrl(defaultInterviewVideoId);
  for(const node of form.querySelectorAll('[data-interview-input]')){
   node.value=result.text?.[node.name]??'';
  }
 };
 panel.addEventListener('toggle',async()=>{
  if(!panel.open||ready||loading)return;
  loading=true;
  report('Загружаем настройки…');
  try{
   update(await request('/api/admin/interview'));
   ready=true;
   fields.disabled=false;
   report('');
  }catch(error){report(error.message,true);}
  finally{loading=false;}
 });
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(!ready||fields.disabled)return;
  const text=Object.fromEntries(Array.from(form.querySelectorAll('[data-interview-input]'),node=>[node.name,node.value]));
  const enabled=form.elements.enabled.checked;
  fields.disabled=true;
  try{
   const result=await request('/api/admin/interview','POST',{enabled,text,videoUrl:form.elements.videoUrl.value});
   update(result);
   report(result.enabled?'Настройки сохранены. Видео видно на главной.':'Настройки сохранены. Видео скрыто с главной.');
  }catch(error){report(error.message,true);}
  finally{fields.disabled=false;}
 });
}

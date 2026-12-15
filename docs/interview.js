const videoId='Q-93_4ePMUU';
export function applyInterview(doc,enabled){
 const section=doc.getElementById('santa-interview');
 if(!section)return;
 section.hidden=enabled!==true;
 const poster=section.querySelector('[data-interview-play]');
 const frame=section.querySelector('[data-interview-frame]');
 if(section.hidden){frame?.replaceChildren();if(poster)poster.hidden=false;return;}
 if(!poster||!frame||poster.dataset.bound)return;
 poster.dataset.bound='true';
 poster.addEventListener('click',()=>{
  const player=doc.createElement('iframe');
  player.title='Интервью с Дедом Морозом у Бабушки Морошки';
  player.src='https://www.youtube-nocookie.com/embed/'+videoId+'?autoplay=1&playsinline=1';
  player.referrerPolicy='strict-origin-when-cross-origin';
  player.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';
  player.allowFullscreen=true;
  frame.append(player);
  poster.hidden=true;
  player.focus();
 });
}

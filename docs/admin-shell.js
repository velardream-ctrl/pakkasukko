export const pageTitles={overview:'Обзор',orders:'Заказы',calendar:'Календарь',messages:'Сообщения',finance:'Финансы',pricing:'Тарифы и программы',gifts:'Сертификаты',website:'Редактор сайта',settings:'Настройки',more:'Все разделы'};
export function mountAdminNavigation(doc,win){
 const root=doc.getElementById('dashboard'),title=doc.getElementById('adminPageTitle');
 const panels=[...root.querySelectorAll('[data-admin-page]')],links=[...root.querySelectorAll('[data-admin-link]')];
 let current=null;
 function route(){
  let key=win.location.hash.slice(1);
  if(!Object.hasOwn(pageTitles,key)){
   const old=doc.getElementById(key);
   key=old?.closest('[data-admin-page]')?.dataset.adminPage||'overview';
  }
  return key;
 }
 function showCurrent({focus=false}={}){
  const key=route(),changed=key!==current;current=key;
  for(const panel of panels)panel.hidden=panel.dataset.adminPage!==key;
  for(const link of links){
   const active=link.dataset.adminLink===key||link.dataset.adminLink==='more'&&['finance','pricing','gifts','website','settings'].includes(key);
   if(active)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
  }
  title.textContent=pageTitles[key];
  if(changed&&focus&&!root.classList.contains('hidden')){title.focus({preventScroll:true});win.scrollTo(0,0);}
  return key;
 }
 win.addEventListener('hashchange',()=>showCurrent({focus:true}));
 showCurrent();return {showCurrent};
}
export function updateAdminOverview(doc,state){
 const bookings=state.bookings||[],slots=state.slots||[],messages=state.messages||[];
 const active=bookings.filter(b=>!b.final_status&&['pending','confirmed'].includes(b.status));
 const used=new Set(active.map(b=>b.slot_id));
 const localNow=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Helsinki',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date()).replace(' ','T');
 const values={pending:active.filter(b=>b.status==='pending').length,confirmed:active.filter(b=>b.status==='confirmed').length,free:slots.filter(s=>s.status==='open'&&!used.has(s.id)&&s.start_at>localNow).length,unread:messages.filter(m=>m.status==='unread').length};
 for(const [key,value] of Object.entries(values)){const node=doc.getElementById('metric-'+key);if(node)node.textContent=String(value);}
 for(const badge of doc.querySelectorAll('[data-admin-count]')){const value=badge.dataset.adminCount==='orders'?values.pending:values.unread;badge.hidden=!value;badge.textContent=String(value);}
 return values;
}

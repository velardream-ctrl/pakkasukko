export const interviewTextDefaults=Object.freeze({
 kicker:'ИНТЕРВЬЮ С ДЕДОМ МОРОЗОМ',
 title:'В гостях у',
 accent:'Бабушки Морошки',
 description:'Откуда берутся Деды Морозы, верят ли в них современные дети и какие смешные истории случаются на утренниках? Илья Дмитриев рассказывает о жизни Деда Мороза в Финляндии.',
 watch:'Смотреть интервью',
 booking:'Пригласить Деда Мороза',
 credit:'Канал «Бабушка Морошка»',
 source:'Открыть на YouTube'
});
export const interviewTextLimits=Object.freeze({kicker:65,title:100,accent:100,description:600,watch:45,booking:55,credit:85,source:45});
export function validateInterviewText(value){
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const result={};
 for(const [key,limit] of Object.entries(interviewTextLimits)){
  if(typeof value[key]!=='string'||value[key].length>limit)return null;
  const text=value[key].trim();
  if(!text&&key!=='accent')return null;
  result[key]=text;
 }
 return result;
}

export const defaultInterviewVideoId='Q-93_4ePMUU';
export function parseInterviewVideo(value){
 if(typeof value!=='string'||value.length>500)return null;
 try{
  const url=new URL(value.trim());
  if(url.protocol!=='https:'||url.port||url.username||url.password)return null;
  let id;
  if(url.hostname==='youtu.be')id=/^\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  if(['youtube.com','www.youtube.com','m.youtube.com'].includes(url.hostname)){
   id=url.pathname==='/watch'?url.searchParams.get('v'):/^\/(?:shorts|live|embed)\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  }
  return typeof id==='string'&&/^[A-Za-z0-9_-]{11}$/.test(id)?id:null;
 }catch{return null;}
}
export const interviewVideoUrl=id=>'https://youtu.be/'+id;

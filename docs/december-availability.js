import {cityKey} from './city-distance.js';
// Local service geography is separate from availability. The calendar in D1 is authoritative for times.
export const localDecemberCities=['Китее','Пухос','Тохмаярви','Кесалахти','Ряаккюля','Йоэнсуу','Савонлинна'];
export const decemberNotice='До 24 декабря Дед Мороз принимает заказы в Китее и ближайших районах: Пухос, Тохмаярви, Кесалахти, Ряаккюля, Йоэнсуу и Савонлинна. Более дальние поездки возможны с 24 декабря. Время выезда зависит от города; точный маршрут согласуем при подтверждении заявки.';
const shortDays=new Set([2,5]),freeDays=new Set([6,12,13,15,19,20,21,22,23]);
const travel={kitee:0,puhos:30,'tohmajärvi':45,'kesälahti':45,'rääkkylä':60,joensuu:90,savonlinna:120};
const clock=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
const minute=s=>Number(s.slice(11,13))*60+Number(s.slice(14,16));
export function earlyDecember(date){return date>='2026-12-02'&&date<='2026-12-23';}
export function localEnd(date){if(!earlyDecember(date))return null;const day=Number(date.slice(8,10));return freeDays.has(day)?19*60:shortDays.has(day)?13*60+30:14*60;}
// These initial return times protect the original work schedule. The administrator
// can override or clear them independently of the actual calendar.
export function defaultDecemberReturnBy(){
 const result={};for(let day=2;day<=23;day++){
  const date='2026-12-'+String(day).padStart(2,'0');
  if(!freeDays.has(day))result[date]=clock(localEnd(date));
 }return result;
}
export function validReturnBy(value){return value===null||typeof value==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);}
export function normalizeDecemberReturnBy(saved){
 const result=defaultDecemberReturnBy();
 if(saved&&typeof saved==='object'&&!Array.isArray(saved))for(const [date,value] of Object.entries(saved)){
  if(earlyDecember(date)&&/^2026-12-\d{2}$/.test(date)&&validReturnBy(value))result[date]=value;
 }
 return result;
}
export function cityEnd(date,city,returnBy=null){
 if(!earlyDecember(date))return null;
 const key=cityKey(city);if(!Object.hasOwn(travel,key))return -1;
 if(!returnBy||key==='kitee')return null;
 return Number(returnBy.slice(0,2))*60+Number(returnBy.slice(3,5))-travel[key];
}
export function decemberSlotAllowed(slot,city,returnBy=null){
 const date=slot.start_at.slice(0,10);if(!earlyDecember(date))return true;
 const end=cityEnd(date,city,returnBy);
 return end!==-1&&slot.end_at.slice(0,10)===date&&(end===null||minute(slot.end_at)<=end);
}
export function decemberSlots(){
 const slots=[];for(let day=2;day<=23;day++){
  const date='2026-12-'+String(day).padStart(2,'0');
  for(let n=600;n+30<=localEnd(date);n+=30)slots.push({start_at:date+'T'+clock(n),end_at:date+'T'+clock(n+30),note:'До 24.12: только местные выезды; время зависит от города.'});
 }return slots;
}

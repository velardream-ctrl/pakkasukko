import {cityKey} from './city-distance.js';
// Temporary local service dates only; December 24 onward is unchanged.
export const localDecemberCities=['Китее','Пухос','Тохмаярви','Кесалахти','Ряаккюля','Йоэнсуу','Савонлинна'];
export const decemberNotice='До 24 декабря Дед Мороз принимает заказы в Китее и ближайших районах: Пухос, Тохмаярви, Кесалахти, Ряаккюля, Йоэнсуу и Савонлинна. Более дальние поездки возможны с 24 декабря. Время выезда зависит от города; точный маршрут согласуем при подтверждении заявки.';
const shortDays=new Set([2,5,21,22,23]),freeDays=new Set([6,12,13,15,19,20]);
const travel={kitee:0,puhos:30,'tohmajärvi':45,'kesälahti':45,'rääkkylä':60,joensuu:90,savonlinna:120};
const clock=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
const minute=s=>Number(s.slice(11,13))*60+Number(s.slice(14,16));
export function earlyDecember(date){return date>='2026-12-02'&&date<='2026-12-23';}
export function localEnd(date){if(!earlyDecember(date))return null;const day=Number(date.slice(8,10));return freeDays.has(day)?19*60:shortDays.has(day)?13*60+30:14*60;}
export function cityEnd(date,city){const end=localEnd(date),key=cityKey(city);if(end===null)return null;if(!Object.hasOwn(travel,key))return -1;return freeDays.has(Number(date.slice(8,10)))?end:end-travel[key];}
export function decemberSlotAllowed(slot,city){
 const date=slot.start_at.slice(0,10);if(!earlyDecember(date))return true;
 const end=cityEnd(date,city);
 return end>=0&&slot.end_at.slice(0,10)===date&&minute(slot.start_at)>=600&&minute(slot.end_at)<=end;
}
export function decemberSlots(){
 const slots=[];for(let day=2;day<=23;day++){
  const date='2026-12-'+String(day).padStart(2,'0');
  for(let n=600;n+30<=localEnd(date);n+=30)slots.push({start_at:date+'T'+clock(n),end_at:date+'T'+clock(n+30),note:'До 24.12: только местные выезды; время зависит от города.'});
 }return slots;
}

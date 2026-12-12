const KEY='site_reviews_v1';
export const MAX_REVIEWS=20;
const starterDrafts=()=>Array.from({length:4},(_,i)=>({id:`starter-${i+1}`,quote:'',credit:`Клиент ${i+1}`,published:false}));
const isPlaceholder=credit=>/^клиент\s*\d+$/iu.test(credit.trim());
export function validateReviews(items) {
 if(!Array.isArray(items)||items.length>MAX_REVIEWS) return null;
 const seen=new Set(), output=[];
 for(const item of items){
  if(!item||typeof item!=='object'||typeof item.id!=='string'||!/^[-a-z0-9]{1,48}$/.test(item.id)||seen.has(item.id)||typeof item.quote!=='string'||typeof item.credit!=='string'||typeof item.published!=='boolean') return null;
  const quote=item.quote.trim(),credit=item.credit.trim();
  if((item.published&&!quote)||quote.length>650||credit.length>65) return null;
  seen.add(item.id);output.push({id:item.id,quote,credit,published:item.published});
 }
 return output;
}
async function load(db){
 if(!db)return {raw:'',revision:'',reviews:[]};
 const row=await db.prepare('SELECT value FROM booking_settings WHERE key=?').bind(KEY).first();
 if(!row)return {raw:'',revision:'',reviews:starterDrafts()};
 const data=JSON.parse(row.value),reviews=validateReviews(data.reviews);
 if(!reviews||typeof data.revision!=='string')throw new Error('REVIEWS_DATA_INVALID');
 return {raw:row.value,revision:data.revision,reviews};
}
export function publicReviews(reviews){
 return reviews.filter(r=>r.published&&!isPlaceholder(r.credit)).map(({quote,credit})=>({quote,credit}));
}
export async function readPublicReviews(db){
 return publicReviews((await load(db)).reviews);
}
export async function reviewsAdmin(method,db,body,reply,fail){
 const {raw,revision,reviews}=await load(db);
 if(method==='GET')return reply({revision,reviews});
 const next=validateReviews(body?.reviews);
 if(!next||typeof body?.revision!=='string')return fail('Проверьте текст отзывов и количество записей.');
 if(body.revision!==revision)return fail('Отзывы уже изменены в другой вкладке. Обновите страницу, чтобы увидеть последнюю версию.',409);
 if(next.some(r=>r.published&&isPlaceholder(r.credit)))return fail('Перед публикацией замените временную подпись на согласованную или оставьте поле пустым.');
 const previouslyPublished=new Map(reviews.filter(r=>r.published).map(r=>[r.id,r]));
 const addsPublication=next.some(r=>{const before=previouslyPublished.get(r.id);return r.published&&(!before||before.quote!==r.quote||before.credit!==r.credit);});
 if(addsPublication&&body.confirmPermission!==true)return fail('Подтвердите подлинность отзывов и разрешение на публикацию.');
 const newRevision=crypto.randomUUID();
 const result=await db.prepare('INSERT INTO booking_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE booking_settings.value=?').bind(KEY,JSON.stringify({revision:newRevision,reviews:next}),raw).run();
 if(result.meta?.changes!==1)return fail('Отзывы уже изменены в другой вкладке. Обновите страницу, чтобы увидеть последнюю версию.',409);
 return reply({revision:newRevision,reviews:next});
}

const eligible=`SELECT b.id,s.start_at,b.city,b.name,b.address,g.group_id,
 EXISTS(SELECT 1 FROM finance_test_order_exclusions x WHERE x.order_id=b.id) AS test_order,
 json_extract(q.snapshot,'$.travel') AS cap,coalesce(json_extract(q.snapshot,'$.tripCost'),json_extract(q.snapshot,'$.travel')) AS cost,
 json_extract(q.snapshot,'$.mode') AS mode
 FROM bookings b JOIN slots s ON s.id=b.slot_id JOIN booking_quotes q ON q.booking_id=b.id
 LEFT JOIN booking_details d ON d.booking_id=b.id LEFT JOIN trip_shares t ON t.booking_id=b.id
 LEFT JOIN trip_group_members g ON g.booking_id=b.id
 WHERE b.status='confirmed' AND COALESCE(d.final_status,'')!='cancelled' AND t.booking_id IS NULL
 AND json_extract(q.snapshot,'$.remote')=0 AND json_extract(q.snapshot,'$.travel') IS NOT NULL AND b.city!='Kitee' AND COALESCE(json_extract(q.snapshot,'$.giftCoversTravel'),0)=0`;
const common=`WITH eligible AS (${eligible}), target AS (SELECT * FROM eligible WHERE id=?)`;
const matches="substr(e.start_at,1,10)=substr(t.start_at,1,10) AND e.city=t.city AND e.mode=t.mode AND e.test_order=t.test_order";
const rankedTrip=common+`, ranked AS (SELECT e.id,e.cap,COUNT(*) OVER() AS n,
 CASE WHEN t.group_id IS NULL OR COUNT(*) OVER()=1 THEN e.cap ELSE MIN(e.cost) OVER() END AS pool,
 ROW_NUMBER() OVER(ORDER BY e.start_at,e.id) AS pos
 FROM eligible e JOIN target t ON ${matches}
 AND (e.id=t.id OR (t.group_id IS NOT NULL AND e.group_id=t.group_id)))`;
const shareExpr="MIN(cap,CAST(pool/n AS INTEGER)+(pos<=pool%n))";
// The same provisional division for every eligible visit in a single aggregate query.
export const financeTripSharesCTE=`WITH eligible AS (${eligible}), buckets AS (
 SELECT id,cap,COUNT(*) OVER bucket AS n,
 CASE WHEN group_id IS NULL OR COUNT(*) OVER bucket=1 THEN cap ELSE MIN(cost) OVER bucket END AS pool,
 ROW_NUMBER() OVER(PARTITION BY substr(start_at,1,10),city,mode,test_order,COALESCE(group_id,id) ORDER BY start_at,id) AS pos
 FROM eligible WINDOW bucket AS (PARTITION BY substr(start_at,1,10),city,mode,test_order,COALESCE(group_id,id))
 ), estimated AS (SELECT id,${shareExpr} AS share FROM buckets)`;

export const departureSQL=rankedTrip+`
 INSERT INTO trip_shares(booking_id,trip_id,participants,pool,share,departed)
 SELECT id,?,n,pool,${shareExpr},? FROM ranked`;

export async function estimateTripShare(db,id){
 return db.prepare(rankedTrip+` SELECT n AS participants,${shareExpr} AS share FROM ranked WHERE id=?`).bind(id,id).first();
}
export async function tripCandidates(db,id){
 const rows=await db.prepare(common+` SELECT e.id,e.name,e.address,e.start_at,
 CASE WHEN e.id=t.id OR e.group_id=t.group_id THEN 1 ELSE 0 END AS linked,
 t.group_id AS revision_group
 FROM eligible e JOIN target t ON ${matches}
 WHERE e.group_id IS NULL OR e.group_id=t.group_id ORDER BY e.start_at,e.id LIMIT 200`).bind(id).all();
 const found=rows.results||[];
 return {group:found[0]?.revision_group??null,candidates:found.map(({revision_group,...order})=>order)};
}
const validId=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
export async function ownerTripGroup(req,url,db,{parse,reply,fail}){
 const input=req.method==='POST'?await parse(req):null;
 const id=req.method==='GET'?url.searchParams.get('id'):input?.id;
 if(!validId(id))return fail('Заявка не найдена.',404);
 if(req.method==='GET')return reply(await tripCandidates(db,id));
 const selected=input?.booking_ids,previous=input?.group??null;
 if(!Array.isArray(selected)||selected.length<1||selected.length>30||!selected.includes(id)||
  new Set(selected).size!==selected.length||selected.some(x=>!validId(x))||(previous!==null&&!validId(previous)))
  return fail('Выберите до 30 заказов для поездки.');
 try{
  // Validation and membership replacement are performed in the same SQLite statement.
  // A new group id is also a revision token, so two open admin tabs cannot overwrite one another.
  const ids=JSON.stringify(selected);
  const saved=await db.prepare(`INSERT INTO trip_group_changes(id,anchor_id,expected_group,booking_ids,changed_at)
   SELECT ?,?,?,?,? WHERE NOT EXISTS(
    SELECT 1 FROM json_each(?) j
    WHERE EXISTS(SELECT 1 FROM finance_test_order_exclusions x WHERE x.order_id=j.value)
      <> EXISTS(SELECT 1 FROM finance_test_order_exclusions x WHERE x.order_id=?)
   )`).bind(crypto.randomUUID(),id,previous,ids,new Date().toISOString(),ids,id).run();
  if(!saved.meta.changes)return fail('Тестовые и реальные заказы нельзя объединять в одну поездку.',409);
 }catch(error){
  if(String(error?.message||error).includes('trip group changed'))return fail('Состав поездки изменился или выезд уже зафиксирован. Обновите список.',409);
  throw error;
 }
 return reply(await tripCandidates(db,id));
}

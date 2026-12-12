import test from 'node:test';
import assert from 'node:assert/strict';
import {validateReviews,readPublicReviews,reviewsAdmin} from '../src/reviews.js';
const review={id:'review-1',quote:'TEST: synthetic review',credit:'QA',published:false};
function fakeDB(){
 let stored;
 return {prepare(sql){return {bind(key,next,expected){assert.equal(key,'site_reviews_v1');return {
  async first(){return stored?{value:stored}:null;},
  async run(){assert.match(sql,/WHERE booking_settings.value=\?/);if((stored||'')!==expected)return {meta:{changes:0}};stored=next;return {meta:{changes:1}};}
 };}};}};
}
const reply=data=>({status:200,...data}),fail=(error,status=400)=>({status,error});
const act=(db,body)=>reviewsAdmin('POST',db,body,reply,fail);
test('publisher validates entries and rejects duplicates and limit overflow',()=>{
 assert.equal(validateReviews([review,review]),null);
 assert.equal(validateReviews(Array.from({length:21},(_,i)=>({...review,id:'r'+i}))),null);
 assert.equal(validateReviews([{...review,quote:'x'.repeat(651)}]),null);
 assert.equal(validateReviews([{...review,published:'false'}]),null);
});
test('draft, permission and public projection; edits and unpublish are covered',async()=>{
 const db=fakeDB();
 assert.deepEqual(await readPublicReviews(db),[]);
 let state=await act(db,{revision:'',reviews:[review]});assert.equal(state.status,200);
 assert.deepEqual(await readPublicReviews(db),[]);
 const publicReview={...review,published:true,privateNote:'must not leak'};
 assert.equal((await act(db,{revision:state.revision,reviews:[publicReview]})).status,400);
 state=await act(db,{revision:state.revision,reviews:[publicReview],confirmPermission:true});assert.equal(state.status,200);
 assert.deepEqual(await readPublicReviews(db),[{quote:review.quote,credit:review.credit}]);
 assert.equal((await act(db,{revision:state.revision,reviews:[{...publicReview,quote:'different'}]})).status,400);
 state=await act(db,{revision:state.revision,reviews:[review]});assert.equal(state.status,200);
 assert.deepEqual(await readPublicReviews(db),[]);
 assert.equal((await act(db,{revision:'',reviews:[]})).status,409);
});

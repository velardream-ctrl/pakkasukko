const section=document.getElementById('reviews');
const grid=document.getElementById('public-reviews');
async function render(){
 if(!section||!grid)return;
 const response=await fetch('/api/reviews',{credentials:'omit'});
 if(!response.ok)return;
 const {reviews}=await response.json();
 if(!Array.isArray(reviews)||!reviews.length)return;
 for(const {quote,credit} of reviews){
  const card=document.createElement('figure'), body=document.createElement('blockquote');
  body.textContent=quote;card.append(body);
  if(credit){const by=document.createElement('figcaption');by.textContent=credit;card.append(by);}
  grid.append(card);
 }
 section.hidden=false;
 document.querySelectorAll('[data-review-link]').forEach(link=>link.hidden=false);
}
render().catch(()=>{});

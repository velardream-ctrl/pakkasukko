// Keep authenticated smoke checks robust during Worker version propagation.
// Retry only explicit 401 responses: mutations are never retried after ambiguous errors.
export function makeOwnerClient({url,password,fetcher=fetch,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),attempts=8}){
 let cookie='';
 async function login(){
  const response=await fetcher(url+'/api/admin/login',{method:'POST',redirect:'error',headers:{Origin:url,'Content-Type':'application/json'},body:JSON.stringify({password})});
  const next=response.headers.get('set-cookie')?.split(';')[0];
  if(!response.ok||!next)throw Error('Owner login check failed (HTTP '+response.status+')');
  cookie=next;
 }
 async function request(path,{method='GET',body}={}){
  if(!path.startsWith('/api/admin/')||path.startsWith('//'))throw Error('Invalid owner endpoint');
  if(!cookie)await login();
  for(let attempt=0;attempt<attempts;attempt++){
   const response=await fetcher(url+path,{method,headers:{Cookie:cookie,...(method==='POST'?{Origin:url,'Content-Type':'application/json'}:{})},...(body===undefined?{}:{body}),cache:'no-store',redirect:'error'});
   if(response.status!==401||attempt===attempts-1)return response;
   await response.body?.cancel();
   await sleep(700*Math.min(attempt+1,4));
   await login();
  }
 }
 return {login,request};
}

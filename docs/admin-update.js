export async function checkAdminRelease({current,fetcher,parse}){
 const response=await fetcher('/admin',{cache:'no-store',credentials:'same-origin'});
 if(!response.ok)throw Error('HTTP '+response.status);
 const page=parse(await response.text());
 const next=page.querySelector('meta[name="pakkasukko-release"]')?.content;
 if(!next||!(/^[a-f0-9]{40}$/.test(next)||next==='development'))throw Error('Версия сайта недоступна.');
 return {changed:next!==current,next};
}

export function adminReleaseUrl(href,release){
 if(!/^[a-f0-9]{40}$/.test(release))throw Error('Версия сайта недоступна.');
 const url=new URL(href);
 url.searchParams.set('release',release);
 return url.href;
}

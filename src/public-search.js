const canonicalOrigin='https://pakkasukko.velardream.workers.dev';
const publicPages=new Map([
 ['/', '/'], ['/index.html','/'],
 ['/joulupukki','/joulupukki'],['/joulupukki.html','/joulupukki']
]);
const sitemapPaths=['/','/joulupukki'];
const privateTag='noindex,nofollow';
const searchHeaders={'Cache-Control':'public, max-age=300','X-Content-Type-Options':'nosniff'};
export function searchDiscovery(url,method){
 if(!['GET','HEAD'].includes(method))return null;
 const publicHost=url.origin===canonicalOrigin;
 if(url.pathname==='/robots.txt'){
  const body=publicHost?'User-agent: *\nDisallow: /api/\nSitemap: '+canonicalOrigin+'/sitemap.xml\n':'User-agent: *\nDisallow: /\n';
  return new Response(method==='HEAD'?null:body,{headers:{...searchHeaders,'Content-Type':'text/plain; charset=utf-8'}});
 }
 if(url.pathname!=='/sitemap.xml')return null;
 if(!publicHost)return new Response(method==='HEAD'?null:'Not found',{status:404,headers:{'X-Robots-Tag':privateTag}});
 const xml='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+
  sitemapPaths.map(path=>'  <url><loc>'+canonicalOrigin+path+'</loc></url>').join('\n')+'\n</urlset>\n';
 return new Response(method==='HEAD'?null:xml,{headers:{...searchHeaders,'Content-Type':'application/xml; charset=utf-8'}});
}
export function publicSearchPage(url,response){
 return url.origin===canonicalOrigin&&publicPages.has(url.pathname)&&response.status===200&&
  /^text\/html(?:;|$)/i.test(response.headers.get('Content-Type')||'');
}
// Source files are still noindex if copied to an unconfigured staging host.
export function openPublicPageToSearch(response,method){
 if(method==='HEAD')return response;
 return new HTMLRewriter().on('meta[name="robots"]',{element(element){element.remove();}}).transform(response);
}

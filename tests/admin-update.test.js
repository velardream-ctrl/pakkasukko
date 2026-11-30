import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import {checkAdminRelease} from '../docs/admin-update.js';
const parse=html=>new JSDOM(html).window.document;
const release='a'.repeat(40);
const page=version=>'<meta name="pakkasukko-release" content="'+version+'">';
test('admin refresh checks the deployed version without changing the page or session',async()=>{
 const fetcher=async(path,options)=>{assert.equal(path,'/admin');assert.equal(options.cache,'no-store');assert.equal(options.credentials,'same-origin');return new Response(page(release));};
 assert.deepEqual(await checkAdminRelease({current:release,fetcher,parse}),{changed:false,next:release});
 assert.deepEqual(await checkAdminRelease({current:'b'.repeat(40),fetcher,parse}),{changed:true,next:release});
 await assert.rejects(checkAdminRelease({current:release,fetcher:async()=>new Response('unavailable',{status:503}),parse}),/HTTP 503/);
});
test('update and data refresh remain separate controls and only update reloads',()=>{
 const html=readFileSync(new URL('../docs/admin.html',import.meta.url),'utf8');
 const js=readFileSync(new URL('../docs/admin.js',import.meta.url),'utf8');
 assert.match(html,/id="adminRefresh"/);assert.match(html,/id="adminUpdate"/);
 assert.match(js,/if\(!result.changed\)/);assert.match(js,/location\.reload\(\)/);
 assert.match(js,/if\(e.status===401\|\|!state\)/);
});

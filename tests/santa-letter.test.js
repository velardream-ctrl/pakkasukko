import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {renderSantaLetter,santaLetterEmail} from '../src/santa-letter.js';

const require=createRequire(import.meta.url);
const assets=new Map([
 ['/assets/invoice/font.ttf',readFileSync(new URL('../docs/assets/invoice/font.ttf',import.meta.url))],
 ['/assets/pakkasukko-medallion.png',readFileSync(new URL('../docs/assets/pakkasukko-medallion.png',import.meta.url))]
]);

test('Santa stationery renders as a PNG and keeps accessible text, links and PDFs',async()=>{
 const loadWasm=()=>new WebAssembly.Module(readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm')));
 const png=await renderSantaLetter('Дедушка Мороз\n\n<Привет!>',...assets.values(),loadWasm);
 assert.equal(Buffer.from(png).subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 const env={ASSETS:{fetch:async request=>new Response(assets.get(new URL(request.url).pathname))}};
 const text='Откройте https://example.test/pay?a=1&b=2';
 const attachment={filename:'invoice.pdf',content:'JVBERg=='};
 const letter=await santaLetterEmail(env,'https://pakkasukko.test',{text,attachments:[attachment]},{required:true});
 assert.ok(letter.text.includes(text));
 assert.match(letter.html,/href="https:\/\/example\.test\/pay\?a=1&amp;b=2"/);
 assert.match(letter.html,/src="cid:pakkasukko-letter"/);
 assert.deepEqual(letter.attachments[0],attachment);
 assert.equal(letter.attachments[1].content_id,'pakkasukko-letter');
});

import {initWasm,Resvg} from '@resvg/resvg-wasm';
import fontkit from '@pdf-lib/fontkit';

const escape=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const links=/https:\/\/[^\s<>"']+/g;
const width=430;
const greeting='С наступающим Рождеством и Новым годом!';
const signature='С морозным приветом,\nДедушка Мороз\nЗимняя канцелярия Pakkasukko';

function base64(bytes){
 let text='';
 for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(text);
}

let initialized;
export async function renderSantaLetter(message,fontBytes,logoBytes,loadWasm=()=>import('@resvg/resvg-wasm/index_bg.wasm').then(module=>module.default)){
 initialized??=Promise.resolve().then(loadWasm).then(initWasm).catch(error=>{initialized=undefined;throw error;});
 await initialized;
 const font=fontkit.create(fontBytes);
 const size=17;
 const nodes=[];
 let y=200;
 const measure=value=>font.layout(value).positions.reduce((sum,glyph)=>sum+glyph.xAdvance,0)*size/font.unitsPerEm;
 for(const paragraph of message.replace(links,'[ссылка под письмом]').split('\n')){
  let line='';
  for(const word of paragraph.trim().split(/\s+/)){
   const candidate=line?line+' '+word:word;
   if(line&&measure(candidate)>width-84){
    nodes.push(`<text x="42" y="${y}">${escape(line)}</text>`);
    y+=27;
    line=word;
   }else line=candidate;
   while(measure(line)>width-84){
    const characters=Array.from(line);
    let count=1;
    while(count<characters.length&&measure(characters.slice(0,count+1).join(''))<=width-84)count++;
    nodes.push(`<text x="42" y="${y}">${escape(characters.slice(0,count).join(''))}</text>`);
    y+=27;
    line=characters.slice(count).join('');
   }
  }
  if(line)nodes.push(`<text x="42" y="${y}">${escape(line)}</text>`);
  y+=line?31:11;
 }
 y+=12;
 const height=y+119;
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}">
 <rect width="100%" height="100%" fill="#fbf0d8"/>
 <rect x="11" y="11" width="408" height="${height-22}" fill="none" stroke="#ab8652"/>
 <rect x="19" y="19" width="392" height="${height-38}" fill="none" stroke="#c8a572"/>
 <image x="179" y="36" width="72" height="72" xlink:href="data:image/png;base64,${base64(logoBytes)}"/>
 <g fill="#000" font-family="${escape(font.familyName)}">
 <text x="215" y="132" text-anchor="middle" font-size="12">ЗИМНЯЯ КАНЦЕЛЯРИЯ PAKKASUKKO</text>
 <text x="215" y="163" text-anchor="middle" font-size="24">Письмо от Дедушки Мороза</text>
 <path d="M150 177h130" stroke="#a27e4e"/>
 <g font-size="${size}">${nodes.join('')}</g>
 <text x="42" y="${y+15}" font-size="15">С морозным приветом,</text>
 <text x="42" y="${y+42}" font-size="21">Дедушка Мороз</text>
 <text x="42" y="${y+64}" font-size="13">Зимняя канцелярия Pakkasukko</text>
 <circle cx="348" cy="${y+38}" r="34" fill="#822c3a" stroke="#a8555d" stroke-width="3"/>
 <circle cx="348" cy="${y+38}" r="28" fill="none" stroke="#d8957f"/>
 <text x="348" y="${y+45}" font-size="19" text-anchor="middle" fill="#ffe4b9">ДМ</text>
 </g></svg>`;
 const renderer=new Resvg(svg,{font:{fontBuffers:[fontBytes],defaultFontFamily:font.familyName},fitTo:{mode:'zoom',value:1.75}});
 try{
  const image=renderer.render();
  try{return image.asPng();}finally{image.free();}
 }finally{renderer.free();}
}

export async function santaLetterEmail(env,origin,{text,attachments=[],...fields},{required=false}={}){
 const letter=text.includes(greeting)?text:text+'\n\n'+greeting;
 const plainText=letter+'\n\n'+signature;
 if(!env.ASSETS&&!required)return {...fields,text,attachments};
 try{
  const asset=async path=>{
   const response=await env.ASSETS.fetch(new Request(new URL(path,origin)));
   if(!response.ok)throw Error('Материалы письма недоступны');
   return new Uint8Array(await response.arrayBuffer());
  };
  const [font,logo]=await Promise.all([asset('/assets/invoice/font.ttf'),asset('/assets/pakkasukko-medallion.png')]);
  const image=await renderSantaLetter(letter,font,logo);
  const externalLinks=[...new Set(text.match(links)||[])].map((url,index)=>`<li><a href="${escape(url)}">Открыть ссылку ${index+1}</a></li>`).join('');
  return {...fields,text:plainText,html:`<div style="text-align:center"><img src="cid:pakkasukko-letter" width="430" style="display:block;margin:auto;width:100%;max-width:430px;height:auto" alt="${escape(plainText)}">${externalLinks?'<ul>'+externalLinks+'</ul>':''}</div>`,
   attachments:[...attachments,{filename:'pakkasukko-letter.png',content_id:'pakkasukko-letter',content:base64(image)}]};
 }catch(error){
  if(required)throw Error('Не удалось подготовить оформление письма. Повторите попытку.');
  console.warn('Pakkasukko letter rendering failed:',error.message);
  return {...fields,text,attachments};
 }
}

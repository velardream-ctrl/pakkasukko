import {customerAcknowledgementStatement} from './customer-acknowledgement.js';
import {PDFDocument,rgb} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

const euros=n=>(n/100).toFixed(2).replace('.',',')+' €';
const date=value=>value.split('-').reverse().join('.');
export async function makeCashReceiptPDF(d,number,env,origin,acknowledgement=null){
 const pdf=await PDFDocument.create();pdf.registerFontkit(fontkit);
 const stamp=new Date(d.issued+'T12:00:00Z');pdf.setCreationDate(stamp);pdf.setModificationDate(stamp);
 pdf.setTitle('Käteiskuitti / Квитанция '+number);
 const asset=async(path)=>{
  const response=await env.ASSETS.fetch(new Request(new URL(path,origin)));
  if(!response.ok)throw Error('Материалы для квитанции недоступны');
  return response.arrayBuffer();
 };
 const font=await pdf.embedFont(await asset('/assets/invoice/font.ttf'),{subset:true});
 const logo=await pdf.embedPng(await asset('/assets/pakkasukko-medallion.png'));
 const page=pdf.addPage([595,842]), ink=rgb(.08,.15,.21), muted=rgb(.28,.35,.38), gold=rgb(.76,.6,.35);
 const crop=value=>String(value??'').replace(/[\u0000-\u001f]/g,' ');
 let y=778;
 const text=(value,size=11,options={})=>{
  const color=options.color||ink, max=options.max||497;
  let row='';
  const line=()=>{page.drawText(row,{x:49,y,size,font,color});y-=size+5;row='';};
  for(const word of crop(value).split(/\s+/)){
   if(row&&font.widthOfTextAtSize(row+' '+word,size)>max)line();
   for(const c of word){if(font.widthOfTextAtSize(row+c,size)>max)line();row+=c;}
   row+=' ';
  }
  line();
 };
 page.drawRectangle({x:0,y:826,width:595,height:16,color:ink});
 page.drawImage(logo,{x:486,y:741,...logo.scaleToFit(59,59)});
 text('KÄTEISKUITTI',25,{max:420});
 text('Квитанция о получении наличных',14,{max:420});
 text(number+'  /  '+date(d.issued),11,{color:muted});
 y-=18;page.drawLine({start:{x:49,y},end:{x:546,y},thickness:1,color:gold});
 y-=24;text('Myyjä / Исполнитель',13);
 text(d.seller.name);text('Y-tunnus '+d.seller.businessId+'  ·  '+d.seller.address);
 if(d.seller.contact)text(d.seller.contact,10,{color:muted});
 y-=14;text('Palvelu / Услуга',13);
 text(d.serviceFi);
 if(d.serviceRu)text(d.serviceRu,10,{color:muted});
 text('Palvelupaikka / Адрес: '+d.serviceAddress);
 text('Palvelupäivä / Дата визита: '+date(d.serviceDay));
 y-=14;text('Maksutapa / Способ оплаты: Käteinen / наличные',11);
 text('Maksupäivä / Дата оплаты: '+date(d.paidOn),11);
 text('Veroton / Без налога: '+euros(d.cash-d.tax)+'  ·  ALV '+d.seller.vatRate+' %: '+euros(d.tax),10);
 if(d.seller.vatNote)text(d.seller.vatNote,9,{color:muted});
 y-=13;page.drawRectangle({x:49,y:y-35,width:497,height:42,color:rgb(.98,.94,.85)});
 y-=21;text('Saatu käteisenä / Получено наличными: '+euros(d.cash),16);y-=12;
 if(d.replaces)text('Korvaa kuitin / Заменяет квитанцию '+d.replaces,10,{color:muted});
 if(acknowledgement?.confirmed_at){
  const confirmed=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Helsinki'}).format(new Date(acknowledgement.confirmed_at));
  text('Asiakkaan ilmoitus / Подтверждение клиента '+date(confirmed)+':',10);
  text('Olen tyytyväinen käyntiin eikä minulla ole huomautettavaa vahvistushetkellä.',10);
  text(customerAcknowledgementStatement,10);
  text('Ei rajoita kuluttajan oikeuksia. / Не ограничивает права потребителя.',9,{color:muted});
 }
 page.drawText('Pakkasukko  ·  Tosite maksusta / Подтверждение оплаты',{x:49,y:37,size:9,font,color:muted});
 return pdf.save();
}

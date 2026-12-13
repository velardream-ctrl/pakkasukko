// Width table for the Code 128 symbols 0–106, in module units.
const widths=(`
212222,222122,222221,121223,121322,131222,122213,122312,132212,221213
221312,231212,112232,122132,122231,113222,123122,123221,223211,221132
221231,213212,223112,312131,311222,321122,321221,312212,322112,322211
212123,212321,232121,111323,131123,131321,112313,132113,132311,211313
231113,231311,112133,112331,132131,113123,113321,133121,313121,211331
231131,213113,213311,213131,311123,311321,331121,312113,312311,332111
314111,221411,431111,111224,111422,121124,121421,141122,141221,112214
112412,122114,122411,142112,142211,241211,221114,413111,241112,134111
111242,121142,121241,114212,124112,124211,411212,421112,421211,212141
214121,412121,111143,111341,131141,114113,114311,411113,411311,113141
114131,311141,411131,211412,211214,211232,2331112
`).trim().split(/[,\s]+/);

// Finance Finland v4: a fixed 54 digits, Code Set C throughout.
// https://www.finanssiala.fi/wp-content/uploads/2021/03/Pankkiviivakoodi-opas.pdf
export function bankBarcodeBars(code){
 if(!/^4\d{53}$/.test(code))throw Error('Invalid v4 bank barcode');
 const pairs=code.match(/\d{2}/g).map(Number);
 const checksum=(105+pairs.reduce((sum,pair,i)=>sum+pair*(i+1),0))%103;
 let modules=0;const bars=[];
 for(const symbol of [105,...pairs,checksum,106]){
  for(const [i,width] of [...widths[symbol]].map(Number).entries()){
   if(i%2===0)bars.push([modules,width]);
   modules+=width;
  }
 }
 return {bars,modules};
}
export function bankBarcodeSvg(code){
 const {bars,modules}=bankBarcodeBars(code),quiet=64,height=38;
 return '<svg class="bank-barcode" role="img" aria-label="Pankkiviivakoodi / Банковский штрихкод" viewBox="0 0 '+(modules+quiet*2)+' '+height+'" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="white"/><g fill="black">'+
  bars.map(([x,width])=>'<rect x="'+(x+quiet)+'" width="'+width+'" height="'+height+'"/>').join('')+'</g></svg>';
}

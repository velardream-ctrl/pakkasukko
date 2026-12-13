const euro=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'EUR'});
const cents=value=>Number.isSafeInteger(value)&&value>=0?value:0;
const format=value=>euro.format(value/100);
const signedCents=value=>Number.isSafeInteger(value)?value:0;

export function renderFinanceForecast(doc,summary={}){
 const container=doc.getElementById('campaignForecast');
 if(!container)return;
 const make=(tag,label,cls)=>{
  const el=doc.createElement(tag);if(label!==undefined)el.textContent=label;if(cls)el.className=cls;return el;
 };
 const pieces=[
  ['received','Получено',signedCents(summary.received_cents),'Фактически полученные деньги'],
  ['fulfilled','Выполнено, не оплачено',cents(summary.completed_due_cents),'Остаток по выполненным заказам'],
  ['expected','Ожидается',cents(summary.confirmed_due_cents),'Остаток по подтверждённым, ещё не закрытым заказам']
 ];
 const total=pieces.reduce((sum,piece)=>sum+piece[2],0), received=pieces[0][2];
 const figure=make('figure',undefined,'campaign-chart');
 const main=make('figcaption',undefined,'campaign-chart__head');
 const heading=make('h3','Потенциал кампании');
 const text=make('p','Получено + осталось получить по подтверждённым заказам. Это выручка до вычета расходов.');
 const headline=make('strong',format(total),'campaign-chart__total');
 main.append(heading,text,headline);
 const track=make('div',undefined,'campaign-chart__track');
 track.setAttribute('role','img');
 track.setAttribute('aria-label',pieces.map(([,label,value])=>label+': '+format(value)).join('; '));
 for(const [key,,value] of pieces){
  if(value<=0)continue;
  const band=make('span',undefined,'campaign-chart__band campaign-chart__band--'+key);
  band.style.flexGrow=String(value);
  band.setAttribute('aria-hidden','true');
  track.append(band);
 }
 const legend=make('dl',undefined,'campaign-chart__legend');
 for(const [key,label,value,caption] of pieces){
  const cell=make('div',undefined,'campaign-chart__cell campaign-chart__cell--'+key);
  const title=make('dt',label);title.title=caption;
  cell.append(title,make('dd',format(value)));
  legend.append(cell);
 }
 figure.append(main,track,legend);
 if(received<0)figure.append(make('p','В этом периоде возвраты превысили поступления. Полоса показывает только положительные суммы.','campaign-chart__note'));
 const unknown=cents(summary.unknown_price_orders);
 if(unknown)figure.append(make('p','Заказы без точной суммы не включены в прогноз: '+unknown+'.','campaign-chart__note'));
 if(pieces.every(piece=>piece[2]===0)&&!unknown)figure.append(make('p','За выбранный период пока нет сумм для графика.','campaign-chart__note'));
 container.replaceChildren(figure);
}

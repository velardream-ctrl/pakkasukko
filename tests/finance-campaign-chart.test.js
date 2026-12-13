import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {renderFinanceForecast} from '../docs/finance-campaign-chart.js';

test('forecast shows net amounts, a separate unpaid completed segment and missing-price notice',()=>{
 const {window}=new JSDOM('<div id="campaignForecast"></div>');
 const doc=window.document;
 try{
  renderFinanceForecast(doc,{received_cents:12500,confirmed_due_cents:12984,completed_due_cents:2300,unknown_price_orders:2});
  const labels=[...doc.querySelectorAll('dt')].map(e=>e.textContent);
  assert.deepEqual(labels,['Получено','Выполнено, не оплачено','Ожидается']);
  const values=[...doc.querySelectorAll('dd')].map(e=>e.textContent.replace(/\s+/g,' '));
  assert.deepEqual(values,['125,00 €','23,00 €','129,84 €']);
  assert.match(doc.querySelector('.campaign-chart__total').textContent,/277,84/);
  assert.match(doc.querySelector('[role=img]').getAttribute('aria-label'),/125,00/);
  assert.match(doc.querySelector('.campaign-chart__note').textContent,/2/);
  renderFinanceForecast(doc,{confirmed_due_cents:-1});
  assert.equal(doc.querySelectorAll('.campaign-chart__band').length,0);
  assert.match(doc.querySelector('.campaign-chart__note').textContent,/пока нет сумм/);
 }finally{window.close();}
});

test('refund-only periods show the true negative net, without a negative bar',()=>{
 const {window}=new JSDOM('<div id="campaignForecast"></div>');
 const doc=window.document;
 try{
  renderFinanceForecast(doc,{received_cents:-500,confirmed_due_cents:1200});
  assert.match(doc.querySelector('dd').textContent,/-5,00/);
  assert.match(doc.querySelector('.campaign-chart__total').textContent,/7,00/);
  assert.equal(doc.querySelectorAll('.campaign-chart__band').length,1);
  assert.match(doc.querySelector('.campaign-chart__note').textContent,/возвраты превысили/);
 }finally{window.close();}
});

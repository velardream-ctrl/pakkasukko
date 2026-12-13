import test from 'node:test';
import assert from 'node:assert/strict';
import {bankBarcodeBars} from '../src/bank-barcode.js';
import {validFinnishIBAN,finnishReference,virtualBankCode,paymentData} from '../src/bank-payment.js';
test('Finance Finland v4 invoice example 3',()=>{
 const iban='FI02 5000 4640 0013 02',ref='69875672083435364';
 assert.equal(validFinnishIBAN(iban),true);
 assert.equal(validFinnishIBAN('FI03 5000 4640 0013 02'),false);
 assert.equal(finnishReference(ref.slice(0,-1)),ref);
 assert.equal(virtualBankCode(iban,69380,ref,'2011-07-24'),'402500046400013020006938000000069875672083435364110724');
});
test('QR and virtual code use same account, amount and reference',()=>{
 const d={bankPayment:true,seller:{name:'Example',iban:'FI0250004640001302',bic:'OKOYFIHH'},total:5000,due:'2026-12-24'};
 const p=paymentData(d,'A-1');assert.equal(p.barcode.length,54);
 assert.equal(p.barcode.slice(17,25),'00005000');
 assert.equal(p.payload.split('\n')[7],'EUR50.00');
 assert.equal(p.payload.split('\n')[1],'001');
 assert.throws(()=>paymentData({...d,seller:{...d.seller,bic:''}},'A-1'));
 assert.equal(p.payload.split('\n')[9],p.reference);
 assert.equal(paymentData({...d,preview:true},'A-1'),null);
 assert.notEqual(paymentData(d,'A-2').reference,p.reference);
});

test('final balances encode only the amount still payable and never retrofit old or test invoices',()=>{
 const d={finalBankPayment:true,seller:{name:'Example',iban:'FI0250004640001302',bic:''},total:10000,remaining:4500,due:'2026-12-27'};
 const p=paymentData(d,23);assert.equal(p.type,'final');
 assert.equal(p.barcode.slice(17,25),'00004500');
 assert.equal(p.barcode.slice(28,48),p.reference.padStart(20,'0'));
 assert.equal(p.barcode.slice(48),'261227');
 assert.notEqual(p.reference,paymentData({...d,advance:true,bankPayment:true,seller:{...d.seller,bic:'OKOYFIHH'}},'A-23').reference);
 const {modules,bars}=bankBarcodeBars(p.barcode);
 assert.equal(modules,332);
 assert.deepEqual(bars.slice(0,3),[[0,2],[3,1],[6,3]]); // start C 211232
 assert.deepEqual(bars.at(-1),[330,2]); // last bar of symbol 106
 assert.equal(paymentData({...d,finalBankPayment:undefined},23),null);
 assert.equal(paymentData({...d,preview:true},23),null);
 assert.equal(paymentData({...d,remaining:0},23),null);
 assert.equal(paymentData({...d,seller:{...d.seller,iban:'FI0350004640001302'}},23),null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {attachBookingValidation,phoneValid,emailValid,submissionId} from '../docs/booking-validation.js';
test('all required contact fields are visibly marked, focus moves to first missing field and corrections clear errors',()=>{
 const d=new JSDOM('<form><label>Email<input name="email" required type="email"></label><label>Phone<input name="phone" required type="tel"></label><label hidden><input name="city" required></label></form><p id="status"></p>').window.document;
 const form=d.querySelector('form'),status=d.querySelector('#status'),validate=attachBookingValidation(form);
 assert.equal(validate(status),false);assert.equal(d.querySelectorAll('[aria-invalid=true]').length,2);
 assert.equal(d.activeElement,form.elements.email);
 for(const [name,value] of [['email','test@example.test'],['phone','+358 40 123 4567']]){form.elements[name].value=value;form.elements[name].dispatchEvent(new d.defaultView.Event('input',{bubbles:true}));}
 assert.equal(validate(status),true);assert.equal(d.querySelectorAll('[aria-invalid=true]').length,0);
 assert.equal(phoneValid('abcdef'),false);assert.equal(emailValid('incorrect-email'),false);assert.match(submissionId(),/^[a-f0-9-]{36}$/);
 d.defaultView.close();
});

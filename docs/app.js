import {applyInterview} from './interview.js?v=2';
import {requestReceipt} from './request-receipt.js';
import {attachBookingValidation,submissionId} from './booking-validation.js?v=1';
import {mountLocalBookingNotice} from './local-booking-notice.js?v=1';
import {earlyDecember,decemberSlotAllowed,decemberNotice} from './december-availability.js?v=2-calendar-authority';
import {deliveryConfig,deliveryLink} from './video-service.js';
import {mountFares} from './fare-form.js?v=76-other-city-rail';
import {holidayInfo,bookingPaymentMode,defaultFare} from './fares.js?v=75';
import {fitTagline} from './tagline.js';
import {applyGiftWorkshop,pageText,initial,bindPage,renderPage,deviceFor} from './site.js?v=79-interview';
import {showBookingReceipt} from './booking-receipt.js?v=4';
import {mountSpatialPhoto} from './spatial-gallery.js?v=8';
const $=(s)=>document.querySelector(s);
fitTagline(document);
$('#year').textContent=new Date().getFullYear();
document.querySelectorAll('[data-service]').forEach(a=>a.addEventListener('click',()=>{if(a.getAttribute('href')!=='#booking')return;$('#service').value=a.dataset.service;$('#service').dispatchEvent(new Event('change'));}));
const pageIsPreview=location.hostname.endsWith('github.io')||location.hostname.endsWith('githack.com')||location.hostname==='localhost'&&location.port===''; 
async function activate(){
  if(pageIsPreview){
  const {applySnow}=await import("./snow.js");
  const drawSnow=()=>applySnow(document,undefined,deviceFor(innerWidth,innerHeight));
  drawSnow();addEventListener("resize",drawSnow);
  $('#bookingMode').textContent='Это статический макет. Актуальные свободные даты смотрите на сайте Pakkasukko в Cloudflare.';
  return;
}
  try {
    const configResp=await fetch('/api/public-config',{cache:'no-store'});
    if(!configResp.ok) return;
    const config=await configResp.json();
    applyGiftWorkshop(document,config.giftWorkshop);
    applyInterview(document,config.interviewEnabled,config.interviewText,config.interviewVideoUrl);
    for(const [id,key] of [['priceGift','giftPrice'],['priceHome','homePrice'],['priceEvent','eventPrice'],['bio','bio'],['travel','travel']]){
      if(config.content&&typeof config.content[key]==='string'&&config.content[key])document.getElementById(id).textContent=config.content[key];
    }
    const model=Object.assign(initial(),config.site);
    $('#service').addEventListener('change',()=>{const id=$('#service').value;if(deliveryConfig(model,id)?.mode==='delivery')location.assign(deliveryLink(id));});
    const currentDevice=()=>deviceFor(innerWidth,innerHeight);
    const boundFields=bindPage(document);
    // Add the fare explanation after binding legacy text keys, preserving saved edits.
    // It must exist before the inline editor scans the page for editable elements.
    const fare=mountFares($('#bookingForm'),config);
    boundFields.push({group:'booking',key:'booking:fare-explanation',node:fare.note,original:fare.note.textContent});
    boundFields.push({group:'booking',key:'booking:performer-prompt',node:fare.castTitle,original:fare.castTitle.textContent});
    let ownerPreview=false;
    const redraw=()=>renderPage(document,model,boundFields,currentDevice(),ownerPreview,config.fares,config.publicCities);
    redraw();
    const spatialPhoto=mountSpatialPhoto({model,currentDevice});
    const visitOption=[...$('#service').options].find(o=>deliveryConfig(model,o.value)?.mode==='visit');
    if(deliveryConfig(model,$('#service').value)?.mode==='delivery'&&visitOption)$('#service').value=visitOption.value;
    addEventListener('resize',()=>{redraw();document.dispatchEvent(new Event('pakkasukko:layout'));});
    // Ordinary visitors receive no editing UI. Authentication is validated by the Worker.
    try{
      const {startInlineEditor}=await import('./inline-editor.js?v=77-city-display');
      await startInlineEditor({model,fields:boundFields,currentDevice,fares:config.fares,spatialPhoto,onAdmin:()=>{ownerPreview=true;},publicCities:config.publicCities});
    }catch(err){console.warn('Inline editor unavailable',err?.message);}
    // Open availability is public and needs no login, cookies or Turnstile.
    // Sending personal information is a separate owner-controlled feature.
    const selectable=Boolean(config.bookingsEnabled&&config.turnstileSiteKey);
    const paymentNotice=document.createElement('p');paymentNotice.className='privacy-note';paymentNotice.setAttribute('aria-live','polite');$('#bookingMode').after(paymentNotice);
    const updatePaymentNotice=()=>{const mode=bookingPaymentMode(config.fares?.prepayments||defaultFare.prepayments);paymentNotice.textContent=mode==='none'?'Бронирование без предоплаты. Дождитесь подтверждения заявки.':mode==='stripe'?'Для бронирования предусмотрена онлайн-предоплата после согласования.':config.fares?.prepayments?.automaticBank?'Для бронирования с известной стоимостью счёт предоплаты откроется сразу.':'Для бронирования предусмотрена предоплата банковским переводом после согласования.';};updatePaymentNotice();
    const select=$('#dateSelect'),area=$('#slots'),form=$('#bookingForm'),submit=$('#bookingSubmit');
    const validateForm=attachBookingValidation(form);
    if(!visitOption){$('#bookingMode').textContent='Все услуги заказываются по дате получения. Выберите нужную карточку выше.';form.hidden=true;select.hidden=true;area.hidden=true;return;}
    // Keep the calculator available even while the booking calendar is closed.
    $('#bookingFields').disabled=false;
    for(const control of form.querySelectorAll('input,textarea,button')){
      if(control.name && !['city','service','slotId'].includes(control.name))control.disabled=!selectable;
    }
    let slots=[];
    try{
      const slotsResp=await fetch('/api/slots',{cache:'no-store'});
      if(!slotsResp.ok)throw Error('HTTP '+slotsResp.status);
      const data=await slotsResp.json();
      slots=(data.slots||[]).filter(x=>x.status==='open');
    }catch(e){
      $('#bookingMode').textContent='Не удалось загрузить расписание. Обновите страницу позже.';
      area.textContent='Свободные интервалы пока недоступны для просмотра.';
      return;
    }
    const localNotice=mountLocalBookingNotice(document,area,earlyDecember,decemberNotice);
    const availableDates=()=>[...new Set(slots.map(s=>s.start_at.slice(0,10)))].sort();
    const dateLabel=d=>new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z'));
    function updateDates(){
      const previous=select.value,dates=availableDates();
      select.replaceChildren(...dates.map(d=>new Option(dateLabel(d),d)));
      select.disabled=!dates.length;
      if(dates.includes(previous))select.value=previous;
    }
    updateDates();

    let submissionKey='',previousSelection='',submitting=false,refreshing=false,refreshAgain=false;
    const chosen=new Map(),addressInputs=new Map(),originalAddress=form.elements.address;
    const addressLabel=originalAddress.closest('label'),addressList=document.createElement('div');
    originalAddress.addEventListener('input',()=>fare.addressChanged());
    fare.bindAddress(()=>chosen.size===1?addressInputs.get([...chosen.keys()][0])||'':originalAddress.value,v=>{if(chosen.size===1){addressInputs.set([...chosen.keys()][0],v);const field=addressList.querySelector('input');if(field)field.value=v;}else originalAddress.value=v;});
    addressLabel.after(addressList);
    function syncVisits(){
      const list=[...chosen.values()].sort((a,b)=>a.start_at.localeCompare(b.start_at));
      if(!addressInputs.size&&list.length===1&&!addressInputs.has(list[0].id))addressInputs.set(list[0].id,originalAddress.value);
      addressList.replaceChildren();addressLabel.hidden=Boolean(list.length);originalAddress.required=!list.length;
      for(const slot of list){
        const label=document.createElement('label'),field=document.createElement('input');
        label.textContent='Адрес на '+slot.start_at.slice(11,16);field.required=true;field.maxLength=200;field.minLength=3;
        field.value=addressInputs.get(slot.id)||'';field.placeholder='Улица и дом';
        field.oninput=()=>{addressInputs.set(slot.id,field.value);fare.addressChanged();};label.append(field);addressList.append(label);
      }
      $('#slotId').value=list[0]?.id||'';fare.setSlots(list);
      submit.disabled=!list.length;submit.textContent=list.length?pageText(model,'send'):pageText(model,'chooseTime');
    }
    const slotMinutes=slot=>(Date.parse(slot.end_at+':00Z')-Date.parse(slot.start_at+':00Z'))/60000;
    function fill(preserve=false){
      if(!preserve){chosen.clear();addressInputs.clear();}
      addressList.replaceChildren();addressLabel.hidden=false;originalAddress.required=true;
      area.replaceChildren();$('#slotId').value='';submit.disabled=true;
      submit.textContent=selectable?pageText(model,'chooseTime'):'Приём заявок пока закрыт';
      localNotice.update(select.value);
      const matching=slots.filter(s=>s.start_at.startsWith(select.value)&&slotMinutes(s)>=fare.durationMinutes()&&decemberSlotAllowed(s,fare.selectedCity(),s.return_by??null));
      const allowed=new Set(matching.map(s=>s.id));for(const id of chosen.keys())if(!allowed.has(id)){chosen.delete(id);addressInputs.delete(id);}
      if(!matching.length&&earlyDecember(select.value))area.textContent='Для выбранного города и продолжительности свободного времени нет. Выберите другой город или дату.';
      else if(!matching.length)area.textContent=slots.length?'На выбранную продолжительность свободных интервалов нет. Выберите другой день или продолжительность.':'Свободных интервалов сейчас нет. Расписание обновляется автоматически.';
      for(const slot of matching){
        const element=document.createElement(selectable?'button':'span');
        element.className=selectable?'slot':'slot slot-readonly';
        element.textContent=slot.start_at.slice(11,16)+'–'+slot.end_at.slice(11,16);
        const special=holidayInfo(slot.start_at,config.fares);
        if(special?.percent>0)element.textContent+=' · ✦ +'+special.percent+'%';
        if(selectable){
          element.type='button';element.classList.toggle('selected',chosen.has(slot.id));element.setAttribute('aria-pressed',String(chosen.has(slot.id)));
          element.addEventListener('click',()=>{
            const adding=!chosen.has(slot.id);
            if(!adding)chosen.delete(slot.id);
            else{if(chosen.size>=25){alert('За одну заявку можно выбрать до 25 адресов.');return;}chosen.set(slot.id,slot);}
            element.classList.toggle('selected',chosen.has(slot.id));element.setAttribute('aria-pressed',String(chosen.has(slot.id)));syncVisits();
            if(adding)localNotice.onTimeSelected(slot.start_at.slice(0,10));
          });
        }else element.title='Интервал открыт для просмотра. Отправка заявки пока выключена.';
        area.append(element);
      }
      syncVisits();if(!selectable)submit.textContent='Приём заявок пока закрыт';
    }
    fare.onSelectionChange(()=>fill(true));
    select.addEventListener('change',()=>fill(false));fill();
    async function refreshSlots(){
      if(document.visibilityState==='hidden')return;
      if(refreshing||submitting){refreshAgain=true;return;}
      refreshAgain=false;
      refreshing=true;
      try{
        const r=await fetch('/api/slots',{cache:'no-store'});
        if(!r.ok)return;
        const data=await r.json();if(submitting||!Array.isArray(data.slots))return;
        const next=data.slots.filter(s=>s.status==='open');
        if(JSON.stringify(next)===JSON.stringify(slots))return;
        const oldDate=select.value,previousChosen=[...chosen.keys()];
        slots=next;updateDates();fill(oldDate===select.value);
        if(previousChosen.some(id=>!chosen.has(id))){
          $('#bookingMessage').textContent='Выбранное время больше недоступно. Пожалуйста, выберите другой интервал.';
        }
      }catch(e){console.warn('Calendar refresh unavailable',e.message);}
      finally{refreshing=false;if(refreshAgain&&!submitting)void refreshSlots();}
    }
    let liveSocket=null,retryTimer=null,retryDelay=1000;
    function connectLive(){
      if(typeof WebSocket!=='function'||document.visibilityState==='hidden'||liveSocket)return;
      try{
        const endpoint=new URL('/api/calendar/live',location.href);endpoint.protocol=location.protocol==='https:'?'wss:':'ws:';
        const socket=new WebSocket(endpoint);liveSocket=socket;
        socket.onopen=()=>{retryDelay=1000;void refreshSlots();};
        socket.onmessage=event=>{if(event.data==='calendar-changed')void refreshSlots();};
        socket.onerror=()=>{try{socket.close();}catch{}};
        socket.onclose=()=>{if(liveSocket===socket)liveSocket=null;clearTimeout(retryTimer);retryTimer=setTimeout(connectLive,retryDelay);retryDelay=Math.min(retryDelay*2,30000);};
      }catch{clearTimeout(retryTimer);retryTimer=setTimeout(connectLive,retryDelay);retryDelay=Math.min(retryDelay*2,30000);}
    }
    connectLive();
    setInterval(refreshSlots,5000);
    window.addEventListener('focus',refreshSlots);
    window.addEventListener('pageshow',refreshSlots);
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='hidden'){connectLive();void refreshSlots();}});
    $('#bookingMode').textContent=selectable?pageText(model,'pending'):
      'Свободные даты уже видны. Отправка заявок пока закрыта — можно ознакомиться с расписанием.';
    if(!selectable)return;
    const privacyNote=document.querySelector('#booking .booking-copy .privacy-note');
    if(privacyNote)privacyNote.hidden=true;
    const captchaBox=$('#captcha'),captchaStatus=document.createElement('p'),retryCaptcha=document.createElement('button');captchaStatus.setAttribute('role','status');retryCaptcha.type='button';retryCaptcha.textContent='Повторить проверку';retryCaptcha.hidden=true;captchaBox.after(captchaStatus,retryCaptcha);
    let captchaWidget, captchaScript;
    const captchaFailure=message=>{form.dataset.captcha='';captchaStatus.textContent=message;retryCaptcha.hidden=false;};
    function loadCaptcha(){
      retryCaptcha.hidden=true;captchaStatus.textContent='Загрузка проверки от спама…';
      if(window.turnstile?.render){
        try{
          if(captchaWidget!==undefined)window.turnstile.remove(captchaWidget);
          captchaWidget=window.turnstile.render(captchaBox,{sitekey:config.turnstileSiteKey,size:'flexible',callback:token=>{form.dataset.captcha=token;captchaStatus.textContent='';retryCaptcha.hidden=true;},'expired-callback':()=>captchaFailure('Проверка истекла. Повторите её.'),'error-callback':()=>captchaFailure('Проверка от спама не удалась. Повторите попытку.'),'timeout-callback':()=>captchaFailure('Время проверки истекло. Повторите попытку.')});
        }catch{captchaFailure('Не удалось запустить проверку от спама.');}
        return;
      }
      captchaScript?.remove();captchaScript=document.createElement('script');captchaScript.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';captchaScript.async=true;
      captchaScript.onload=()=>{if(window.turnstile?.render)loadCaptcha();else captchaFailure('Защита не загрузилась.');};
      captchaScript.onerror=()=>captchaFailure('Не удалось загрузить защиту. Проверьте соединение или блокировку содержимого и повторите.');
      document.head.append(captchaScript);
    }
    retryCaptcha.addEventListener('click',loadCaptcha);loadCaptcha();
    form.addEventListener('submit',async e=>{e.preventDefault();if(submitting)return;const out=$('#bookingMessage');out.textContent='';if(!validateForm(out))return;
      if(!form.dataset.captcha){out.textContent='Заявка ещё не отправлена. '+pageText(model,'captcha');out.scrollIntoView({block:'center'});return;}
      const pricing=fare.payload();if(!validateForm(out))return;
      const fd=new FormData(form);const payload={...Object.fromEntries(fd.entries()),...pricing};payload.visits=[...chosen.values()].sort((a,b)=>a.start_at.localeCompare(b.start_at)).map(s=>({slotId:s.id,address:addressInputs.get(s.id)||''}));delete payload.consent;
      const signature=JSON.stringify(payload);
      if(signature!==previousSelection){submissionKey=submissionId();previousSelection=signature;}
      payload.submissionKey=submissionKey;payload.turnstileToken=form.dataset.captcha;submitting=true;submit.disabled=true;submit.textContent=pageText(model,'sending');
      try{const r=await fetch('/api/bookings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const res=await r.json();if(!r.ok){if(res.fares){Object.assign(config,{fares:res.fares,services:res.services});fare.update();redraw();updatePaymentNotice();}throw Error(res.error||pageText(model,'error'));}previousSelection='';const advances=(res.receipts||[]).filter(v=>v.paymentUrl);const bookedIds=new Set(payload.visits.map(v=>v.slotId));slots=slots.filter(s=>!bookedIds.has(s.id));out.textContent=requestReceipt+(advances.length?' Время временно зарезервировано. Оплатите счета по ссылкам ниже.':'')+' '+res.summary;for(const visit of res.receipts||[]){const link=document.createElement('a');link.href=visit.paymentUrl||'./trip.html#'+visit.id;link.textContent=(visit.paymentUrl?'Оплатить предоплату за визит ':'Расчёт по визиту ')+visit.time.replace('T',' ');out.append(document.createElement('br'),link);}try{showBookingReceipt(res,form.elements.service.selectedOptions[0]?.textContent||'Поздравление Деда Мороза',payload.city);}catch(e){alert(requestReceipt);}form.reset();$('#slotId').value='';updateDates();$('#dateSelect').dispatchEvent(new Event('change'));if(captchaWidget!==undefined)window.turnstile?.reset(captchaWidget);form.dataset.captcha='';}catch(err){out.textContent='Не удалось подтвердить отправку заявки: '+err.message;out.scrollIntoView({block:'center'});if(captchaWidget!==undefined)window.turnstile?.reset(captchaWidget);form.dataset.captcha='';submit.disabled=!chosen.size;submit.textContent=pageText(model,'retry');}finally{submitting=false;void refreshSlots();}
    });
  }catch(error){console.warn('Pakkasukko API not ready',error.message);}
}
activate();

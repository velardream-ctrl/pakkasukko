export const siteUrl = 'https://pakkasukko.velardream.workers.dev';
const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function requestEmail(stage, program, confirmationUrl, theme = 'auto', requestRef = '') {
  const verify = stage === 'verify';
  const heading = verify ? 'Подтвердите, что вы отправили заявку' : 'Заявка подтверждена вами и в работе';
  const ref = /^[A-F0-9]{8}$/.test(requestRef) ? requestRef : '';
  const subject = ref ? heading+' · № '+ref : heading;
  const note = verify
    ? 'Если вы отправили эту заявку, нажмите кнопку и подтвердите действие на открывшейся странице. Ссылка действует 48 часов. Это не подтверждает время визита и не оплачивает заказ. Если заявку отправили не вы, просто пропустите письмо.'
    : 'Дед Мороз свяжется с вами, чтобы согласовать дату и время. Пока время визита не согласовано.';
  const action = 'Да, это моя заявка';
  const text = ['Pakkasukko',subject,'Программа: '+program,note,verify ? action+' — '+confirmationUrl : '',siteUrl].filter(Boolean).join('\n\n');
  const dark = theme === 'dark';
  const paper = dark ? '#332824' : '#FFF3D6';
  const ink = dark ? '#fff3d6' : '#30211e';
  const accent = dark ? '#ffbbbb' : '#83243c';
  const adaptiveStyle = theme === 'auto' ? '<style>@media(prefers-color-scheme:dark){.paper{background:#332824!important;color:#fff3d6!important}.brand,.site{color:#ffbbbb!important}}</style>' : '';
  const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="color-scheme" content="${theme === 'auto' ? 'light dark' : theme}"><meta name="viewport" content="width=device-width">${adaptiveStyle}</head><body style="margin:0;background:${dark ? '#241c19' : '#eee2c9'}"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:14px 6px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;border:1px solid #c79c63;border-radius:16px"><tr><td class="paper" bgcolor="${paper}" style="padding:24px;background:${paper};color:${ink};font:17px/1.55 Georgia,serif;border-radius:16px"><table role="presentation" cellspacing="0" cellpadding="0"><tr><td style="padding-right:10px"><img src="${siteUrl}/assets/pakkasukko-medallion.png" width="52" height="52" alt="" style="display:block;border:0"></td><td><strong class="brand" style="color:${accent};font-size:23px;letter-spacing:1px">PAKKASUKKO</strong><br><span style="font-size:13px">Почта Деда Мороза</span></td></tr></table><h1 style="border-top:1px solid #c79c63;padding-top:15px;margin:16px 0 12px;font-size:26px;line-height:1.2">${heading}</h1>${ref?'<p style="font-size:13px;margin:4px 0">Заявка № '+ref+'</p>':''}<p>Программа: ${escape(program)}</p><p>${note}</p>${verify ? '<p><a href="'+escape(confirmationUrl)+'" style="display:inline-block;padding:12px 18px;border-radius:8px;background:#83243c;color:white;font-weight:bold">'+action+'</a></p>' : ''}<p><a class="site" style="color:${accent}" href="${siteUrl}">Сайт Pakkasukko</a></p></td></tr></table></td></tr></table></body></html>`;
  return {subject,text,html};
}

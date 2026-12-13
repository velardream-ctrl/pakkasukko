export const siteUrl = 'https://pakkasukko.velardream.workers.dev';
const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function requestEmail(stage, program, confirmationUrl) {
  const verify = stage === 'verify';
  const subject = verify ? 'Подтвердите, что вы отправили заявку' : 'Заявка подтверждена вами и в работе';
  const note = verify
    ? 'Если вы отправили эту заявку, нажмите кнопку и подтвердите действие на открывшейся странице. Ссылка действует 48 часов. Это не подтверждает время визита и не оплачивает заказ. Если заявку отправили не вы, просто пропустите письмо.'
    : 'Дед Мороз свяжется с вами, чтобы согласовать дату и время. Пока время визита не согласовано.';
  const action = 'Да, это моя заявка';
  const text = ['Pakkasukko',subject,'Программа: '+program,note,verify ? action+' — '+confirmationUrl : '',siteUrl].filter(Boolean).join('\n\n');
  const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="color-scheme" content="light dark"><meta name="viewport" content="width=device-width"><style>@media(prefers-color-scheme:dark){.paper{background:#332824!important;color:#fff3d6!important}.brand,.site{color:#ffbbbb!important}}</style></head><body style="margin:0;background:#eee2c9"><table role="presentation" width="100%"><tr><td align="center"><table role="presentation" width="100%" style="max-width:560px"><tr><td class="paper" bgcolor="#FFF3D6" style="padding:32px;background:#fff3d6;color:#30211e;font:17px/1.55 Georgia,serif"><strong class="brand" style="color:#83243c;font-size:25px">❄ Pakkasukko</strong><h1 style="font-size:26px">${subject}</h1><p>Программа: ${escape(program)}</p><p>${note}</p>${verify ? '<p><a href="'+escape(confirmationUrl)+'" style="display:inline-block;padding:12px 18px;border-radius:6px;background:#83243c;color:white;font-weight:bold">'+action+'</a></p>' : ''}<p><a class="site" style="color:#83243c" href="${siteUrl}">Сайт Pakkasukko</a></p></td></tr></table></td></tr></table></body></html>`;
  return {subject,text,html};
}

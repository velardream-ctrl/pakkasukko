import {requestEmail,siteUrl} from './request-email.js';

// Resend retains an idempotency key for 24 hours. Leave a margin for in-flight requests.
const retryWindow = 23 * 60 * 60 * 1000;

export async function dispatchReceipt(env, id, stage, mac) {
  const now = Date.now();
  const claim = await env.DB.prepare(`UPDATE booking_receipt_mail
    SET first_attempt=COALESCE(first_attempt,?)
    WHERE booking_id=? AND stage=? AND state!='accepted'
    AND (stage='confirmed' OR (expires>? AND NOT EXISTS(
      SELECT 1 FROM booking_receipt_mail done WHERE done.booking_id=? AND done.stage='confirmed')))
    AND (first_attempt IS NULL OR first_attempt>?)`)
    .bind(now, id, stage, now, id, now - retryWindow).run();
  if (!claim.meta.changes) return;
  const booking = await env.DB.prepare('SELECT b.email,m.program,m.expires FROM bookings b JOIN booking_receipt_mail m ON m.booking_id=b.id WHERE b.id=? AND m.stage=?').bind(id,stage).first();
  if (!booking) return;
  let state = 'failed';
  try {
    const payload = id+'.'+booking.expires;
    const token = payload+'.'+await mac(env.SESSION_SECRET,'booking-confirm/'+payload);
    const message = requestEmail(stage, booking.program, siteUrl+'/confirm-request.html#'+token);
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: 'Bearer ' + env.RESEND_API_KEY,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'booking-receipt/' + stage + '/' + id,
      },
      body: JSON.stringify({from: env.FROM_EMAIL, to: [booking.email], ...message}),
    });
    if (response.ok) state = 'accepted';
  } catch {
    // A timeout may follow acceptance. Every retry uses the same provider key.
  }
  await env.DB.prepare("UPDATE booking_receipt_mail SET state=? WHERE booking_id=? AND stage=? AND state!='accepted'")
    .bind(state, id, stage).run();
}

export const receiptStatusSql = `CASE WHEN mail.state!='accepted' AND ((mail.stage='verify' AND mail.expires<=unixepoch()*1000) OR mail.first_attempt <=
  (unixepoch()*1000 - ${retryWindow})) THEN 'review' ELSE mail.state END`;

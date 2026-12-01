"""Mobile-sized and desktop booking flows; no live orders or external CAPTCHA calls."""
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import expect, sync_playwright

server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory="docs"))
Thread(target=server.serve_forever, daemon=True).start()
engine = sys.argv[1]
slot = {"id":"slot-browser-test", "start_at":"2099-12-24T10:00", "end_at":"2099-12-24T10:30","status":"open"}
early_slot = {"id":"slot-local-test","start_at":"2026-12-10T10:00","end_at":"2026-12-10T10:30","status":"open"}
config = {"bookingsEnabled":True,"turnstileSiteKey":"test", "site":{}, "fares":{"fuel":2.2,"consumption":10,"holidayPercent":50,"km":{"Kitee":0},"routes":{},"prepayments":{"enabled":False}}}
with sync_playwright() as p:
    browser = getattr(p, engine).launch()
    for width,height in [(375,667),(402,874),(440,956),(768,1024),(1440,900)]:
        options = {"viewport":{"width":width,"height":height},"has_touch":width<500}
        if engine != "firefox":
            options["is_mobile"] = width<500
        context = browser.new_context(**options)
        page = context.new_page()
        page.set_default_timeout(12000)
        sent=[]
        errors=[]
        captcha_attempts=[]
        page.on("pageerror", lambda e:errors.append(str(e)))
        page.route("https://**/*", lambda r:r.abort())
        def captcha(r):
            captcha_attempts.append(1)
            if len(captcha_attempts)==1:
                r.abort()
            else:
                r.fulfill(content_type="application/javascript",body="window.turnstile={render:(el,o)=>{o.callback('mock-token');return 'mock-widget'},reset:()=>{},remove:()=>{}}")
        page.route("https://challenges.cloudflare.com/turnstile/v0/api.js*",captcha)
        def api(r):
            path = r.request.url.split("/api/")[1]
            if path=="public-config":r.fulfill(json=config)
            elif path=="slots":r.fulfill(json={"slots":[early_slot,slot] if not sent else []})
            elif path=="bookings" and r.request.method=="POST":
                sent.append(r.request.post_data_json)
                r.fulfill(status=201,json={"id":"test-order","status":"pending","summary":"50 €","receipts":[{"id":"test-order","time":slot["start_at"],"address":"Road 1","summary":"50 €"}]})
            else:r.fulfill(status=401 if path.startswith("admin/") else 404,json={})
        page.route("**/api/**",api)
        # Re-register CAPTCHA after the generic API pattern.
        page.route("https://challenges.cloudflare.com/turnstile/v0/api.js*",captcha)
        page.goto(f"http://127.0.0.1:{server.server_port}/",wait_until="domcontentloaded")
        page.locator("#dateSelect").select_option("2026-12-10")
        expect(page.locator(".local-booking-notice")).to_be_visible()
        page.get_by_role("button",name="10:00–10:30").click()
        warning=page.locator("dialog.local-booking-dialog")
        expect(warning).to_be_visible()
        expect(warning).to_contain_text("Савонлинна")
        warning.get_by_role("button",name="Понятно, продолжить").click()
        expect(warning).to_have_count(0)
        expect(page.get_by_role("button",name="10:00–10:30")).to_have_attribute("aria-pressed","true")
        page.locator("#dateSelect").select_option("2099-12-24")
        expect(page.locator(".local-booking-notice")).to_be_hidden()
        page.get_by_role("button",name="10:00–10:30").click()
        expect(warning).to_have_count(0)
        form=page.locator("#bookingForm")
        send=page.locator("#bookingSubmit")
        email=form.locator('input[name="email"]')
        phone=form.locator('input[name="phone"]')
        expect(email).to_have_attribute("required","")
        expect(phone).to_have_attribute("required","")
        send.click()
        expect(email).to_have_attribute("aria-invalid","true")
        expect(phone).to_have_attribute("aria-invalid","true")
        expect(page.locator("#bookingMessage")).to_contain_text("не отправлена")
        assert not sent
        form.locator('input[name="name"]').fill("Test Client")
        page.get_by_label("Адрес на 10:00").fill("Road 1")
        phone.fill("+358401234567")
        email.fill("incorrect-email")
        form.locator('input[name="consent"]').check()
        send.click()
        expect(email).to_have_attribute("aria-invalid","true")
        assert not sent
        email.fill("client@example.test")
        expect(email).not_to_have_attribute("aria-invalid","true")
        retry=page.get_by_role("button",name="Повторить проверку")
        expect(retry).to_be_visible()
        retry.click()
        expect(retry).to_be_hidden()
        for field in [email,phone,page.get_by_label("Адрес на 10:00")]:
            bounds=field.bounding_box()
            assert bounds and bounds["x"]>=-1 and bounds["x"]+bounds["width"]<=width+2,(engine,width,bounds)
        send.click()
        expect(page.locator("dialog.booking-receipt")).to_be_visible()
        assert len(sent)==1 and sent[0]["email"]=="client@example.test" and sent[0]["phone"]=="+358401234567"
        assert not errors,errors
        print(f"{engine} {width}x{height}: invalid contact, CAPTCHA retry and booking receipt passed",flush=True)
        context.close()
    browser.close()

import os
from playwright.sync_api import sync_playwright
with sync_playwright() as w:
 b=w.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--enable-unsafe-swiftshader'])
 p=b.new_page(viewport={'width':390,'height':844})
 p.set_default_timeout(12000)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.on('response',lambda r: print(r.status,r.url.split('?')[0]) if '/api/' in r.url else None)
 base='http://127.0.0.1:3219'
 try:
  for path in ['council/memo?latest=1','workers/jobs','council/orchestrator?meetingId=abc']:
   assert p.request.get(base+'/api/'+path).status==401
  p.goto(base+'/bienvenida')
  p.wait_for_timeout(800)
  p.locator('input[type=password]').fill('local-test-only')
  p.locator('input[type=password]').press('Enter')
  p.wait_for_url('**/bienvenida')
  p.wait_for_timeout(1100)
  p.locator('input[type=text]').fill('Kupuri Media')
  p.locator('input[type=text]').press('Enter')
  p.get_by_text('Validar el informe de prueba',exact=True).first.wait_for()
  print('welcome OK')
  p.goto(base+'/spheres')
  p.get_by_text('Validar el informe de prueba',exact=True).first.wait_for()
  p.locator('input[type=text]').fill('Revisar presupuesto')
  p.locator('input[type=text]').press('Enter')
  p.get_by_text('Requiere aprobación',exact=False).first.wait_for()
  p.reload()
  p.get_by_text('Revisar presupuesto',exact=True).first.wait_for()
  assert p.evaluate('document.documentElement.scrollWidth')<=390
  p.get_by_text('Rechazar',exact=True).click()
  p.get_by_text('Rechazada',exact=True).wait_for()
  p.reload()
  p.get_by_text('Rechazada',exact=True).wait_for()
  memo=p.request.get(base+'/api/council/memo?latest=1').json()
  assert memo['review']=='rejected'
  assert p.request.post(base+'/api/council/memo',data={'meetingId':memo['meetingId'],'decision':'approved'}).status==409
  assert p.request.post(base+'/api/council/memo',data={'meetingId':memo['meetingId']}).status==400
  assert p.locator('svg').count()>0
  assert not errors, errors
  print('reload OK',p.locator('body').inner_text()[:270])
 finally:
  print(p.url,p.locator('body').inner_text()[:220])
  if os.getenv('SCREENSHOT'): p.screenshot(path=os.environ['SCREENSHOT'])
  b.close()

"""验证自建组件的浏览器/Node 字节一致和断外网交互，需 Python Playwright 与 Chromium。"""
import json
import os
import shutil
import subprocess
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

cli = Path(__file__).resolve().parents[1]
source = (cli / 'artifact/fixtures/chart.tsx').read_text()
request = {'source': source, 'format': 'tsx'}
node = shutil.which('node')
out = cli / 'dist/artifact'
result = json.loads(subprocess.check_output([node, out / 'convert.mjs'],
                    input=json.dumps(request).encode(), env={}))
assert result['entry'] == 'index.html', result.get('code')

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
    root = Path(tmp)
    shutil.copytree(out / 'browser', root / 'compiler')
    (root / 'test.html').write_text('<!doctype html><title>Compiler test</title>')
    for name, data in result['files'].items():
        (root / name).write_text(data)
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=tmp))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    browser = p.chromium.launch(channel='chrome', env={'PATH':os.defpath})
    context = browser.new_context(service_workers='block')
    origin = 'http://127.0.0.1:' + str(server.server_port)
    external, errors = [], []
    def restrict(route):
        if not route.request.url.startswith(origin + '/'):
            external.append(urlparse(route.request.url).hostname)
            route.abort()
        else:
            route.continue_()
    context.route('**/*', restrict)
    page = context.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(origin + '/test.html')
    compiled = page.evaluate("""async input => {
      const {bundleArtifact} = await import('./compiler/browser.mjs');
      return bundleArtifact(input);
    }""", request)
    assert compiled == result, compiled.get('code', 'browser/Node outputs differ')
    page.goto(origin + '/index.html')
    page.get_by_role('button', name='Count 1').click()
    page.get_by_role('button', name='Count 2').wait_for()
    assert page.locator('button svg').count() == 1
    assert page.locator('.recharts-bar-rectangle path').count() == 1
    assert page.locator('main').evaluate("e => getComputedStyle(e).paddingTop") == '16px'
    assert not errors and not external, (errors, external)
    print('PASS', browser.version, 'Node/browser identical bytes', result['bytes'],
          'click, icon, chart, padding; external requests 0; page errors 0')
    browser.close()
    server.shutdown()

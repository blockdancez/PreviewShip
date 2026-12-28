"""通过已安装的两个 npm 入口和回环 HTTP 夹具验证实际 ZIP、stdio 与权限/状态契约。"""
import argparse
import io
import json
import os
import select
from email.parser import BytesParser
from email.policy import default
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
import tempfile
import threading
from zipfile import ZipFile

parser = argparse.ArgumentParser()
parser.add_argument('bin_dir', type=Path, help='node_modules/.bin containing both installed packages')
bins = parser.parse_args().bin_dir.resolve()
repo = Path(__file__).resolve().parents[2]
# 动态读取 mcp/package.json 中的版本号，避免每次发版手工同步脚本断言。
expected_mcp_version = json.loads((Path(__file__).resolve().parents[1] / 'package.json').read_text())['version']
assert isinstance(expected_mcp_version, str) and expected_mcp_version
chart = (repo / 'cli/artifact/fixtures/chart.tsx').read_text()
records = []
mode = 'READY'
seq = 0

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, obj, status=200):
        data = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        global seq
        body = self.rfile.read(int(self.headers['Content-Length']))
        if self.path == '/public/guest/deployments/lookup':
            assert json.loads(body) == {'token':'fixture-claim'}
            self.detail()
            return
        assert self.path in ['/v1/deployments','/public/guest/deployments']
        if self.headers.get('X-API-Key') == 'revoked-fixture':
            self.reply({'error':{'code':'INVALID_API_KEY','message':'Invalid test key'}},401)
            return
        msg = BytesParser(policy=default).parsebytes(
            ('Content-Type: ' + self.headers['Content-Type'] + '\r\n\r\n').encode() + body)
        fields, files = {}, {}
        for part in msg.iter_parts():
            name = part.get_param('name',header='content-disposition')
            if name == 'zip':
                with ZipFile(io.BytesIO(part.get_payload(decode=True))) as archive:
                    files = {n:archive.read(n) for n in archive.namelist() if not n.endswith('/')}
            else:
                fields[name] = part.get_payload(decode=True).decode()
        records.append((self.path,fields,files))
        seq += 1
        result = {'projectId':7,'deploymentId':seq,'projectName':fields['projectName'],'slug':'sample',
            'previewUrl':'https://sample.invalid','status':'QUEUED','claimToken':'fixture-claim',
            'expiresAt':'2099-01-01T00:00:00Z','visibility':'PUBLIC'}
        self.reply(result,201)

    def detail(self):
        self.reply({'projectId':7,'deploymentId':seq,'projectName':'sample','status':mode,
            'urlStatus':'READY' if mode == 'READY' else 'BLOCKED','previewUrl':'https://sample.invalid',
            'createdAt':'2026-01-01','updatedAt':'2026-01-01'})

    def do_GET(self):
        assert self.path == '/v1/deployments/' + str(seq)
        self.detail()

    def do_PATCH(self):
        assert self.path == '/v1/projects/7/slug' and self.headers['X-API-Key'] == 'synthetic-key'
        slug = json.loads(self.rfile.read(int(self.headers['Content-Length'])))['slug']
        failures = {'taken': (409,'SLUG_TAKEN'), 'scope': (403,'FORBIDDEN'), 'missing': (404,'NOT_FOUND')}
        if slug in failures:
            status,code = failures[slug]
            self.reply({'error':{'code':code,'message':'Rename unavailable'}},status)
        else:
            self.reply({'projectId':7,'slug':slug,'previewUrl':'https://sample.invalid'})

with tempfile.TemporaryDirectory() as directory:
    root = Path(directory)
    server = ThreadingHTTPServer(('127.0.0.1',0),Handler)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    env = {'HOME':str(root),'PATH':os.environ['PATH'],'PREVIEWSHIP_SERVER_URL':f'http://127.0.0.1:{server.server_port}'}
    project = root/'workspace'
    project.mkdir()
    (project/'package.json').write_text('{}')
    def cli(*args, ok=True):
        p = subprocess.run([bins/'previewship','deploy',*args,'--json'],cwd=project,env=env,capture_output=True,timeout=30)
        assert (p.returncode == 0) == ok, (p.returncode, p.stderr.decode()[:200])
        return json.loads(p.stdout),p.stderr.decode()

    (project/'index.html').write_text('<p>source root</p>')
    assert cli(ok=False)[0]['error']['code'] == 'MISSING_ENTRY_FILE'
    (project/'package.json').unlink()
    assert cli()[0]['success'] and records[-1][2]['index.html'] == b'<p>source root</p>'
    (project/'package.json').write_text('{}')
    for index,build in enumerate(('.output/public','out','build','dist')):
        dest = project/build
        dest.mkdir(parents=True)
        (dest/'index.html').write_text(build)
        assert cli()[0]['success'] and records[-1][2]['index.html'] == build.encode()
        if index: assert records[-1][1]['claimToken'] == 'fixture-claim'
    _,message = cli()
    assert 'Selected dist' in message and records[-1][1]['clientType'] == 'cli'
    assert records[-1][1]['projectName'] == 'workspace'
    (project/'dist'/'private.pem').write_text('synthetic placeholder')
    assert cli('dist')[0]['success'] and 'private.pem' not in records[-1][2]
    (project/'dist'/'link').symlink_to(project/'package.json')
    count = len(records)
    cli('dist',ok=False)
    assert len(records) == count
    (project/'dist'/'link').unlink()
    (project/'chart.tsx').write_text(chart)
    assert cli('chart.tsx')[0]['success'] and '.vercel/output/static/app.js' in records[-1][2]
    assert cli('dist','--require-auth',ok=False)[0]['error']['code'] == 'NO_API_KEY'
    assert not cli('--build',ok=False)[0]['success']
    count = len(records)
    env['PREVIEWSHIP_API_KEY'] = 'revoked-fixture'
    assert cli('dist',ok=False)[0]['error']['code'] == 'INVALID_API_KEY'
    assert len(records) == count
    del env['PREVIEWSHIP_API_KEY']

    def stdio(authorized=False):
        local = env.copy()
        if authorized: local['PREVIEWSHIP_API_KEY'] = 'synthetic-key'
        proc = subprocess.Popen([bins/'previewship-mcp'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,cwd=project,env=local,text=True)
        def rpc(method, params, notify=False):
            request = {'jsonrpc':'2.0','method':method,'params':params}
            if not notify: request['id'] = 1
            proc.stdin.write(json.dumps(request) + '\n')
            proc.stdin.flush()
            if not notify:
                assert select.select([proc.stdout], [], [], 30)[0], 'stdio response timed out'
                while line := proc.stdout.readline():
                    reply = json.loads(line)
                    if 'id' in reply:
                        assert reply['id'] == 1
                        return reply.get('result',reply)
                raise AssertionError('stdio server closed before replying')
        def call(name, args):
            return rpc('tools/call', {'name':name,'arguments':args})
        try:
            negotiated = rpc('initialize',{'protocolVersion':'2025-11-25','capabilities':{},'clientInfo':{'name':'offline-fixture','version':'1'}})
            assert negotiated['serverInfo']['version'] == expected_mcp_version
            rpc('notifications/initialized',{},True)
            tools_list = rpc('tools/list',{})['tools']
            assert {'deploy_preview','update_project_slug'} <= {x['name'] for x in tools_list}
            deploy_tool = next(x for x in tools_list if x['name'] == 'deploy_preview')
            assert deploy_tool.get('_meta', {}).get('ui', {}).get('resourceUri') == 'ui://previewship/deploy-card'
            resources_list = rpc('resources/list',{})['resources']
            card_meta = next((r for r in resources_list if r['uri'] == 'ui://previewship/deploy-card'), None)
            assert card_meta is not None and card_meta.get('mimeType') == 'text/html;profile=mcp-app'
            card_read = rpc('resources/read',{'uri':'ui://previewship/deploy-card'})
            card_content = card_read['contents'][0]
            assert card_content['uri'] == 'ui://previewship/deploy-card'
            assert card_content['mimeType'] == 'text/html;profile=mcp-app'
            card_bytes = card_content['text'].encode('utf-8')
            assert len(card_bytes) < 32768, f'deploy-card too large: {len(card_bytes)}'
            assert 'ui/initialize' in card_content['text']
            assert 'ui/notifications/initialized' in card_content['text']
            assert 'ui/notifications/host-context-changed' in card_content['text']
            assert 'ui/notifications/tool-result' in card_content['text']
            assert 'ui/open-link' in card_content['text']
            assert 'openLinks' in card_content['text']
            assert 'Copy failed' in card_content['text']
            assert '<script src=' not in card_content['text'] and '<link ' not in card_content['text']
            # 在独立 Node VM 中验证已安装产物卡片的 ui/open-link 握手能力双分支与复制成功/失败真实反馈
            card_runtime_check = r"""
const assert = require('node:assert/strict');
const vm = require('node:vm');
const html = process.env.CARD_HTML;
const match = /<script>([\s\S]*?)<\/script>/.exec(html);
assert.ok(match, 'missing inline script');
function runCase({ hostCapabilities, clipboard, execCommand }) {
  const posted = [];
  const msgListeners = [];
  const bodyChildren = [];
  const makeEl = (tag, attrs = {}) => {
    const map = new Map(Object.entries(attrs));
    const ls = new Map();
    return {
      tagName: tag.toUpperCase(), value: '', textContent: '', className: attrs.class || '', style: {}, parentNode: null,
      getAttribute: (k) => (map.has(k) ? map.get(k) : null),
      setAttribute: (k, v) => map.set(k, String(v)),
      removeAttribute: (k) => map.delete(k),
      addEventListener: (t, fn) => { const a = ls.get(t) || []; a.push(fn); ls.set(t, a); },
      focus() {}, select() {}, setSelectionRange() {},
      click() {
        let defaultPrevented = false;
        const ev = { preventDefault() { defaultPrevented = true; } };
        for (const fn of ls.get('click') || []) fn(ev);
        return { defaultPrevented };
      },
    };
  };
  let copyBtn = null, noticeEl = null, links = [], raw = '';
  const root = {
    attrs: new Map(),
    get innerHTML() { return raw; },
    set innerHTML(v) {
      raw = String(v); links = [];
      const re = /<a\s+([^>]*data-external-link="1"[^>]*)>([\s\S]*?)<\/a>/g;
      let m;
      while ((m = re.exec(raw)) !== null) {
        const attrs = {}, are = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
        let am;
        while ((am = are.exec(m[1])) !== null) attrs[am[1]] = am[2].replace(/&amp;/g, '&');
        links.push(makeEl('a', attrs));
      }
      copyBtn = raw.includes('id="copy-url-btn"') ? Object.assign(makeEl('button', { id: 'copy-url-btn' }), { textContent: 'Copy' }) : null;
      noticeEl = raw.includes('id="card-notice"') ? makeEl('div', { id: 'card-notice', class: 'notice' }) : null;
    },
    setAttribute(k, v) { this.attrs.set(k, v); },
    querySelectorAll: (s) => (s === 'a[data-external-link]' ? links : []),
  };
  const parent = { postMessage: (p) => posted.push(JSON.parse(JSON.stringify(p))) };
  const body = {
    appendChild(n) { n.parentNode = body; bodyChildren.push(n); return n; },
    removeChild(n) { const i = bodyChildren.indexOf(n); if (i >= 0) bodyChildren.splice(i, 1); n.parentNode = null; return n; },
  };
  vm.runInNewContext(match[1], {
    window: { parent, addEventListener: (t, fn) => { if (t === 'message') msgListeners.push(fn); } },
    document: {
      documentElement: { setAttribute() {} }, body, createElement: (t) => makeEl(t), execCommand,
      getElementById: (id) => (id === 'root' ? root : id === 'copy-url-btn' ? copyBtn : id === 'card-notice' ? noticeEl : null),
    },
    navigator: clipboard ? { clipboard } : {},
    URL, TextEncoder, Uint8Array, Math, Promise, setTimeout: () => 1, clearTimeout: () => {},
  });
  const init = posted[0];
  for (const fn of msgListeners) {
    fn({ source: parent, data: { jsonrpc: '2.0', id: init.id, result: { protocolVersion: '2026-01-26', hostCapabilities, hostContext: { theme: 'light' } } } });
    fn({ source: parent, data: { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: { success: true, isGuest: true, previewUrl: 'https://installed.previewship.net', claimUrl: 'https://previewship.com/try#claim=tok_inst' } } } });
  }
  return { posted, links, copyBtn, noticeEl, bodyChildren };
}
(async () => {
  const modern = runCase({ hostCapabilities: { openLinks: {} }, clipboard: { writeText: async () => undefined } });
  assert.equal(modern.links.length, 2);
  assert.equal(modern.links[0].click().defaultPrevented, true);
  assert.equal(modern.links[1].click().defaultPrevented, true);
  const openReqs = modern.posted.filter((m) => m.method === 'ui/open-link');
  assert.equal(openReqs.length, 2);
  assert.equal(openReqs[0].params.url, 'https://installed.previewship.net');
  assert.equal(openReqs[1].params.url, 'https://previewship.com/try#claim=tok_inst');
  modern.copyBtn.click();
  await new Promise((r) => setImmediate(r));
  assert.equal(modern.copyBtn.textContent, 'Copied ✓');

  const legacy = runCase({ hostCapabilities: {}, clipboard: { writeText: async () => { throw new Error('denied'); } }, execCommand: () => false });
  assert.equal(legacy.links[0].getAttribute('target'), '_blank');
  assert.equal(legacy.links[0].click().defaultPrevented, false);
  assert.equal(legacy.links[1].click().defaultPrevented, false);
  assert.equal(legacy.posted.filter((m) => m.method === 'ui/open-link').length, 0);
  legacy.copyBtn.click();
  await new Promise((r) => setImmediate(r));
  assert.equal(legacy.copyBtn.textContent, 'Copy failed');
  assert.doesNotMatch(legacy.copyBtn.textContent, /Copied/i);
  assert.equal(legacy.bodyChildren.length, 0);
})().catch((err) => { console.error(err); process.exit(1); });
"""
            subprocess.run(['node', '-e', card_runtime_check], env={**os.environ, 'CARD_HTML': card_content['text']}, check=True, timeout=15)
            if authorized:
                assert call('update_project_slug',{'projectId':7,'slug':'sample'})['structuredContent']['slug'] == 'sample'
                for slug,status in [('taken',409),('scope',403),('missing',404)]:
                    rejected = call('update_project_slug',{'projectId':7,'slug':slug})
                    assert rejected['isError'] and rejected['structuredContent']['error']['status'] == status
                assert call('deploy_preview',{'htmlContent':'<p>sample</p>'})['structuredContent']['status'] == 'READY'
                assert records[-1][0] == '/v1/deployments' and records[-1][1]['source'] == 'MCP'
                return
            denied = call('update_project_slug',{'projectId':7,'slug':'sample'})
            assert denied['isError'] and denied['structuredContent']['error']['status'] == 401
            for key,source,entry in [('htmlContent','<b>sample</b>','index.html'),('markdownContent','# Sample','index.md'),('tsxContent',chart,'app.js')]:
                result = call('deploy_preview',{key:source})
                structured = result['structuredContent']
                assert structured['status'] == 'READY' and '#claim=' in structured['claimUrl']
                assert records[-1][1]['clientType'] == 'mcp'
                assert '.vercel/output/static/' + entry in records[-1][2]
                assert 'READY' in call('check_deployment',{'deploymentId':structured['deploymentId']})['content'][0]['text']
            count = len(records)
            assert call('deploy_preview',{'htmlContent':'x','path':'dist'})['isError']
            assert call('deploy_preview',{'tsxContent':'export const Title = () => <p>Sample</p>'})['structuredContent']['error']['code'] == 'MISSING_DEFAULT_EXPORT'
            assert len(records) == count
        finally:
            proc.stdin.close()
            proc.wait(timeout=10)
    stdio()
    stdio(True)
    mode = 'BLOCKED'
    blocked = cli('dist',ok=False)[0]
    assert blocked['status'] == 'BLOCKED' and 'previewUrl' not in blocked
    server.shutdown()
    print('PASS installed CLI and stdio MCP: all four output directories, explicit paths, permissions, ZIPs, JSX/TSX, inline inputs, guest lookup, owner rename, conflict and blocked status')

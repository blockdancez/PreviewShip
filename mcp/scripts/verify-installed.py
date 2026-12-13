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
            assert negotiated['serverInfo']['version'] == '1.1.0'
            rpc('notifications/initialized',{},True)
            assert {'deploy_preview','update_project_slug'} <= {x['name'] for x in rpc('tools/list',{})['tools']}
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

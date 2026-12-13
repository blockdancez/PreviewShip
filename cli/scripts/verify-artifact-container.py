"""在本机 Docker 验证单次转换、只读文件系统、无卷无网、资源限制和超时回收。"""
import json
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic

cli = Path(__file__).resolve().parents[1]
with TemporaryDirectory() as config:
    docker = ['docker', '--config', config, '-H', 'unix:///var/run/docker.sock']
    image = subprocess.check_output(docker + ['build', '--network', 'none', '--pull=false', '-q',
        '-f', str(cli / 'artifact/Containerfile'), str(cli / 'dist/artifact')], text=True).strip().splitlines()[-1]
    def run(request, held=False):
        cid = subprocess.check_output(docker + ['create', '-i', '--network', 'none', '--read-only',
            '--cap-drop=ALL', '--security-opt=no-new-privileges', '--pids-limit=32', '--cpus=1',
            '--memory=384m', '--memory-swap=384m', image], text=True).strip()
        try:
            info = json.loads(subprocess.check_output(docker + ['inspect',cid]))[0]
            host = info['HostConfig']
            assert info['Mounts'] == [] and host['ReadonlyRootfs'] and host['NetworkMode'] == 'none'
            assert host['Memory'] == 384*1024*1024 and host['NanoCpus'] == 10**9 and host['PidsLimit'] == 32
            assert info['Config']['User'] == 'node' and info['Config']['Entrypoint'][:2] == ['/usr/bin/env','-i']
            proc = subprocess.Popen(docker + ['start','-ai',cid], stdin=subprocess.PIPE,stdout=subprocess.PIPE)
            if held:
                # 正常协议客户端未发送 EOF，外部监督方必须能独立超时回收。
                started = monotonic()
                try:
                    proc.wait(timeout=2)
                    raise AssertionError('Expected converter to wait for input')
                except subprocess.TimeoutExpired:
                    subprocess.run(docker + ['kill',cid], check=True,stdout=subprocess.DEVNULL)
                proc.wait(timeout=5)
                assert proc.returncode != 0
                assert monotonic() - started < 10
                return
            stdout, _ = proc.communicate(json.dumps(request).encode(),timeout=30)
            assert proc.returncode == 0
            return json.loads(stdout)
        finally:
            subprocess.run(docker + ['rm','-f',cid],check=True,stdout=subprocess.DEVNULL)
    good = run({'format':'tsx','source':(cli/'artifact/fixtures/chart.tsx').read_text()})
    assert good['entry'] == 'index.html'
    bad = run({'format':'tsx','source':'export const Title = () => <b>Title</b>'})
    assert bad == {'code':'MISSING_DEFAULT_EXPORT'}
    run(None, held=True)
    print('PASS',image, 'success bytes', good['bytes'], 'structured diagnostic, isolated limits and timeout cleanup')

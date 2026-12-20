"""从服务器本机验证受管工作进程。密钥仅在内存中使用。"""
import json
import sys
import time
import urllib.request
from pathlib import Path

mode, version, config_file = sys.argv[1:]
# systemd 的 simple 单元返回时可能还未进入 Node，使用同一份服务配置等待接口就绪。
env = Path('/etc/seal-cloud/converter.env').read_text().splitlines()
token = next(line.split('=', 1)[1].strip().strip('"').strip("'")
             for line in env if line.startswith('SEAL_CONVERTER_CONTROL_TOKEN='))
client = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def request(route, data=None):
    req = urllib.request.Request('http://127.0.0.1:8298/internal/' + route,
                                 data=None if data is None else json.dumps(data).encode(),
                                 headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
    with client.open(req, timeout=95 if route == 'test' else 5) as response:
        return json.load(response)


for attempt in range(20):
    try:
        state = request('status')
        break
    except urllib.error.URLError:
        if attempt == 19:
            raise
        time.sleep(1)

if mode == 'idle':
    if state['statistics'].get('pending',state['statistics']['active']) or state['testing']:
        sys.exit('转换服务仍有任务，请稍后重试')
    sys.exit(0)

config = json.loads(Path(config_file).read_text())
if mode in ('sync', 'restore'):
    if state['settings']['revision'] != config['revision']:
        request('config', config)
        state = request('status')
if any(state['settings'][key] != config[key] for key in ('enabled', 'concurrency', 'revision')):
    sys.exit('工作进程与后台配置不一致')
if mode == 'restore':
    sys.exit(0)

engine = state['engine']
if not engine['ready'] or engine.get('id') != 'seal-builtin' or engine['version'] != version:
    sys.exit('工作进程引擎或版本不符合预期')
print(engine['name'], engine['version'], 'enabled=', config['enabled'], 'concurrency=', config['concurrency'])
if mode in ('test', 'check'):
    # 同一 JAR 重发时无需等待 Java 启动，采样器此时可能还没有首个完整样本。
    for _ in range(8):
        if state['statistics'].get('resources'):
            break
        time.sleep(1)
        state = request('status')
    stats = state['statistics']
    policy = dict(capacity=20, adaptive=True, queueSeconds=60, cpuLimit=75, memoryLimit=80)
    policy.update(config.get('policy', {}))
    if (not stats.get('resources') or stats['resources'].get('limitMiB') != 2048 or
            state['settings'].get('policy') != policy or stats.get('capacity') != policy['capacity']):
        sys.exit('资源采样或任务容量异常')
    print('容量', stats['capacity'], '执行中', stats['active'], '排队', stats['queued'], '资源', stats['resources'])
if mode == 'test':
    result = request('test', {})
    if not result['passed']:
        sys.exit('真实文档转换失败')
    print('自检通过', result['checks'])
    if config['enabled'] and 'pdf' not in request('capabilities')['outputs']:
        sys.exit('未声明 PDF 转换能力')

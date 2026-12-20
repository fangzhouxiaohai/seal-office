"""在隔离根之外以非特权账号采集汇总指标，不读取文档、账号或命令行。"""
import json
import os
import time
from pathlib import Path

output = Path('/opt/seal-office-converter/builtin/run/seal-monitor/resources.json')
cgroup = Path('/sys/fs/cgroup/memory/system.slice/seal-office-converter.service')


def cpu():
    with open('/proc/stat') as handle:
        ticks = list(map(int, handle.readline().split()[1:9]))
    return sum(ticks), ticks[3] + ticks[4]


def sample(before, after):
    mem = {row.split(':')[0]: int(row.split()[1]) for row in Path('/proc/meminfo').read_text().splitlines()}
    used = int((cgroup / 'memory.usage_in_bytes').read_text())
    limit = int((cgroup / 'memory.limit_in_bytes').read_text())
    elapsed = max(1, after[0] - before[0])
    return dict(time=int(time.time()*1000), cpu=max(0, min(100, round(100*(1-(after[1]-before[1])/elapsed)))),
                memory=round(100*(1-mem['MemAvailable']/mem['MemTotal'])),
                totalMiB=mem['MemTotal']//1024, availableMiB=mem['MemAvailable']//1024,
                serviceMiB=used//1048576, limitMiB=limit//1048576)


if __name__ == '__main__':
    previous = cpu()
    while True:
        time.sleep(1)
        current = cpu()
        try:
            data = sample(previous, current)
            temporary = output.with_suffix('.new')
            temporary.write_text(json.dumps(data))
            os.replace(str(temporary), str(output))
        except FileNotFoundError:
            # 工作进程启动、停止时控制组会短暂不存在。超时样本由调度器拒绝。
            pass
        previous = current

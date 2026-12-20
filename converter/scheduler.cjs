const os = require('node:os')
const fs = require('node:fs')
const MiB = 1024 * 1024
const failure = (status, message) => Object.assign(new Error(message), { status })

function policy(input = {}) {
  const result = { capacity: 20, adaptive: true, queueSeconds: 60, cpuLimit: 75, memoryLimit: 80, ...input }
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(result).length !== 5 ||
      typeof result.adaptive !== 'boolean') throw new Error('调度策略无效')
  for (const [key, min, max] of [['capacity',1,20], ['queueSeconds',5,75], ['cpuLimit',50,90], ['memoryLimit',60,85]]) {
    if (!Number.isInteger(result[key]) || result[key] < min || result[key] > max) throw new Error('调度参数超出范围')
  }
  return result
}

// 正式环境在隔离根外读取宿主机和服务控制组的用量。未部署采样器的独立服务只使用 OS 指标。
function sampler() {
  let previous
  return () => {
    if (process.env.SEAL_METRICS_FILE) {
      try {
        const sample = JSON.parse(fs.readFileSync(process.env.SEAL_METRICS_FILE, 'utf8'))
        if (!Number.isFinite(sample.time) || Math.abs(Date.now() - sample.time) > 5000 ||
            !['cpu','memory','serviceMiB','limitMiB','availableMiB','totalMiB'].every(k => Number.isFinite(sample[k]))) return null
        return sample
      } catch { return null }
    }
    const cpus = os.cpus()
    if (!cpus.length) return null
    const now = cpus.reduce((a, {times}) => ({
      idle: a.idle + times.idle, total: a.total + Object.values(times).reduce((x,y)=>x+y,0)
    }), {idle:0,total:0})
    const cpu = previous && now.total > previous.total ? Math.round(100*(1-(now.idle-previous.idle)/(now.total-previous.total))) : null
    previous = now
    const totalMiB = Math.round(os.totalmem()/MiB), availableMiB = Math.round(os.freemem()/MiB)
    return { cpu, totalMiB, availableMiB, memory: Math.round(100*(1-availableMiB/totalMiB)), serviceMiB: null, limitMiB: null }
  }
}

class Scheduler {
  constructor(settings, sample = sampler(), timeoutMs = 90000) {
    this.settings = settings
    this.sample = sample
    this.timeoutMs = timeoutMs
    this.waiting = []
    this.running = new Map()
    this.timedOut = this.cancelled = this.crashes = this.healthy = 0
    this.tick()
    this.timer = setInterval(() => this.tick(), 1000)
    this.timer.unref()
  }

  tick() {
    const {concurrency, policy:p} = this.settings()
    const m = this.resources = this.sample()
    const max = Math.min(concurrency, p.capacity)
    let target = max, reason = ''
    if (!m) {
      target = 1
      reason = '监控数据暂不可用，限制为单任务'
    } else if (m.availableMiB < 768 || m.memory >= 90 || m.cpu >= 96 || m.limitMiB && m.serviceMiB >= m.limitMiB * 0.75) {
      target = 0
      reason = '资源紧张，暂缓启动新任务'
    } else if (m.limitMiB && m.serviceMiB > m.limitMiB * 0.5 ||
               p.adaptive && (m.cpu >= p.cpuLimit || m.memory >= p.memoryLimit || m.availableMiB < 1536)) {
      target = 1
      reason = '资源使用率较高，降低并发'
    }
    if (this.effective == null || target <= this.effective || !this.effective && target > 0 || ++this.healthy >= 3) {
      this.effective = Math.min(target, (this.effective ?? max) + 1)
      this.healthy = 0
    }
    this.reason = reason || (this.effective < max ? '负载恢复中' : '')
    this.pump()
  }

  get pending() { return this.waiting.length + this.running.size }

  view() {
    return {
      active: this.running.size, queued: this.waiting.length, pending: this.pending,
      capacity: this.settings().policy.capacity, effective: this.effective,
      timedOut: this.timedOut, cancelled: this.cancelled, crashes: this.crashes,
      resources: this.resources, reason: this.reason,
      tasks: [...this.running.values(), ...this.waiting].map(entry => ({ ...entry.job })),
    }
  }

  submit(job, run) {
    const p = this.settings().policy
    if (this.pending >= p.capacity) return Promise.reject(failure(429, '转换队列已满，请稍后重试'))
    return new Promise((resolve,reject) => {
      job.queuedAt = Date.now()
      const entry = {job, run, resolve, reject, controller: new AbortController()}
      entry.timer = setTimeout(() => this.cancel(job.id, failure(504, '等待转换超时，请稍后重试')), p.queueSeconds * 1000)
      this.waiting.push(entry)
      this.pump()
    })
  }

  cancel(id, error = failure(409, '转换任务已取消')) {
    const entry = this.running.get(id) || this.waiting.find(e => e.job.id === id)
    if (!entry || entry.controller.signal.aborted) return false
    if (error.status === 504) this.timedOut++
    else this.cancelled++
    entry.controller.abort(error)
    clearTimeout(entry.timer)
    if (!this.running.has(id)) {
      this.waiting.splice(this.waiting.indexOf(entry),1)
      entry.reject(error)
    }
    return true
  }

  pump() {
    while (this.waiting.length && this.running.size < this.effective) {
      const entry = this.waiting.shift()
      const { job } = entry
      clearTimeout(entry.timer)
      job.startedAt = Date.now()
      job.waitMs = job.startedAt - job.queuedAt
      this.running.set(job.id, entry)
      entry.timer = setTimeout(() => this.cancel(job.id, failure(504, '文档转换超时，请拆分文件重试')),
        Math.max(1, this.timeoutMs - job.waitMs))
      this.execute(entry)
    }
  }

  async execute(entry) {
    const { job, controller, run } = entry
    try {
      const result = await run(controller.signal)
      controller.signal.throwIfAborted()
      entry.resolve(result)
    } catch (error) {
      if (error.crashed) this.crashes++
      entry.reject(controller.signal.reason || error)
    } finally {
      clearTimeout(entry.timer)
      this.running.delete(job.id)
      this.pump()
    }
  }

  close() {
    clearInterval(this.timer)
    for (const job of this.view().tasks) this.cancel(job.id)
  }
}
module.exports = { Scheduler, policy, failure }

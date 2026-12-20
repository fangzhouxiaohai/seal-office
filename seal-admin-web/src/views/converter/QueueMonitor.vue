<script setup lang="ts">
import { computed } from 'vue'
import type { ConverterState } from '@/types'

const props = defineProps<{ stats: NonNullable<ConverterState['statistics']>; writable: boolean; busy: boolean }>()
defineEmits<{ cancel: [id: string] }>()
const metrics = computed(() => {
  const m = props.stats.resources
  if (!m) return []
  return [
    { title: '服务器 CPU', value: m.cpu, detail: '最近 1 秒' },
    { title: '服务器内存', value: m.memory, detail: '可用 ' + (m.availableMiB / 1024).toFixed(1) + ' / ' + (m.totalMiB / 1024).toFixed(1) + ' GiB' },
    { title: '转换服务内存', value: m.limitMiB ? Math.round(100 * m.serviceMiB / m.limitMiB) : null,
      detail: m.limitMiB ? m.serviceMiB + ' / ' + m.limitMiB + ' MiB' : '未设置资源组' }
  ]
})
const seconds = (ms: number) => (ms / 1000).toFixed(1) + ' 秒'
</script>

<template>
  <el-card shadow="never" class="monitor">
    <div class="heading">
      <strong>资源监控</strong>
      <el-tag v-if="stats.reason" type="warning">{{ stats.reason }}</el-tag>
      <span class="text-muted">每 3 秒刷新</span>
    </div>
    <div v-if="metrics.length" class="meters">
      <div v-for="metric in metrics" :key="metric.title">
        <div class="heading">{{ metric.title }} <strong>{{ metric.value == null ? '暂无数据' : metric.value + '%' }}</strong></div>
        <el-progress v-if="metric.value != null" :percentage="Math.min(100, metric.value)" :show-text="false" :stroke-width="6" />
        <span class="text-muted">{{ metric.detail }}</span>
      </div>
    </div>
    <p v-else role="status">暂时无法读取资源用量，请检查采样服务。</p>
    <div class="summary">
      <span>平均耗时 {{ stats.succeeded ? seconds(stats.averageMs) : '—' }}</span>
      <span>最长耗时 {{ stats.succeeded ? seconds(stats.longestMs) : '—' }}</span>
      <span>超时 {{ stats.timedOut }}</span><span>取消 {{ stats.cancelled }}</span>
      <span>拒绝 {{ stats.rejected }}</span><span>进程异常 {{ stats.crashes }}</span>
    </div>
    <div v-if="stats.tasks?.length" class="tasks">
      <div v-for="job in stats.tasks" :key="job.id" class="task">
        <el-tag :type="job.startedAt ? 'success' : 'info'">{{ job.startedAt ? '执行中' : '排队中' }}</el-tag>
        <code>{{ job.id.slice(0, 8) }}</code>
        <span>{{ job.inputFormat ? job.inputFormat.toUpperCase() + ' → ' + job.outputFormat?.toUpperCase() : '等待读取文档' }}</span>
        <span>{{ new Date(job.queuedAt).toLocaleTimeString('zh-CN') }} 提交</span>
        <el-popconfirm v-if="writable" title="取消这项转换？用户需要重新提交。" confirm-button-text="确认取消" cancel-button-text="保留"
          @confirm="$emit('cancel',job.id)">
          <template #reference><el-button :disabled="busy" link type="danger">取消任务</el-button></template>
        </el-popconfirm>
      </div>
    </div>
  </el-card>
</template>

<style scoped>
.monitor { margin-bottom: 16px; }
.heading, .summary, .task { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; }
.heading { justify-content: space-between; }
.meters { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 12px 28px; margin: 16px 0; }
.meters .el-progress { margin: 9px 0 5px; }
.summary, .task { padding-top: 12px; border-top: 1px solid var(--el-border-color-lighter); font-size: 13px; }
.tasks { max-height: 260px; overflow: auto; }
.task { margin-top: 12px; }
.task .el-button { margin-left: auto; }
@media (max-width: 768px) { .meters { grid-template-columns: 1fr; } }
</style>

<template>
  <div class="page-container">
    <div class="page-head">
      <div>
        <h1>AI 用量</h1>
        <p>海豹 AI 每日请求、免费额度触发情况与 VIP 占比；已用 / 上限仅后台可见，数据按东八区自然日统计</p>
      </div>
      <div class="actions">
        <el-button @click="goQuota"><el-icon><Setting /></el-icon>额度与权益</el-button>
        <el-button @click="exportCsv"><el-icon><Download /></el-icon>导出明细</el-button>
        <el-button type="primary" :loading="loading" @click="load"><el-icon><Refresh /></el-icon>刷新</el-button>
      </div>
    </div>

    <div v-if="loading && !data" class="card card-body"><el-skeleton :rows="10" animated /></div>

    <template v-else-if="data">
      <div class="grid-4">
        <div class="card stat">
          <div class="stat-top"><span class="s-ic s-violet"><el-icon><MagicStick /></el-icon></span>今日请求</div>
          <div class="stat-val">{{ fmt(data.summary.todayRequests) }} <small>次</small></div>
          <div class="stat-foot">成功 {{ fmt(data.summary.todaySuccess) }} · 失败 {{ fmt(data.summary.todayFailed) }} · 用户 {{ fmt(data.summary.todayUsers) }} 人</div>
        </div>
        <div class="card stat">
          <div class="stat-top"><span class="s-ic s-orange"><el-icon><Warning /></el-icon></span>触发免费上限人数</div>
          <div class="stat-val">{{ data.summary.todayFreeLimitReached }} <small>人</small></div>
          <div class="stat-foot">免费上限 {{ data.summary.freeDailyLimit }} 次/日（仅后台）· 客户端仅显示耗尽小字</div>
        </div>
        <div class="card stat">
          <div class="stat-top"><span class="s-ic s-gold"><el-icon><Trophy /></el-icon></span>VIP 请求占比</div>
          <div class="stat-val">{{ Number(data.summary.todayVipShare || 0).toFixed(1) }}<small>%</small></div>
          <div class="stat-foot">{{ fmt(data.summary.todayVipRequests) }} 次来自 VIP · 免费 {{ fmt(Math.max(0, data.summary.todaySuccess - data.summary.todayVipRequests)) }} 次</div>
        </div>
        <div class="card stat">
          <div class="stat-top"><span class="s-ic s-green"><el-icon><TrendCharts /></el-icon></span>服务健康度</div>
          <div class="stat-val">{{ successRate }}<small>% 成功率</small></div>
          <div class="stat-foot">
            失败 {{ data.summary.todayFailed }} 次不扣次 · VIP 默认上限 {{ data.summary.vipDailyLimit }} 次
            <span class="pill" :class="data.summary.quotaEnabled ? 'green' : 'red'" style="height: 18px; font-size: 10px; padding: 0 5px">
              {{ data.summary.quotaEnabled ? '配额开启' : '配额关闭' }}
            </span>
          </div>
        </div>
      </div>

      <div class="split" style="margin-top: 14px">
        <div class="card grow chart-card">
          <div class="card-head">
            <h3>每日请求趋势</h3>
            <span class="sub">近 30 天 · 总计 / 成功 / 失败</span>
            <span class="right note">阈值 {{ data.summary.quotaWarnThreshold }} 次（0 为关闭）</span>
          </div>
          <div class="card-body" style="padding-top: 4px">
            <v-chart v-if="trendOption" class="trend-chart" :option="trendOption" autoresize />
          </div>
        </div>
        <div class="card dist-card">
          <div class="card-head">
            <h3>请求分布</h3>
            <span class="sub">成功请求 · 近 30 天</span>
          </div>
          <div class="card-body" style="padding-top: 8px">
            <template v-if="data.providers.length">
              <div class="dist-title">按模型商</div>
              <div v-for="(item, idx) in data.providers" :key="'p' + item.name" class="hbar-row">
                <span class="lab" :title="item.name">{{ item.name }}</span>
                <span class="track"><i :style="{ width: barWidth(item.count, providerMax), background: SERIES[idx % SERIES.length] }"></i></span>
                <span class="val">{{ fmt(item.count) }}</span>
              </div>
            </template>
            <template v-if="data.models.length">
              <div class="dist-title" style="margin-top: 8px">按模型</div>
              <div v-for="(item, idx) in data.models.slice(0, 5)" :key="'m' + item.name" class="hbar-row">
                <span class="lab" :title="item.name">{{ item.name }}</span>
                <span class="track"><i :style="{ width: barWidth(item.count, modelMax), background: SERIES[(idx + 1) % SERIES.length] }"></i></span>
                <span class="val">{{ fmt(item.count) }}</span>
              </div>
            </template>
            <template v-if="data.errors.length">
              <div class="dist-title" style="margin-top: 8px">今日错误码</div>
              <div v-for="item in data.errors" :key="'e' + item.name" class="hbar-row">
                <span class="lab" :title="item.name">{{ item.name }}</span>
                <span class="track"><i :style="{ width: barWidth(item.count, errorMax), background: '#c53643' }"></i></span>
                <span class="val">{{ fmt(item.count) }}</span>
              </div>
            </template>
            <div v-if="!data.providers.length && !data.models.length && !data.errors.length" class="note" style="padding: 18px 0; text-align: center">
              暂无成功请求分布数据
            </div>
            <div class="note" style="font-size: 11px; line-height: 1.6; margin-top: 10px; border-top: 1px solid var(--rule); padding-top: 8px">
              自定义模型由客户端直连，不经过服务端额度与统计；VIP 占比按今日成功请求中当前有效会员计算。
            </div>
          </div>
        </div>
      </div>

      <div class="split" style="margin-top: 14px; align-items: stretch">
        <div class="card grow table-card">
          <div class="card-head">
            <h3>今日用户额度</h3>
            <span class="sub">仅后台可见 · 已用 / 上限（免费 {{ data.summary.freeDailyLimit }} 次 / VIP {{ data.summary.vipDailyLimit }} 次）</span>
            <span class="right note">共 {{ data.users.length }} 位用户</span>
          </div>
          <div class="card-body" style="padding-top: 8px">
            <el-table :data="pagedUsers" empty-text="今日暂无用户使用海豹 AI" size="small" style="width: 100%">
              <el-table-column label="用户手机号" min-width="130">
                <template #default="{ row }"><span class="mono">{{ row.phone || row.userId.slice(0, 8) }}</span></template>
              </el-table-column>
              <el-table-column label="身份" min-width="90">
                <template #default="{ row }">
                  <span v-if="row.vip" class="vip-badge"><el-icon><Trophy /></el-icon>VIP</span>
                  <span v-else class="pill">免费</span>
                </template>
              </el-table-column>
              <el-table-column label="今日已用 / 上限" min-width="150">
                <template #default="{ row }">
                  <div class="progress-wrap" style="width: 130px">
                    <div class="cap">
                      <span>{{ row.used }} / {{ row.limit }} 次</span>
                      <span v-if="row.used >= row.limit" style="color: var(--danger)">已达上限</span>
                    </div>
                    <div class="progress" :class="row.used >= row.limit ? 'red' : row.used / row.limit >= 0.8 ? 'orange' : 'green'">
                      <i :style="{ width: Math.min(100, Math.round((row.used / Math.max(1, row.limit)) * 100)) + '%' }"></i>
                    </div>
                  </div>
                </template>
              </el-table-column>
              <el-table-column label="占用中" min-width="70">
                <template #default="{ row }">{{ row.reserved || 0 }}</template>
              </el-table-column>
            </el-table>
            <div v-if="data.users.length > 6" class="pager">
              <span class="note">每页 6 条</span>
              <el-pagination v-model:current-page="userPage" :page-size="6" :total="data.users.length" layout="prev, pager, next" size="small" background />
            </div>
          </div>
        </div>

        <div class="card table-card" style="width: 370px; flex: none">
          <div class="card-head">
            <h3>统计口径</h3>
          </div>
          <div class="card-body" style="padding-top: 8px">
            <div class="note" style="line-height: 1.75">
              · 按东八区（Asia/Shanghai）自然日统计，每日 00:00 重置。<br />
              · 只有成功完成的请求扣减次数；上游失败、中断与超时不计入已用。<br />
              · 并发请求使用原子占位，不会突破每日上限；达到上限返回 429。<br />
              · 客户端不展示次数、剩余与阈值，只在剩余可用 ≤ 阈值时接收布尔告警并显示固定小字。
            </div>
          </div>
        </div>
      </div>

      <div class="card table-card" style="margin-top: 14px">
        <div class="card-head" style="flex-wrap: wrap; gap: 8px">
          <h3>请求明细</h3>
          <span class="sub">最近 {{ data.logs.length }} 条（近 30 天）</span>
          <div class="right" style="flex-wrap: wrap">
            <div class="seg">
              <button
                v-for="tab in resultTabs"
                :key="tab.value"
                type="button"
                :class="{ on: resultFilter === tab.value }"
                @click="resultFilter = tab.value; logPage = 1"
              >
                {{ tab.label }}
              </button>
            </div>
            <el-input
              v-model="keyword"
              clearable
              placeholder="手机号 / 请求 ID / 模型"
              style="width: 190px"
              :prefix-icon="Search"
              @input="logPage = 1"
            />
            <el-select v-model="providerFilter" style="width: 130px" @change="logPage = 1">
              <el-option label="全部模型商" value="" />
              <el-option v-for="name in providerNames" :key="name" :label="name" :value="name" />
            </el-select>
          </div>
        </div>
        <div class="card-body" style="padding-top: 8px">
          <el-table :data="pagedLogs" empty-text="暂无请求明细" size="small" style="width: 100%">
            <el-table-column label="时间" min-width="150">
              <template #default="{ row }"><span class="mono note">{{ timeText(row.created) }}</span></template>
            </el-table-column>
            <el-table-column label="用户" min-width="120">
              <template #default="{ row }"><span class="mono">{{ row.phone || row.userId.slice(0, 8) }}</span></template>
            </el-table-column>
            <el-table-column label="模型商 / 模型" min-width="190">
              <template #default="{ row }">
                <b style="font-size: 12px; font-weight: 600">{{ row.providerName || row.providerCode }}</b>
                <div class="note" style="font-size: 11px">{{ row.model || '—' }}</div>
              </template>
            </el-table-column>
            <el-table-column label="来源" min-width="90">
              <template #default="{ row }">{{ row.source === 'seal' || !row.source ? '海豹 AI' : row.source }}</template>
            </el-table-column>
            <el-table-column label="耗时" min-width="80">
              <template #default="{ row }">{{ row.durationMs != null ? row.durationMs + ' ms' : '—' }}</template>
            </el-table-column>
            <el-table-column label="结果" min-width="170">
              <template #default="{ row }">
                <span class="pill" :class="row.status === 'success' ? 'green' : 'red'">
                  {{ row.status === 'success' ? '成功' : '失败' }}
                </span>
                <span v-if="row.errorCode" class="note" style="margin-left: 6px; font-size: 11px">{{ row.errorCode }}</span>
              </template>
            </el-table-column>
            <el-table-column label="请求 ID" min-width="140">
              <template #default="{ row }"><span class="mono note" style="font-size: 10.5px">{{ row.requestId }}</span></template>
            </el-table-column>
          </el-table>
          <div class="pager">
            <span class="note">每页 15 条 · 共 {{ filteredLogs.length }} 条</span>
            <el-pagination v-model:current-page="logPage" :page-size="15" :total="filteredLogs.length" layout="prev, pager, next" size="small" background />
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Search } from '@element-plus/icons-vue'
import VChart from 'vue-echarts'
import { fetchAiUsage } from '@/api/admin'
import { lineOption } from '@/utils/charts'
import { timeText } from '@/utils/format'
import type { AiUsageData } from '@/types'

const SERIES = ['#2b6cf6', '#6a5cff', '#f59e0b', '#10b981', '#0ea5e9', '#ec4899', '#ef4444', '#14b8a6']

const router = useRouter()
const loading = ref(false)
const data = ref<AiUsageData | null>(null)

const resultFilter = ref('all')
const keyword = ref('')
const providerFilter = ref('')
const logPage = ref(1)
const userPage = ref(1)

const resultTabs = [
  { value: 'all', label: '全部' },
  { value: 'success', label: '成功' },
  { value: 'failed', label: '失败' }
]

const successRate = computed(() => {
  const s = data.value?.summary
  if (!s || !s.todayRequests) return '—'
  return ((s.todaySuccess / s.todayRequests) * 100).toFixed(1)
})

function fmt(value: unknown) {
  return Number(value || 0).toLocaleString('zh-CN')
}

const trendOption = computed(() => {
  const t = data.value?.trend
  if (!t) return null
  return lineOption(
    t.days,
    [
      { name: '总计', data: t.total, color: '#2b6cf6', area: true },
      { name: '成功', data: t.success, color: '#6a5cff' },
      { name: '失败', data: t.failed, color: '#c53643' }
    ],
    (v: number) => (v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(v))
  )
})

const providerMax = computed(() => Math.max(1, ...(data.value?.providers || []).map((i) => i.count)))
const modelMax = computed(() => Math.max(1, ...(data.value?.models || []).map((i) => i.count)))
const errorMax = computed(() => Math.max(1, ...(data.value?.errors || []).map((i) => i.count)))

function barWidth(count: number, max: number) {
  return Math.max(3, Math.round((count / max) * 100)) + '%'
}

const providerNames = computed(() => {
  const names = new Set<string>()
  for (const log of data.value?.logs || []) {
    if (log.providerName) names.add(log.providerName)
  }
  return Array.from(names)
})

const filteredLogs = computed(() => {
  const logs = data.value?.logs || []
  const q = keyword.value.trim().toLowerCase()
  return logs.filter((log) => {
    if (resultFilter.value !== 'all' && log.status !== resultFilter.value) return false
    if (providerFilter.value && log.providerName !== providerFilter.value) return false
    if (q) {
      const hay = [log.phone, log.requestId, log.model, log.providerName, log.userId].join(' ').toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
})

const pagedLogs = computed(() => {
  const start = (logPage.value - 1) * 15
  return filteredLogs.value.slice(start, start + 15)
})

const pagedUsers = computed(() => {
  const users = data.value?.users || []
  const start = (userPage.value - 1) * 6
  return users.slice(start, start + 6)
})

async function load() {
  loading.value = true
  try {
    data.value = await fetchAiUsage()
  } catch {
    // 错误提示已由拦截器处理
  } finally {
    loading.value = false
  }
}

function goQuota() {
  router.push('/quota').catch(() => {})
}

function exportCsv() {
  const logs = filteredLogs.value
  if (!logs.length) return ElMessage.warning('当前筛选条件下没有可导出的明细')
  const header = ['时间', '手机号', '用户ID', '模型商', '模型', '来源', '耗时(ms)', '结果', '错误码', '请求ID']
  const esc = (v: unknown) => '"' + String(v ?? '').replace(/"/g, '""') + '"'
  const rows = logs.map((log) =>
    [
      timeText(log.created),
      log.phone,
      log.userId,
      log.providerName || log.providerCode,
      log.model,
      log.source,
      log.durationMs,
      log.status === 'success' ? '成功' : '失败',
      log.errorCode || '',
      log.requestId
    ]
      .map(esc)
      .join(',')
  )
  const csv = '\ufeff' + header.map(esc).join(',') + '\n' + rows.join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'seal-ai-usage-' + new Date().toISOString().slice(0, 10) + '.csv'
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
  ElMessage.success('已导出 ' + logs.length + ' 条明细')
}

onMounted(load)
</script>

<style scoped lang="scss">
.chart-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.trend-chart {
  width: 100%;
  height: 260px;
}

.dist-card {
  width: 330px;
  flex: none;
}

.dist-title {
  font-size: 11.5px;
  color: var(--text-3);
  margin-bottom: 4px;
}

.pager {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 10px;
  flex-wrap: wrap;
}

@media (max-width: 1180px) {
  .dist-card { width: 100%; }
}

@media (max-width: 768px) {
  .trend-chart { height: 180px; }
}
</style>

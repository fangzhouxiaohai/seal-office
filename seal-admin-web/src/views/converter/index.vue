<template>
  <div class="page-container" :class="{ 'has-mobile-bar': canWrite }">
    <div class="page-head"><div><h1>文档转换</h1><p>维护云端转换服务配置、访问令牌与近期任务；令牌仅显示末 4 位，轮换后旧令牌立即失效</p></div></div>

    <el-alert v-if="refreshError" type="error" :closable="false" title="状态刷新失败，显示内容可能已过期">
      <el-button link type="primary" @click="refresh">重新加载</el-button>
    </el-alert>
    <p v-if="!state && busy" role="status">正在连接转换服务…</p>
    <template v-if="state">
      <div class="stat-row">
        <el-card shadow="never">
          <div class="stat-title">转换服务</div>
          <strong class="stat-value">{{ !state.connected ? '未连接' : state.config.enabled ? '已启用' : '已暂停' }}</strong>
          <p v-if="!state.connected || !state.engine?.ready" role="alert">{{ state.error || '转换引擎不可用，请检查服务状态' }}</p>
          <p v-else-if="state.engine.id === 'seal-builtin' && state.engine.name && state.engine.version" class="text-muted">
            {{ state.engine.name }} · v{{ state.engine.version }}
          </p>
          <p v-else class="engine-warning" role="alert">未确认内置引擎，请检查部署（{{ state.engine.version || '版本未知' }}）</p>
        </el-card>
        <el-card shadow="never">
          <div class="stat-title">执行中 / 当前并发</div>
          <strong class="stat-value">{{ state.statistics?.active ?? '—' }} / {{ state.statistics?.effective ?? '—' }}</strong>
          <p class="text-muted">{{ state.testing ? '正在进行管理测试' : (state.config.policy?.adaptive ? '智能调节' : '固定并发') + ' · 最多 ' + state.config.concurrency + ' 个' }}</p>
        </el-card>
        <el-card shadow="never">
          <div class="stat-title">已接收 / 总容量</div>
          <strong class="stat-value">{{ state.statistics?.pending ?? '—' }} / {{ state.statistics?.capacity ?? '—' }}</strong>
          <p class="text-muted">其中 {{ state.statistics?.queued ?? '—' }} 个排队中</p>
        </el-card>
        <el-card shadow="never">
          <div class="stat-title">本次启动成功 / 失败</div>
          <strong class="stat-value">{{ state.statistics?.succeeded ?? '暂无数据' }} / {{ state.statistics?.failed ?? '暂无数据' }}</strong>
          <p class="text-muted">服务重启后重新计数</p>
        </el-card>
      </div>

      <QueueMonitor v-if="state.connected && state.statistics?.capacity" :stats="state.statistics" :writable="canWrite" :busy="busy" @cancel="cancelJob" />
      <div class="converter-grid">
        <el-card shadow="never">
          <template #header>转换接口与访问令牌</template>
          <el-form label-position="top">
            <el-form-item label="手机服务地址">
              <div class="endpoint-row">
                <el-input :model-value="state.config.endpoint" readonly />
                <el-button :disabled="busy" @click="copy(state.config.endpoint)">复制服务地址</el-button>
              </div>
            </el-form-item>
          </el-form>
          <div class="token-status">
            <p>访问令牌{{ state.config.tokenConfigured ? '已配置' : '尚未生成' }}</p>
            <p v-if="state.config.tokenConfigured" class="mono token-fingerprint">指纹 {{ state.config.tokenFingerprint }}</p>
          </div>
          <p class="text-muted">手机设置 → 文档格式兼容，填写此地址和访问令牌。每次上传正文前由用户确认。</p>
          <el-button v-if="canWrite" type="primary" plain :disabled="busy || !state.connected" @click="confirmReset = true">
            {{ state.config.tokenConfigured ? '重置访问令牌' : '生成访问令牌' }}
          </el-button>
        </el-card>

        <el-card shadow="never">
          <template #header>
            <div class="panel-head">
              <span>运行配置</span>
              <el-button
                v-if="canWrite"
                class="hide-mobile"
                :disabled="busy || !state?.engine?.ready || state?.testing || !!state?.statistics?.pending"
                @click="test"
              >
                测试真实文档转换
              </el-button>
            </div>
          </template>
          <el-form v-if="policy" label-position="top" class="settings" :disabled="!canWrite || busy || !state.connected" @submit.prevent>
            <el-form-item label="接收新的转换请求">
              <el-switch v-model="enabled" :disabled="busy || !canWrite" />
            </el-form-item>
            <el-form-item label="智能调节并发">
              <el-switch v-model="policy.adaptive" />
            </el-form-item>
            <el-form-item label="总容量（含排队，1–20）">
              <el-input-number v-model="policy.capacity" :min="1" :max="20" :precision="0" />
            </el-form-item>
            <el-form-item label="最多同时执行">
              <el-radio-group v-model="concurrency" :disabled="busy || !canWrite">
                <el-radio :value="1">1 个</el-radio>
                <el-radio :disabled="policy.capacity < 2" :value="2">2 个</el-radio>
              </el-radio-group>
            </el-form-item>
            <el-form-item label="排队上限（秒）">
              <el-input-number v-model="policy.queueSeconds" :min="5" :max="75" :precision="0" />
            </el-form-item>
            <el-form-item label="CPU 降载阈值（%）">
              <el-input-number v-model="policy.cpuLimit" :disabled="!policy.adaptive" :min="50" :max="90" :precision="0" />
            </el-form-item>
            <el-form-item label="内存降载阈值（%）">
              <el-input-number v-model="policy.memoryLimit" :disabled="!policy.adaptive" :min="60" :max="85" :precision="0" />
            </el-form-item>
          </el-form>
          <p class="text-muted">单文件 20 MiB，排队和执行共用 90 秒。固定并发仍受资源保护。</p>
          <p class="text-muted">最后真实转换测试：{{ lastTestText }}</p>
          <p class="text-muted">暂停会拒绝新请求，已开始的任务继续完成。设置与令牌重置记入操作记录。</p>
          <el-button v-if="canWrite" class="config-save" type="primary" :loading="busy" :disabled="!canSave" @click="save">保存转换配置</el-button>
        </el-card>
      </div>

      <el-card shadow="never">
        <template #header>近期转换任务</template>
        <FilterBar
          v-model="search"
          placeholder="搜索格式、结果或失败原因"
          :count-text="`共 ${jobs.length} 条`"
          :show-filter="false"
        />
        <el-table :data="pagedJobs" class="desktop-table">
          <el-table-column label="开始时间" width="170">
            <template #default="{ row }">{{ new Date(row.startedAt).toLocaleString('zh-CN', { hour12: false }) }}</template>
          </el-table-column>
          <el-table-column label="格式" width="140">
            <template #default="{ row }">{{ row.inputFormat.toUpperCase() }} → {{ row.outputFormat.toUpperCase() }}</template>
          </el-table-column>
          <el-table-column label="文件大小" width="110" align="right">
            <template #default="{ row }">{{ (row.inputBytes / 1048576).toFixed(2) }} MiB</template>
          </el-table-column>
          <el-table-column label="用时" width="100" align="right">
            <template #default="{ row }">{{ (row.milliseconds / 1000).toFixed(2) }} 秒</template>
          </el-table-column>
          <el-table-column label="结果" width="90" align="center">
            <template #default="{ row }">
              <el-tag :type="row.status === 'succeeded' ? 'success' : 'danger'" effect="light">
                {{ row.status === 'succeeded' ? '成功' : '失败' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="原因" min-width="180">
            <template #default="{ row }">
              <ClickText v-if="row.error" :text="row.error" />
              <span v-else class="text-muted">—</span>
            </template>
          </el-table-column>
        </el-table>

        <div v-if="pagedJobs.length" class="mobile-record-list">
          <article v-for="(row, index) in pagedJobs" :key="`${row.startedAt}-${index}`" class="record-card">
            <div class="record-card__head">
              <div>
                <div class="record-card__title">{{ row.inputFormat.toUpperCase() }} → {{ row.outputFormat.toUpperCase() }}</div>
                <div class="record-card__meta">{{ new Date(row.startedAt).toLocaleString('zh-CN', { hour12: false }) }}</div>
              </div>
              <el-tag :type="row.status === 'succeeded' ? 'success' : 'danger'" effect="light">
                {{ row.status === 'succeeded' ? '成功' : '失败' }}
              </el-tag>
            </div>
            <dl class="record-card__facts">
              <div class="record-card__fact"><dt>文件大小</dt><dd>{{ (row.inputBytes / 1048576).toFixed(2) }} MiB</dd></div>
              <div class="record-card__fact"><dt>用时</dt><dd>{{ (row.milliseconds / 1000).toFixed(2) }} 秒</dd></div>
              <div class="record-card__fact" style="grid-column: 1 / -1">
                <dt>原因</dt><dd>{{ row.error || '—' }}</dd>
              </div>
            </dl>
          </article>
        </div>

        <div v-if="!pagedJobs.length" class="mobile-empty">暂无匹配的转换任务</div>

        <div class="pagination-bar">
          <el-pagination
            v-model:current-page="jobPage"
            :page-size="jobPageSize"
            :total="jobs.length"
            layout="total, prev, pager, next"
            background
          />
        </div>
        <p class="text-muted">不记录文件名、正文、访问令牌或私有云资料。</p>
      </el-card>
    </template>

    <MobileActionBar v-if="canWrite">
      <el-button type="primary" :loading="busy" :disabled="!canSave" @click="save">保存转换配置</el-button>
      <el-button @click="moreOpen = true">更多</el-button>
    </MobileActionBar>

    <BottomSheet v-model="moreOpen" title="更多操作">
      <div class="bottom-sheet__actions">
        <el-button :loading="busy" @click="refresh(); moreOpen = false">刷新状态</el-button>
        <el-button :disabled="busy || !state?.engine?.ready || state?.testing || !!state?.statistics?.pending" @click="test(); moreOpen = false">
          测试真实文档转换
        </el-button>
        <el-button :disabled="busy || !state?.connected" @click="moreOpen = false; confirmReset = true">
          {{ state?.config.tokenConfigured ? '重置访问令牌' : '生成访问令牌' }}
        </el-button>
      </div>
    </BottomSheet>

    <el-dialog
      v-model="confirmReset"
      :title="state?.config.tokenConfigured ? '重置访问令牌' : '生成访问令牌'"
      width="420px"
    >
      <span>{{ state?.config.tokenConfigured ? '重置后手机原令牌失效，正在运行的任务会继续完成。' : '令牌只在生成后显示一次。' }}</span>
      <template #footer>
        <el-button @click="confirmReset = false">取消</el-button>
        <el-button type="primary" :loading="busy" @click="rotate">{{ state?.config.tokenConfigured ? '重置令牌' : '生成令牌' }}</el-button>
      </template>
    </el-dialog>

    <el-dialog
      :model-value="Boolean(issuedToken)"
      title="保存新的访问令牌"
      width="480px"
      :close-on-click-modal="false"
      :show-close="false"
      @close="issuedToken = ''"
    >
      <p>此令牌仅显示一次，请复制到手机的文档转换配置。</p>
      <el-input :model-value="issuedToken" type="password" show-password readonly />
      <template #footer>
        <el-button type="primary" @click="copy(issuedToken)">复制访问令牌</el-button>
        <el-button @click="issuedToken = ''">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import FilterBar from '@/components/FilterBar.vue'
import BottomSheet from '@/components/BottomSheet.vue'
import MobileActionBar from '@/components/MobileActionBar.vue'
import ClickText from '@/components/ClickText.vue'
import QueueMonitor from './QueueMonitor.vue'
import { cancelConversion, fetchConverter, resetConverterToken, saveConverter, testConverter } from '@/api/admin'
import { runTask } from '@/utils/run'
import { useUserStore } from '@/stores/user'
import type { ConverterState, QueuePolicy } from '@/types'

const userStore = useUserStore()
const canWrite = computed(() => userStore.hasPerm('converter:write'))

const state = ref<ConverterState | null>(null)
const busy = ref(false)
const enabled = ref(false)
const concurrency = ref(1)
const search = ref('')
const jobPage = ref(1)
const jobPageSize = 10
const confirmReset = ref(false)
const issuedToken = ref('')
const moreOpen = ref(false)
const policy = ref<QueuePolicy>()
const refreshError = ref(false)
const canSave = computed(() => state.value?.connected && !refreshError.value && policy.value &&
  [policy.value.capacity, policy.value.queueSeconds, policy.value.memoryLimit, policy.value.cpuLimit].every(Number.isInteger))
watch(() => policy.value?.capacity, value => { if (value === 1) concurrency.value = 1 })
let disposed = false
let polling = false
let timer: number
let generation = 0

async function poll() {
  if (disposed || document.hidden || polling || busy.value || refreshError.value || !state.value) return
  const ticket = generation
  polling = true
  try {
    const current = await fetchConverter()
    if (!disposed && !busy.value && ticket === generation) state.value = current
  } catch {
    if (!disposed && ticket === generation) refreshError.value = true
  } finally { polling = false }
}

function cancelJob(id: string) {
  generation++
  void runTask(busy, async () => {
    await cancelConversion(id)
    const current = await fetchConverter()
    if (!disposed) state.value = current
  })
}

const lastTestText = computed(() => {
  const last = state.value?.lastTest
  if (!last) return '尚未运行'
  return (last.passed ? '通过' : '失败') + '，' + new Date(last.finishedAt).toLocaleString('zh-CN', { hour12: false })
})

const jobs = computed(() => {
  const rows = state.value?.statistics?.recent || []
  const text = search.value.trim().toLowerCase()
  if (!text) return rows
  return rows.filter((row) =>
    [
      row.inputFormat,
      row.outputFormat,
      `${row.inputFormat} → ${row.outputFormat}`,
      row.status === 'succeeded' ? '成功' : '失败',
      row.status,
      row.error,
      new Date(row.startedAt).toLocaleString('zh-CN', { hour12: false })
    ]
      .join(' ')
      .toLowerCase()
      .includes(text)
  )
})

const pagedJobs = computed(() => jobs.value.slice((jobPage.value - 1) * jobPageSize, jobPage.value * jobPageSize))

watch(search, () => {
  jobPage.value = 1
})

function refresh() {
  generation++
  void runTask(busy, async () => {
    refreshError.value = false
    const result = await fetchConverter().catch(error => { refreshError.value = true; throw error })
    if (disposed) return
    state.value = result
    enabled.value = result.config.enabled
    concurrency.value = result.config.concurrency
    policy.value = result.config.policy && { ...result.config.policy }
  })
}

function save() {
  generation++
  void runTask(busy, async () => {
    if (!policy.value || !canSave.value) return
    await saveConverter({ enabled: enabled.value, concurrency: concurrency.value, policy: { ...policy.value } })
    const result = await fetchConverter()
    if (!disposed) {
      state.value = result
      ElMessage.success('配置已保存并应用到转换服务')
    }
  })
}

function rotate() {
  generation++
  confirmReset.value = false
  void runTask(busy, async () => {
    const result = await resetConverterToken()
    if (disposed) return
    issuedToken.value = result.token
    state.value = await fetchConverter()
  })
}

function test() {
  generation++
  void runTask(busy, async () => {
    const result = await testConverter()
    if (disposed) return
    state.value = await fetchConverter()
    if (result.passed) {
      ElMessage.success('文档转换自检通过')
    } else {
      ElMessage.error('转换测试未通过')
    }
  })
}

async function copy(value: string) {
  if (!navigator.clipboard?.writeText) {
    ElMessage.error('浏览器不支持自动复制，请选择文本后手动复制')
    return
  }
  await navigator.clipboard.writeText(value)
  ElMessage.success('已复制')
}

onMounted(() => { refresh(); timer = window.setInterval(poll, 3000) })
onUnmounted(() => {
  window.clearInterval(timer)
  disposed = true
  issuedToken.value = ''
})
</script>

<style scoped lang="scss">
.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.stat-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
  margin-bottom: 16px;
}

.stat-title {
  margin-bottom: 8px;
  color: var(--text-3);
  font-size: 12px;
}

.engine-warning {
  color: var(--el-color-warning);
  overflow-wrap: anywhere;
}

.stat-value {
  color: var(--text-1);
  font-size: 24px;
  line-height: 1.35;
}

.converter-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  margin-bottom: 16px;
}

.endpoint-row {
  display: flex;
  gap: 8px;
  width: 100%;
}

.token-status {
  margin: 0 0 8px;

  p {
    margin: 0;
    color: var(--text-1);
    font-size: 13px;
  }
}

.token-fingerprint {
  margin-top: 2px;
  color: var(--text-3);
  font-size: 12px;
}

.settings {
  display: grid;
  gap: 0 12px;
  grid-template-columns: repeat(auto-fit, minmax(min(160px, 100%), 1fr));
}
.settings :deep(.el-input-number) { max-width: 100%; }
@media (max-width: 1240px) {
  .stat-row { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 900px) {
  .stat-row,
  .converter-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 768px) {
  .endpoint-row {
    flex-direction: column;
  }

  .config-save {
    display: none;
  }
}
</style>

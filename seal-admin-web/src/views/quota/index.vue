<template>
  <div class="page-container">
    <div class="page-head">
      <div>
        <h1>额度与权益</h1>
        <p>配置海豹 AI 每日次数、告警阈值与客户端 VIP 权益展示；原始次数与阈值仅后台可见，不向用户展示</p>
      </div>
      <div class="actions">
        <el-button :loading="loading" @click="load">刷新</el-button>
        <el-button type="primary" :loading="saving" @click="save">保存设置</el-button>
      </div>
    </div>

    <div class="alert-strip blue">
      <el-icon><Lock /></el-icon>
      <span>客户端任何界面都不显示免费 / VIP 具体次数、剩余次数与阈值，只展示 VIP 权益里的倍数文案和「可用额度即将耗尽」固定小字；云空间大小明确展示。VIP 到期当天立即恢复免费额度与 300 MB。</span>
    </div>

    <div v-if="!form" class="card card-body">
      <el-skeleton :rows="8" animated />
    </div>

    <div v-else class="split">
      <div class="card grow">
        <div class="card-head">
          <h3>每日额度与展示</h3>
          <span class="sub">修改写操作记录；保存后立即作用于新请求</span>
          <span class="right"><span class="pill green">生效中</span></span>
        </div>
        <div class="card-body">
          <div class="form-grid">
            <div class="field">
              <label>免费账号每日海豹 AI 次数</label>
              <el-input-number v-model="form.freeDailyLimit" :min="1" :max="1000000" :step="1" controls-position="right" style="width: 100%" />
              <span class="hint">仅后台可见；客户端不展示次数</span>
            </div>
            <div class="field">
              <label>VIP 会员每日海豹 AI 次数</label>
              <el-input-number v-model="form.vipDailyLimit" :min="1" :max="1000000" :step="1" controls-position="right" style="width: 100%" />
              <span class="hint">可在单个 VIP 套餐中覆盖；客户端只展示倍数文案</span>
            </div>
            <div class="field">
              <label>剩余可用告警阈值（后台）</label>
              <el-input-number v-model="form.quotaWarnThreshold" :min="0" :max="1000000" :step="1" controls-position="right" style="width: 100%" />
              <span class="hint">剩余可用 ≤ 阈值时，客户端仅显示「可用额度即将耗尽」，不出现数字；0 表示关闭</span>
            </div>
            <div class="field">
              <label>倍数展示方式</label>
              <div class="seg">
                <button type="button" :class="{ on: form.benefitMultiplierMode === 'auto' }" @click="form.benefitMultiplierMode = 'auto'">自动计算</button>
                <button type="button" :class="{ on: form.benefitMultiplierMode === 'custom' }" @click="form.benefitMultiplierMode = 'custom'">自定义文案</button>
              </div>
              <span class="hint">自动按 VIP ÷ 免费计算并四舍五入保留一位小数</span>
            </div>
            <div class="field full">
              <label>客户端展示倍数（{{ form.benefitMultiplierMode === 'auto' ? '自动计算' : '自定义文案' }}）</label>
              <div class="quota-preview">
                <strong v-if="form.benefitMultiplierMode === 'auto'" class="num">{{ multiplierText }}</strong>
                <el-input
                  v-else
                  v-model="form.benefitMultiplierText"
                  maxlength="40"
                  show-word-limit
                  placeholder="例如：每日用量充足，畅享全部权益"
                />
                <span v-if="form.benefitMultiplierMode === 'auto'" class="pill blue">{{ form.vipDailyLimit }} ÷ {{ form.freeDailyLimit }} · 保留 1 位小数</span>
              </div>
              <span class="hint">不暴露具体次数；自定义文案最多 40 字且不能包含「数字 + 次」</span>
            </div>
            <div class="field full">
              <label>客户端 VIP 权益文案</label>
              <div class="quota-preview">
                <span>{{ benefitTextPreview }}</span>
                <span class="pill">不含具体次数</span>
              </div>
              <span class="hint">展示在客户端 VIP 权益与开通页，保存前服务端会再次校验</span>
            </div>
            <div class="field full">
              <label>云空间</label>
              <div class="quota-preview">
                <span>免费 {{ storageText(props?.baseQuota || 314572800) }}</span>
                <span class="text-muted">·</span>
                <span>月卡 / 季卡 {{ planStorageText(props?.monthlyStorageBytes || 1073741824) }}</span>
                <span class="text-muted">·</span>
                <span>年卡 {{ planStorageText(props?.yearlyStorageBytes || 2147483648) }}</span>
                <span class="pill" style="margin-left: auto">1024 进制</span>
              </div>
              <span class="hint">基础配额 300 MB（314,572,800 字节）；按 1024 进制换算，1 GB = 1024 MB；VIP 额度在「VIP 套餐」配置，到期当天立即恢复 300 MB</span>
            </div>
          </div>

          <div class="preview-badge" style="margin-top: 12px">
            <el-icon style="color: var(--warning)"><Warning /></el-icon>
            <div class="grow note">
              到期当天 AI 次数立刻切回免费额度（按当日统一计数判断），不等到次日 00:00；修改免费次数不影响已生效会员的权益快照，修改 VIP 默认次数会同步未单独覆盖的套餐与存量会员。
            </div>
          </div>

          <div class="quota-foot">
            <span class="note grow">上次修改：{{ props?.updated ? timeText(props.updated) : '—' }}{{ props?.updatedBy ? ' · ' + props.updatedBy : '' }}</span>
            <el-button :disabled="saving" @click="restoreDefaults">恢复默认</el-button>
            <el-button type="primary" :loading="saving" @click="save">保存设置</el-button>
          </div>
        </div>
      </div>

      <div class="col quota-side">
        <div class="card">
          <div class="card-head">
            <h3>客户端展示预览</h3>
            <span class="right"><span class="pill">不含具体次数</span></span>
          </div>
          <div class="card-body" style="display: flex; flex-direction: column; gap: 8px">
            <div class="preview-benefit">
              <div class="row">
                <b style="font-size: 12.5px">免费账号</b>
                <span class="pill" style="margin-left: auto">当前</span>
              </div>
              <div style="margin-top: 4px">
                <div class="line"><el-icon><Cloudy /></el-icon>云空间 300 MB<em>明确显示</em></div>
                <div class="line"><el-icon><MagicStick /></el-icon>海豹 AI 每日基础使用量<em>不展示次数</em></div>
              </div>
            </div>
            <div class="preview-benefit vip">
              <div class="row">
                <b style="font-size: 12.5px; color: var(--gold-ink)">VIP 会员</b>
                <span class="vip-badge" style="margin-left: auto"><el-icon><Trophy /></el-icon>VIP 尊贵名牌</span>
              </div>
              <div style="margin-top: 4px">
                <div class="line"><el-icon><Cloudy /></el-icon>云空间 1024 MB / 2048 MB<em>明确显示</em></div>
                <div class="line"><el-icon><MagicStick /></el-icon>{{ benefitTextPreview }}</div>
                <div class="line"><el-icon><Trophy /></el-icon>VIP 尊贵名牌<em>到期当天摘除</em></div>
              </div>
            </div>
            <div class="warn-sample">
              <div class="row">
                <b style="font-size: 12px">接近上限时的回复框提示</b>
                <span class="pill orange" style="margin-left: auto; height: 18px; font-size: 10px">不显示次数</span>
              </div>
              <div class="bubble">今日可用额度即将耗尽，如需继续使用请开通 VIP 或切换自定义模型</div>
              <div class="note" style="font-size: 10.5px; margin-top: 5px">
                仅后台阈值触发，客户端只接收布尔标识；不含次数、剩余、进度条。
              </div>
            </div>
            <div class="note" style="font-size: 11px; line-height: 1.55">
              免费与 VIP 的具体次数不会出现在客户端任何位置；仅在触发阈值时显示固定小字。
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h3>生效规则</h3></div>
          <div class="card-body" style="padding-top: 6px">
            <div class="note" style="line-height: 1.72; font-size: 11.5px">
              · 免费与 VIP 次数须为正整数，且 VIP ≥ 免费。<br />
              · 告警阈值为非负整数，0 表示关闭；剩余可用 ≤ 阈值时仅下发布尔告警。<br />
              · 修改后清配额缓存，新请求立即按新值执行；VIP 权益文案不得包含具体次数。<br />
              · 到期当天立即回落 300 MB 与免费额度；超出 300 MB 数据最多保留 15 天，按回收站 → 历史版本 → 最久未修改文件清理。
            </div>
            <div class="quota-flags">
              <span class="pill" :class="props?.aiQuotaEnabled ? 'green' : 'gray'">AI 配额{{ props?.aiQuotaEnabled ? '开启' : '关闭' }}</span>
              <span class="pill" :class="props?.vipStorageEnabled ? 'green' : 'gray'">VIP 空间{{ props?.vipStorageEnabled ? '开启' : '关闭' }}</span>
              <span class="pill" :class="props?.vipPurgeEnabled ? 'green' : 'gray'">到期清理{{ props?.vipPurgeEnabled ? '开启' : '关闭' }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { fetchQuota, updateQuota } from '@/api/admin'
import { planStorageText, storageText, timeText } from '@/utils/format'
import type { QuotaSettings } from '@/types'

const loading = ref(false)
const saving = ref(false)
const props = ref<QuotaSettings | null>(null)

const form = ref<{
  thinkingEnabled: boolean
  thinkingLevel: string
  freeDailyLimit: number
  vipDailyLimit: number
  quotaWarnThreshold: number
  benefitMultiplierMode: string
  benefitMultiplierText: string
} | null>(null)

const multiplierText = computed(() => {
  const f = form.value
  if (!f) return ''
  const ratio = f.freeDailyLimit > 0 ? Math.round((f.vipDailyLimit * 10) / f.freeDailyLimit) / 10 : 0
  return '约为免费的 ' + ratio.toFixed(1) + ' 倍'
})

const benefitTextPreview = computed(() => {
  const f = form.value
  if (!f) return ''
  if (f.benefitMultiplierMode === 'custom' && f.benefitMultiplierText.trim()) return f.benefitMultiplierText.trim()
  return '每日海豹 AI 使用量' + multiplierText.value
})

function fill(data: QuotaSettings) {
  props.value = data
  form.value = {
    thinkingEnabled: !!data.thinkingEnabled,
    thinkingLevel: data.thinkingLevel || 'medium',
    freeDailyLimit: Number(data.freeDailyLimit ?? 30),
    vipDailyLimit: Number(data.vipDailyLimit ?? 500),
    quotaWarnThreshold: Number(data.quotaWarnThreshold ?? 20),
    benefitMultiplierMode: data.benefitMultiplierMode === 'custom' ? 'custom' : 'auto',
    benefitMultiplierText: data.benefitMultiplierText || ''
  }
}

async function load() {
  loading.value = true
  try {
    fill(await fetchQuota())
  } catch {
    // 错误提示已由拦截器处理
  } finally {
    loading.value = false
  }
}

function restoreDefaults() {
  if (!form.value) return
  form.value.freeDailyLimit = 30
  form.value.vipDailyLimit = 500
  form.value.quotaWarnThreshold = 20
  form.value.benefitMultiplierMode = 'auto'
  form.value.benefitMultiplierText = ''
  ElMessage.info('已恢复默认值，点击「保存设置」后生效')
}

async function save() {
  const f = form.value
  if (!f) return
  if (!Number.isInteger(f.freeDailyLimit) || f.freeDailyLimit <= 0) return ElMessage.warning('免费每日次数须为正整数')
  if (!Number.isInteger(f.vipDailyLimit) || f.vipDailyLimit <= 0) return ElMessage.warning('VIP 每日次数须为正整数')
  if (f.vipDailyLimit < f.freeDailyLimit) return ElMessage.warning('VIP 每日次数不得低于免费次数')
  if (!Number.isInteger(f.quotaWarnThreshold) || f.quotaWarnThreshold < 0) return ElMessage.warning('告警阈值须为非负整数')
  const custom = f.benefitMultiplierText.trim()
  if (f.benefitMultiplierMode === 'custom' && !custom) return ElMessage.warning('自定义倍数文案不能为空')
  if (custom.length > 40) return ElMessage.warning('倍数文案不能超过 40 字')
  if (custom && /\d+\s*次/.test(custom)) return ElMessage.warning('客户端权益文案不能包含具体次数')
  saving.value = true
  try {
    fill(await updateQuota({ ...f, benefitMultiplierText: custom }))
    ElMessage.success('额度与权益已保存并立即生效')
  } catch {
    // 错误提示已由拦截器处理
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<style scoped lang="scss">
.quota-preview {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-height: 36px;
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface);
  font-size: 13px;
}

.quota-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--rule);
}

.quota-side {
  width: 334px;
  flex: none;
}

.preview-benefit .line em {
  margin-left: auto;
  font-style: normal;
  color: var(--text-3);
  font-size: 11px;
  white-space: nowrap;
}

.preview-benefit.vip .line em { color: var(--gold-muted); }

.quota-flags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}

@media (max-width: 1180px) {
  .quota-side { width: 100%; }
}
</style>

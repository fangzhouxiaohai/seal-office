<template>
  <div class="page-container">
    <div class="page-head">
      <div>
        <h1>VIP 套餐</h1>
        <p>维护会员套餐价格、周期与权益；修改仅影响之后新购或续费的订单</p>
      </div>
      <div class="actions">
        <el-button :loading="loading" @click="load">刷新</el-button>
        <el-button type="primary" @click="openCreate">
          <el-icon><Plus /></el-icon>新建套餐
        </el-button>
      </div>
    </div>

    <div class="alert-strip blue">
      <el-icon><CircleCheck /></el-icon>
      <span>{{ summaryText }}免费账号 300 MB 云空间；具体 AI 次数仅后台可见，客户端只显示倍数文案，可在「额度与权益」调整；到期当天立即恢复 300 MB 与免费额度并摘除名牌，超出部分最多保留 15 天。</span>
    </div>

    <div v-if="loading && !plans.length" class="card card-body"><el-skeleton :rows="6" animated /></div>

    <template v-else>
      <div class="grid-3">
        <div
          v-for="plan in plans"
          :key="plan.id"
          class="plan-card"
          :class="{ featured: plan.code === 'yearly' }"
        >
          <span class="plan-tag" :class="plan.enabled ? 'pill green' : 'pill'">
            <span v-if="plan.enabled" class="dot"></span>{{ plan.enabled ? '已启用' : '已停用' }}
          </span>
          <h3>
            <el-icon v-if="plan.code === 'yearly'" style="color: #c98a12"><Trophy /></el-icon>
            {{ plan.name }}
          </h3>
          <div class="plan-desc">
            {{ plan.durationMonths === 1 ? '适合短期体验与临时协作' : plan.durationMonths === 3 ? '连续三个月，适合项目周期' : plan.code === 'yearly' ? '全年使用，2048 MB 云空间与年卡名牌' : plan.durationMonths + ' 个自然月' }}
          </div>
          <div class="price">
            <span class="cur">¥</span><b>{{ yuan(plan.priceCents) }}</b><span>/ {{ plan.durationMonths }} 个月</span>
          </div>
          <div class="plan-lines">
            <div class="plan-line" :style="plan.code === 'yearly' ? 'color: var(--gold-ink)' : ''">
              <el-icon><Cloudy /></el-icon>云空间 {{ planStorageText(plan.storageBytes) }}
            </div>
            <div class="plan-line" :style="plan.code === 'yearly' ? 'color: var(--gold-ink)' : ''">
              <el-icon><MagicStick /></el-icon>{{ plan.benefitAiText }}
            </div>
            <div class="plan-line" :style="plan.code === 'yearly' ? 'color: var(--gold-ink)' : ''">
              <el-icon><Trophy /></el-icon>{{ plan.badgeName }}
            </div>
            <div class="plan-line" :style="plan.code === 'yearly' ? 'color: var(--gold-ink)' : ''">
              <el-icon><Refresh /></el-icon>到期当天恢复 300 MB · 超出部分保留 15 天
            </div>
          </div>
          <div class="plan-foot">
            <el-button style="flex: 1" @click="openEdit(plan)">
              <el-icon><Edit /></el-icon>编辑套餐
            </el-button>
            <el-button @click="toggle(plan)">{{ plan.enabled ? '停用' : '启用' }}</el-button>
            <el-button v-if="!plan.enabled" text type="danger" @click="remove(plan)">删除</el-button>
          </div>
        </div>
        <div v-if="!plans.length" class="card card-body" style="text-align: center; color: var(--text-3)">
          暂无套餐，点击右上角「新建套餐」创建
        </div>
      </div>

      <div class="split" style="margin-top: 14px">
        <div class="card grow">
          <div class="card-head">
            <h3>权益规则</h3>
            <span class="sub">与客户端和云端配额保持一致</span>
            <span class="right"><span class="pill blue">自动生效</span></span>
          </div>
          <div class="card-body rules-grid">
            <div>
              <div class="row" style="gap: 7px">
                <span class="s-ic s-blue"><el-icon><User /></el-icon></span>
                <b style="font-size: 13px">免费账号</b>
              </div>
              <div class="note rule-text">云空间 300 MB（客户端明确显示已用 / 总额）<br />海豹 AI 免费次数不展示，仅接近上限时回复框小字提示</div>
            </div>
            <div>
              <div class="row" style="gap: 7px">
                <span class="s-ic s-gold"><el-icon><Trophy /></el-icon></span>
                <b style="font-size: 13px">VIP 有效期</b>
              </div>
              <div class="note rule-text">月卡 / 季卡 1024 MB · 年卡 2048 MB · {{ benefitText }}<br />显示 VIP 尊贵名牌，到期当天立即摘除并恢复 300 MB</div>
            </div>
            <div>
              <div class="row" style="gap: 7px">
                <span class="s-ic s-orange"><el-icon><Clock /></el-icon></span>
                <b style="font-size: 13px">到期宽限</b>
              </div>
              <div class="note rule-text">到期当天立即恢复 300 MB 与免费 AI 额度<br />超出 300 MB 的数据最多保留 15 天，期间只读；未续费按 回收站 → 历史版本 → 最久未修改文件 清理</div>
            </div>
            <div>
              <div class="row" style="gap: 7px">
                <span class="s-ic s-violet"><el-icon><MagicStick /></el-icon></span>
                <b style="font-size: 13px">海豹 AI 额度</b>
              </div>
              <div class="note rule-text">免费与 VIP 每日次数仅后台可见，可在「额度与权益」配置<br />客户端不显示具体次数；自定义模型不经过服务端额度</div>
            </div>
          </div>
        </div>
        <div class="card plan-status-card">
          <div class="card-head">
            <h3>套餐状态</h3>
            <span class="right"><span class="note">{{ plans.length }} 个套餐</span></span>
          </div>
          <div class="card-body" style="padding-top: 8px">
            <div class="plan-edit-row">
              <span class="lab">已启用</span><b class="num">{{ enabledPlans.length }}</b>
              <span class="note" style="margin-left: auto">{{ enabledPlans.map((p) => p.name).join(' / ') || '未启用' }}</span>
            </div>
            <div class="plan-edit-row">
              <span class="lab">已停用</span><b class="num">{{ plans.length - enabledPlans.length }}</b>
              <span class="note" style="margin-left: auto">停用后不可新购</span>
            </div>
            <div class="plan-edit-row">
              <span class="lab">推荐套餐</span><span class="note">年卡（2048 MB）</span>
              <span class="note" style="margin-left: auto">按自然月对齐</span>
            </div>
            <div class="plan-edit-row">
              <span class="lab">最近修改</span><span class="note">{{ lastUpdated ? timeText(lastUpdated) : '—' }}</span>
            </div>
          </div>
        </div>
      </div>
    </template>

    <el-dialog
      v-model="dialogVisible"
      :title="editing ? '编辑套餐 · ' + form.name : '新建套餐'"
      width="680px"
      destroy-on-close
      align-center
    >
      <div class="dialog-tip">
        {{ editing ? '保存后仅影响新购与续费订单，存量会员按订单权益快照继续生效。' : '新建套餐默认启用，可按需调整；保存后立即在客户端展示。' }}
      </div>
      <div class="form-grid" style="margin-top: 12px">
        <div class="field">
          <label>套餐名称</label>
          <el-input v-model="form.name" maxlength="60" placeholder="例如：VIP 月卡" />
        </div>
        <div class="field">
          <label>套餐编码</label>
          <el-input v-model="form.code" :disabled="!!editing" maxlength="32" placeholder="2-32 位小写字母、数字、横线" />
          <span class="hint">新建后不可修改；用于订单与会员引用</span>
        </div>
        <div class="field">
          <label>售价（元）</label>
          <el-input-number v-model="form.priceYuan" :min="0" :max="99999" :precision="2" :step="1" controls-position="right" style="width: 100%" />
          <span class="hint">按分存储为 {{ Math.round((form.priceYuan || 0) * 100) }}，客户端展示元</span>
        </div>
        <div class="field">
          <label>周期（自然月）</label>
          <el-input-number v-model="form.durationMonths" :min="1" :max="120" :step="1" controls-position="right" style="width: 100%" />
          <span class="hint">按自然月对齐，月底溢出取当月最后一天</span>
        </div>
        <div class="field">
          <label>云空间</label>
          <el-select v-model="form.storageGb" style="width: 100%">
            <el-option v-for="g in [1, 2, 5, 10, 20, 50, 100]" :key="g" :label="g * 1024 + ' MB'" :value="g" />
          </el-select>
          <span class="hint">{{ gbToBytes(form.storageGb).toLocaleString() }} 字节；到期当天立即回落 300 MB</span>
        </div>
        <div class="field">
          <label>每日海豹 AI 上限（后台）</label>
          <el-input-number v-model="form.dailyAiLimit" :min="1" :max="1000000" :step="1" controls-position="right" style="width: 100%" />
          <span class="hint">客户端不显示次数，只展示倍数文案；东八区 00:00 重置</span>
        </div>
        <div class="field full">
          <label>客户端权益文案（可选）</label>
          <el-input v-model="form.benefitAiText" maxlength="40" show-word-limit placeholder="留空则按全局倍数自动生成" />
          <span class="hint">留空时按「额度与权益」的自动/自定义文案生成；不得包含具体次数</span>
        </div>
        <div class="field">
          <label>VIP 尊贵名牌</label>
          <el-input v-model="form.badgeName" maxlength="60" placeholder="VIP 尊贵名牌" />
        </div>
        <div class="field">
          <label>名牌样式</label>
          <el-select v-model="form.badgeStyle" style="width: 100%">
            <el-option label="金色（gold）" value="gold" />
            <el-option label="年卡金（gold-plus）" value="gold-plus" />
          </el-select>
        </div>
        <div class="field">
          <label>名牌预览</label>
          <div class="row" style="height: 34px">
            <span class="vip-badge lg"><el-icon><Trophy /></el-icon>{{ form.badgeName || 'VIP 尊贵名牌' }}</span>
          </div>
        </div>
        <div class="field">
          <label>排序</label>
          <el-input-number v-model="form.sort" :min="0" :max="9999" :step="1" controls-position="right" style="width: 100%" />
        </div>
        <div class="field full">
          <label>启用状态</label>
          <div class="row" style="height: 34px; gap: 10px">
            <el-switch v-model="form.enabled" />
            <span class="note">{{ form.enabled ? '启用该套餐，允许在客户端展示与购买' : '停用后不可新购，仍可查看与处理存量订单' }}</span>
          </div>
        </div>
      </div>

      <div class="preview-badge" style="margin-top: 12px">
        <el-icon style="color: var(--warning)"><Warning /></el-icon>
        <div class="grow" style="font-size: 12px; line-height: 1.6">
          <b>到期规则保持不变</b>
          <div class="note">到期当天立即恢复 300 MB 云空间、AI 次数切回免费额度并摘除名牌；超出 300 MB 的数据进入 15 天宽限期，只读并提示用户；未续费则按顺序清理超出部分且无法恢复。</div>
        </div>
      </div>

      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="save">保存套餐</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  createVipPlan,
  deleteVipPlan,
  fetchVipPlans,
  toggleVipPlan,
  updateVipPlan
} from '@/api/admin'
import { planStorageText, timeText } from '@/utils/format'
import type { VipPlan } from '@/types'

const GB = 1073741824
const gbToBytes = (gb: number) => Math.round((Number(gb) || 0) * GB)

const loading = ref(false)
const saving = ref(false)
const plans = ref<VipPlan[]>([])
const benefitText = ref('每日海豹 AI 使用量约为免费的 16.7 倍')

const dialogVisible = ref(false)
const editing = ref<VipPlan | null>(null)
const form = reactive({
  name: '',
  code: '',
  priceYuan: 39,
  durationMonths: 1,
  storageGb: 1,
  dailyAiLimit: 500,
  benefitAiText: '',
  badgeName: 'VIP 尊贵名牌',
  badgeStyle: 'gold',
  enabled: true,
  sort: 10
})

const enabledPlans = computed(() => plans.value.filter((p) => p.enabled))
const lastUpdated = computed(() => Math.max(0, ...plans.value.map((p) => Number(p.updated || 0))))
const summaryText = computed(() => {
  const enabled = enabledPlans.value
  if (!enabled.length) return '当前没有启用中的套餐。'
  return (
    '当前生效：' +
    enabled
      .map((p) => p.name + ' ¥' + yuan(p.priceCents) + ' / ' + p.durationMonths + ' 个自然月')
      .join(' · ') +
    '。'
  )
})

function yuan(cents: number) {
  const v = (Number(cents) || 0) / 100
  return Number.isInteger(v) ? String(v) : v.toFixed(2)
}

async function load() {
  loading.value = true
  try {
    const res = await fetchVipPlans()
    plans.value = res.items || []
    if (res.benefitText) benefitText.value = res.benefitText
  } catch {
    // 错误提示已由拦截器处理
  } finally {
    loading.value = false
  }
}

function resetForm(plan?: VipPlan) {
  if (plan) {
    form.name = plan.name
    form.code = plan.code
    form.priceYuan = plan.priceCents / 100
    form.durationMonths = plan.durationMonths
    form.storageGb = Math.max(1, Math.round(plan.storageBytes / GB))
    form.dailyAiLimit = plan.dailyAiLimit
    // 与全局自动文案一致时视为未单独覆盖，保存后继续跟随全局倍数
    form.benefitAiText = plan.benefitAiText === benefitText.value ? '' : plan.benefitAiText || ''
    form.badgeName = plan.badgeName || 'VIP 尊贵名牌'
    form.badgeStyle = plan.badgeStyle || 'gold'
    form.enabled = plan.enabled
    form.sort = plan.sort
  } else {
    form.name = 'VIP 月卡'
    form.code = ''
    form.priceYuan = 39
    form.durationMonths = 1
    form.storageGb = 1
    form.dailyAiLimit = 500
    form.benefitAiText = ''
    form.badgeName = 'VIP 尊贵名牌'
    form.badgeStyle = 'gold'
    form.enabled = true
    form.sort = plans.value.length + 1
  }
}

function openCreate() {
  editing.value = null
  resetForm()
  dialogVisible.value = true
}

function openEdit(plan: VipPlan) {
  editing.value = plan
  resetForm(plan)
  dialogVisible.value = true
}

async function save() {
  const name = form.name.trim()
  if (!name) return ElMessage.warning('请填写套餐名称')
  if (!editing.value && !/^[a-z0-9_-]{2,32}$/.test(form.code.trim())) {
    return ElMessage.warning('套餐编码须为 2-32 位小写字母、数字、横线或下划线')
  }
  const text = form.benefitAiText.trim()
  if (text.length > 40) return ElMessage.warning('权益文案不能超过 40 字')
  if (text && /\d+\s*次/.test(text)) return ElMessage.warning('客户端权益文案不能包含具体次数')
  const payload = {
    name,
    code: form.code.trim(),
    priceCents: Math.round((Number(form.priceYuan) || 0) * 100),
    durationMonths: Number(form.durationMonths),
    storageBytes: gbToBytes(form.storageGb),
    dailyAiLimit: Number(form.dailyAiLimit),
    benefitAiText: text,
    badgeName: form.badgeName.trim() || 'VIP 尊贵名牌',
    badgeStyle: form.badgeStyle,
    enabled: form.enabled,
    sort: Number(form.sort)
  }
  saving.value = true
  try {
    if (editing.value) {
      await updateVipPlan(editing.value.id, payload)
      ElMessage.success('套餐已更新')
    } else {
      await createVipPlan(payload)
      ElMessage.success('套餐已创建')
    }
    dialogVisible.value = false
    await load()
  } catch {
    // 错误提示已由拦截器处理
  } finally {
    saving.value = false
  }
}

async function toggle(plan: VipPlan) {
  try {
    await toggleVipPlan(plan.id, !plan.enabled)
    ElMessage.success(plan.enabled ? '套餐已停用' : '套餐已启用')
    await load()
  } catch {
    // 错误提示已由拦截器处理
  }
}

async function remove(plan: VipPlan) {
  try {
    await ElMessageBox.confirm(
      '确定删除套餐「' + plan.name + '」？已有会员或订单引用的套餐不能删除，只能停用。',
      '删除套餐',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  try {
    await deleteVipPlan(plan.id)
    ElMessage.success('套餐已删除')
    await load()
  } catch {
    // 包冲突等错误提示已由拦截器处理
  }
}

onMounted(load)
</script>

<style scoped lang="scss">
.rules-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px 22px;
}

.rule-text {
  margin-top: 7px;
  line-height: 1.75;
}

.plan-status-card {
  width: 330px;
  flex: none;
}

.dialog-tip {
  font-size: 12.5px;
  color: var(--text-3);
  line-height: 1.6;
}

@media (max-width: 1180px) {
  .plan-status-card { width: 100%; }
}

@media (max-width: 768px) {
  .rules-grid { grid-template-columns: 1fr; }
}
</style>

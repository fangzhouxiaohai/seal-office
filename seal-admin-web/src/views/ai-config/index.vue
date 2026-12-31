<template>
  <div class="page-container">
    <div class="page-head">
      <div>
        <h1>AI 配置</h1>
        <p>配置海豹 AI 的服务端默认模型；同一时间只启用一家模型商，也可全部关闭；每日次数、告警阈值与权益文案在「额度与权益」配置</p>
      </div>
      <div class="actions">
        <el-button @click="goUsage"><el-icon><DataLine /></el-icon>查看 AI 用量</el-button>
        <el-button type="primary" @click="openCreate"><el-icon><Plus /></el-icon>添加自定义模型商</el-button>
      </div>
    </div>

    <div v-if="loading && !providers.length" class="card card-body"><el-skeleton :rows="8" animated /></div>

    <template v-else>
      <div class="ai-hero">
        <span class="logo"><el-icon :size="20"><MagicStick /></el-icon></span>
        <div class="grow">
          <b>{{ activeProvider ? '当前启用：' + activeProvider.name + ' · 默认模型 ' + activeProvider.defaultModel : '当前未启用任何模型商' }}</b>
          <small v-if="activeProvider">
            {{ activeProvider.protocolLabel }} · {{ activeProvider.builtin ? '预置厂商' : '自定义模型商' }}
            · <span class="mono">{{ activeProvider.baseUrl || (activeProvider.code === 'seal' ? '官方托管（服务端环境变量）' : '未配置地址') }}</span>
            <template v-if="activeProvider.updated"> · 最近更新 {{ timeText(activeProvider.updated) }}{{ activeProvider.updatedBy ? ' · ' + activeProvider.updatedBy : '' }}</template>
          </small>
          <small v-else>海豹 AI 服务端能力已关闭，客户端将无法使用服务端默认模型；可在下方启用一家模型商。</small>
        </div>
        <div class="right">
          <span class="pill" :class="activeProvider ? 'green' : 'orange'">
            <span class="dot" :class="activeProvider ? '' : 'orange'"></span>{{ activeProvider ? '服务正常' : '全部关闭' }}
          </span>
          <span v-if="activeProvider" class="pill ai"><el-icon><Lightning /></el-icon>默认模型</span>
          <el-button v-if="activeProvider" size="small" @click="openEdit(activeProvider)">
            <el-icon><Switch /></el-icon>编辑当前
          </el-button>
        </div>
      </div>

      <div class="card think-panel">
        <div class="t-info">
          <b>思考模式</b>
          <small>全局默认参数，由服务端注入海豹 AI 请求；客户端可选择跟随或调整</small>
        </div>
        <div class="think-knob">
          <div class="row" style="gap: 8px">
            <span class="note">默认开启</span>
            <el-switch v-model="settings.thinkingEnabled" />
          </div>
          <div class="seg">
            <button
              v-for="lv in thinkingLevels"
              :key="lv.value"
              type="button"
              :class="{ on: settings.thinkingLevel === lv.value }"
              @click="settings.thinkingLevel = lv.value"
            >
              {{ lv.label }}
            </button>
          </div>
          <el-button size="small" :loading="savingSettings" @click="saveThinking">
            <el-icon><Check /></el-icon>保存
          </el-button>
        </div>
      </div>

      <div class="row section-head">
        <div class="section-title" style="margin-bottom: 0">
          <el-icon style="color: #6a5cff"><MagicStick /></el-icon>预置模型厂商
          <small>{{ presetProviders.length }} 家（海豹 AI + 其余厂商）· 不可删除，可编辑凭据、模型与启停</small>
        </div>
        <div style="margin-left: auto">
          <el-button
            size="small"
            type="danger"
            plain
            :disabled="!activeProvider"
            :loading="closingAll"
            @click="closeAll"
          >
            <el-icon><Remove /></el-icon>全部关闭
          </el-button>
        </div>
      </div>

      <div class="provider-grid-3">
        <div
          v-for="p in presetProviders"
          :key="p.id"
          class="provider"
          :class="{ active: p.enabled }"
        >
          <span class="p-logo" :style="{ background: logoBg(p) }">{{ logoText(p) }}</span>
          <div class="p-body">
            <b>
              {{ p.name }}
              <span v-if="p.code === 'seal'" class="pill ai" style="height: 16px; font-size: 9.5px; padding: 0 5px">内置</span>
            </b>
            <small>{{ p.defaultModel || '未设置模型' }} · {{ hostLabel(p) }} · {{ p.hasApiKey ? 'key 已配置' : '待配置' }}</small>
          </div>
          <div class="p-meta">
            <span v-if="p.enabled" class="pill blue" style="height: 19px; font-size: 10px; padding: 0 6px">已启用</span>
            <el-button link type="primary" size="small" @click="openEdit(p)">编辑</el-button>
            <el-switch
              :model-value="p.enabled"
              :loading="togglingId === p.id"
              size="small"
              @change="(val) => toggleProvider(p, !!val)"
            />
          </div>
        </div>
      </div>

      <div class="row section-head" style="margin-top: 16px">
        <div class="section-title" style="margin-bottom: 0">
          <el-icon style="color: #0f766e"><Connection /></el-icon>自定义模型商
          <small>{{ customProviders.length }} 家 · 支持 OpenAI 兼容 / Anthropic / Gemini 原生协议</small>
        </div>
        <span class="pill" style="margin-left: auto">仅启用 1 家</span>
      </div>

      <div v-if="customProviders.length" class="provider-grid-3">
        <div
          v-for="p in customProviders"
          :key="p.id"
          class="provider"
          :class="{ active: p.enabled }"
        >
          <span class="p-logo" :style="{ background: logoBg(p) }">{{ logoText(p) }}</span>
          <div class="p-body">
            <b>{{ p.name }}</b>
            <small>{{ p.defaultModel || '未设置模型' }} · {{ hostLabel(p) }} · {{ p.hasApiKey ? 'key 已配置' : '未配置' }}</small>
          </div>
          <div class="p-meta">
            <span v-if="p.enabled" class="pill blue" style="height: 19px; font-size: 10px; padding: 0 6px">已启用</span>
            <el-button link type="primary" size="small" @click="openEdit(p)">编辑</el-button>
            <el-switch
              :model-value="p.enabled"
              :loading="togglingId === p.id"
              size="small"
              @change="(val) => toggleProvider(p, !!val)"
            />
          </div>
        </div>
      </div>
      <div v-else class="card card-body custom-empty">
        <span class="note">暂无自定义模型商，点击右上角「添加自定义模型商」接入 OpenAI 兼容网关或企业代理。</span>
      </div>

      <div class="card rule-card">
        <div class="row" style="gap: 11px; flex-wrap: wrap">
          <span class="p-logo" style="width: 30px; height: 30px; border-radius: 8px; display: grid; place-items: center; background: #0f766e; color: #fff; font-weight: 700; flex: none">自</span>
          <div class="grow">
            <b style="font-size: 12.5px">启用规则</b>
            <small style="display: block; font-size: 11px; color: var(--text-3); margin-top: 1px">
              同一时间只能启用一家模型商；启用时须已配置接口地址与 API Key，原启用厂商自动停用；停用后海豹 AI 立即不可用，客户端可使用自定义模型。
            </small>
          </div>
        </div>
      </div>
    </template>

    <!-- 添加 / 编辑模型商 -->
    <el-dialog
      v-model="dialogVisible"
      :title="editing ? '编辑模型商 · ' + form.name : '添加自定义模型商'"
      width="680px"
      destroy-on-close
      align-center
    >
      <div class="dialog-tip">
        {{ editing ? '密钥以 AES-256-GCM 加密落库，页面只显示脱敏标识；留空表示不修改。' : '适用于 OpenAI 兼容网关、企业代理或 Anthropic 协议服务；保存后默认停用，需在列表中启用。' }}
      </div>
      <div class="form-grid" style="margin-top: 12px">
        <div class="field">
          <label>显示名称</label>
          <el-input v-model="form.name" maxlength="60" placeholder="例如：本地 vLLM 网关" />
        </div>
        <div class="field">
          <label>模型商编码</label>
          <el-input v-model="form.code" :disabled="!!editing" maxlength="32" placeholder="2-32 位小写字母、数字、横线" />
          <span class="hint">{{ editing ? '编码不可修改' : '留空自动生成 custom- 前缀编码' }}</span>
        </div>
        <div class="field">
          <label>接口协议</label>
          <el-select v-model="form.protocol" style="width: 100%">
            <el-option label="OpenAI 兼容" value="openai" />
            <el-option label="Anthropic 原生" value="anthropic" />
            <el-option label="Gemini 原生" value="gemini" />
          </el-select>
        </div>
        <div class="field">
          <label>思考参数模式</label>
          <el-select v-model="form.thinkingParamMode" allow-create filterable style="width: 100%">
            <el-option label="reasoning_effort（OpenAI 风格）" value="reasoning_effort" />
            <el-option label="enable_thinking（通义/混元/星火等）" value="enable_thinking" />
            <el-option label="budget（Anthropic/Gemini 预算）" value="budget" />
          </el-select>
        </div>
        <div class="field full">
          <label>服务地址 Base URL</label>
          <el-input v-model="form.baseUrl" class="mono-input" placeholder="https://llm.example.com/v1" />
          <span class="hint">{{ editing && editing.code === 'seal' ? '留空时使用服务端环境变量 SEAL_AI_BASE_URL；海豹 AI 官方托管可不填' : '仅允许 HTTPS 公网地址；内网/环回地址仅开发测试环境允许' }}</span>
        </div>
        <div class="field full">
          <label>API Key</label>
          <el-input
            v-model="form.apiKey"
            type="password"
            show-password
            autocomplete="new-password"
            :placeholder="editing && editing.hasApiKey ? '已配置：' + editing.apiKeyMasked + '（留空不修改）' : '填写 API Key'"
          />
          <div class="row" style="gap: 10px; flex-wrap: wrap">
            <span class="hint">加密存储，不回显明文；保存时以 **** 开头的脱敏值会被忽略</span>
            <el-checkbox v-if="editing && editing.hasApiKey" v-model="form.clearApiKey" style="margin-left: auto">
              清除已保存的 Key
            </el-checkbox>
          </div>
        </div>
        <div class="field">
          <label>模型列表</label>
          <el-input v-model="form.modelsText" placeholder="用英文逗号分隔，最多 20 个" />
          <span class="hint">英文逗号 / 中文逗号均可，例如：Qwen3-32B, DeepSeek-V3.2</span>
        </div>
        <div class="field">
          <label>默认模型</label>
          <el-select v-model="form.defaultModel" filterable allow-create style="width: 100%" placeholder="选择默认模型">
            <el-option v-for="m in modelList" :key="m" :label="m" :value="m" />
          </el-select>
          <span class="hint">须在模型列表中；为空时取第一个模型</span>
        </div>
        <div class="field">
          <label>上下文长度（tokens）</label>
          <el-input-number v-model="form.contextTokens" :min="1000" :max="10000000" :step="1000" controls-position="right" style="width: 100%" />
        </div>
        <div class="field">
          <label>排序</label>
          <el-input-number v-model="form.sort" :min="0" :max="9999" :step="1" controls-position="right" style="width: 100%" />
        </div>
      </div>

      <div v-if="testResult" class="preview-badge test-result" :class="testResult.ok ? 'ok' : 'fail'">
        <el-icon :size="18"><CircleCheck v-if="testResult.ok" /><CircleClose v-else /></el-icon>
        <div class="grow">
          <b style="font-size: 12.5px">{{ testResult.ok ? '连通性测试通过' : '连通性测试未通过' }}{{ testResult.latencyMs != null ? ' · ' + testResult.latencyMs + 'ms' : '' }}</b>
          <div class="note" style="margin-top: 2px">{{ testResult.message }}</div>
        </div>
        <span class="pill" :class="testResult.ok ? 'green' : 'red'">{{ testResult.ok ? '正常' : '失败' }}</span>
      </div>

      <div class="preview-badge" style="margin-top: 12px">
        <el-icon style="color: var(--warning)"><Warning /></el-icon>
        <div class="grow note" style="font-size: 12px; line-height: 1.6">
          启用后：该模型商将作为「海豹 AI」的服务端默认后端，原启用厂商自动停用；使用海豹 AI 的客户端新会话会切换到新厂商，进行中的请求不中断。测试不会保存配置。
        </div>
      </div>

      <template #footer>
        <el-button v-if="editing && !editing.builtin" type="danger" text style="margin-right: auto" :disabled="saving" @click="removeProvider">删除</el-button>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button v-if="editing" :loading="testing" @click="runTest">
          <el-icon><Lightning /></el-icon>测试连接
        </el-button>
        <el-button type="primary" :loading="saving" @click="save">{{ editing ? '保存模型商' : '保存并停用' }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  createAiProvider,
  deleteAiProvider,
  fetchAiProviders,
  testAiProvider,
  toggleAiProvider,
  updateAiProvider,
  updateAiSettings
} from '@/api/admin'
import { timeText } from '@/utils/format'
import type { AiProvider, AiSettings } from '@/types'

const router = useRouter()
const loading = ref(false)
const providers = ref<AiProvider[]>([])
const settings = ref<AiSettings | null>(null)
const savingSettings = ref(false)
const togglingId = ref('')
const closingAll = ref(false)

const thinkingLevels = [
  { value: 'low', label: '低' },
  { value: 'medium', label: '中' },
  { value: 'high', label: '高' }
]

const dialogVisible = ref(false)
const editing = ref<AiProvider | null>(null)
const saving = ref(false)
const testing = ref(false)
const testResult = ref<{ ok: boolean; message?: string; latencyMs?: number } | null>(null)

const form = reactive({
  name: '',
  code: '',
  protocol: 'openai',
  baseUrl: '',
  apiKey: '',
  clearApiKey: false,
  modelsText: '',
  defaultModel: '',
  contextTokens: 128000,
  thinkingParamMode: 'reasoning_effort',
  sort: 100
})

const presetProviders = computed(() => providers.value.filter((p) => p.builtin))
const customProviders = computed(() => providers.value.filter((p) => !p.builtin))
const activeProvider = computed(() => providers.value.find((p) => p.enabled) || null)
const modelList = computed(() =>
  form.modelsText
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean)
)

const LOGOS: Record<string, [string, string]> = {
  seal: ['linear-gradient(135deg,#6a5cff,#2d9bff)', '海'],
  openai: ['#10a37f', 'OA'],
  anthropic: ['#d97757', 'AC'],
  gemini: ['#4285f4', 'G'],
  xai: ['#111827', 'x'],
  mistral: ['#ff6b2c', 'M'],
  cohere: ['#39594d', 'C'],
  perplexity: ['#20808d', 'P'],
  deepseek: ['#4d6bfe', 'DS'],
  qwen: ['#615ced', '通'],
  zhipu: ['#4458c9', '智'],
  doubao: ['#2b6cf6', '豆'],
  kimi: ['#111827', 'K'],
  hunyuan: ['#0052d9', '混'],
  ernie: ['#2932e1', '文'],
  minimax: ['#e8467c', 'MM'],
  spark: ['#1677ff', '讯']
}

function logoBg(p: AiProvider) {
  return LOGOS[p.code]?.[0] || '#0f766e'
}
function logoText(p: AiProvider) {
  return LOGOS[p.code]?.[1] || (p.name || '自').slice(0, 1)
}

function hostLabel(p: AiProvider) {
  if (!p.baseUrl) return p.code === 'seal' ? '官方托管' : '未配置地址'
  try {
    return new URL(p.baseUrl).host
  } catch {
    return p.baseUrl.replace(/^https?:\/\//, '').split('/')[0]
  }
}

function protocolLabel(protocol: string) {
  return { openai: 'OpenAI 兼容', anthropic: 'Anthropic 协议', gemini: 'Gemini 协议' }[protocol] || protocol
}

async function load() {
  loading.value = true
  try {
    const res = await fetchAiProviders()
    providers.value = (res.items || []).map((p) => ({ ...p, protocolLabel: protocolLabel(p.protocol) } as any))
    settings.value = res.settings
  } catch {
    // 错误提示已由拦截器处理
  } finally {
    loading.value = false
  }
}

function goUsage() {
  router.push({ name: 'ai-usage' }).catch(() => {})
}

async function saveThinking() {
  if (!settings.value) return
  savingSettings.value = true
  try {
    settings.value = await updateAiSettings({
      thinkingEnabled: settings.value.thinkingEnabled,
      thinkingLevel: settings.value.thinkingLevel
    })
    ElMessage.success('思考模式已保存')
  } catch {
    // 错误提示已由拦截器处理
  } finally {
    savingSettings.value = false
  }
}

function resetForm(p?: AiProvider) {
  testResult.value = null
  if (p) {
    form.name = p.name
    form.code = p.code
    form.protocol = p.protocol
    form.baseUrl = p.baseUrl || ''
    form.apiKey = ''
    form.clearApiKey = false
    form.modelsText = (p.models || []).join(', ')
    form.defaultModel = p.defaultModel || ''
    form.contextTokens = p.contextTokens || 128000
    form.thinkingParamMode = p.thinkingParamMode || 'reasoning_effort'
    form.sort = p.sort ?? 100
  } else {
    form.name = ''
    form.code = ''
    form.protocol = 'openai'
    form.baseUrl = ''
    form.apiKey = ''
    form.clearApiKey = false
    form.modelsText = ''
    form.defaultModel = ''
    form.contextTokens = 128000
    form.thinkingParamMode = 'reasoning_effort'
    form.sort = 100
  }
}

function openCreate() {
  editing.value = null
  resetForm()
  dialogVisible.value = true
}

function openEdit(p: AiProvider) {
  editing.value = p
  resetForm(p)
  dialogVisible.value = true
}

async function save() {
  const name = form.name.trim()
  if (!name) return ElMessage.warning('请填写模型商名称')
  const code = form.code.trim()
  if (!editing.value && code && !/^[a-z0-9_-]{2,32}$/.test(code)) {
    return ElMessage.warning('模型商编码须为 2-32 位小写字母、数字、横线或下划线')
  }
  const models = modelList.value
  if (!models.length) return ElMessage.warning('请至少填写一个模型名称')
  if (models.length > 20) return ElMessage.warning('模型列表最多 20 个')
  if (models.some((m) => m.length > 80)) return ElMessage.warning('单个模型名称不能超过 80 字')
  const defaultModel = form.defaultModel.trim() || models[0]
  if (!models.includes(defaultModel)) return ElMessage.warning('默认模型须在模型列表中')
  const baseUrl = form.baseUrl.trim()
  if (baseUrl && !/^https?:\/\/[^\s/]+/i.test(baseUrl)) return ElMessage.warning('服务地址须为 http(s) 开头的完整地址')
  if (!editing.value && !baseUrl) return ElMessage.warning('请填写服务地址 Base URL')
  const apiKey = form.apiKey.trim()
  if (apiKey.startsWith('****')) return ElMessage.warning('请填写完整 API Key，不要粘贴脱敏值')

  const payload: Record<string, unknown> = {
    name,
    protocol: form.protocol,
    baseUrl,
    models,
    defaultModel,
    contextTokens: Number(form.contextTokens),
    thinkingParamMode: form.thinkingParamMode,
    sort: Number(form.sort)
  }
  if (!editing.value) payload.code = code
  if (apiKey) payload.apiKey = apiKey
  if (editing.value && form.clearApiKey) payload.clearApiKey = true

  saving.value = true
  try {
    if (editing.value) {
      await updateAiProvider(editing.value.id, payload)
      ElMessage.success('模型商已更新')
    } else {
      await createAiProvider(payload)
      ElMessage.success('模型商已添加并保持停用，请按需启用')
    }
    dialogVisible.value = false
    await load()
  } catch {
    // 错误提示已由拦截器处理
  } finally {
    saving.value = false
  }
}

async function runTest() {
  if (!editing.value) return
  testing.value = true
  testResult.value = null
  try {
    const res = await testAiProvider(editing.value.id)
    testResult.value = res
    if (res.ok) ElMessage.success('连通性测试通过')
    else ElMessage.warning(res.message || '连通性测试未通过')
  } catch {
    // 错误提示已由拦截器处理
  } finally {
    testing.value = false
  }
}

async function toggleProvider(p: AiProvider, enabled: boolean) {
  togglingId.value = p.id
  try {
    if (enabled) {
      try {
        await ElMessageBox.confirm(
          '启用「' + p.name + '」后将自动停用当前启用的模型商，确定启用？',
          '启用模型商',
          { type: 'warning', confirmButtonText: '启用', cancelButtonText: '取消' }
        )
      } catch {
        await load()
        return
      }
    }
    await toggleAiProvider(p.id, enabled)
    ElMessage.success(enabled ? '已启用「' + p.name + '」，其他模型商已停用' : '已停用「' + p.name + '」')
    await load()
  } catch {
    await load().catch(() => {})
  } finally {
    togglingId.value = ''
  }
}

async function closeAll() {
  const enabled = providers.value.filter((p) => p.enabled)
  if (!enabled.length) return
  try {
    await ElMessageBox.confirm(
      '全部关闭后海豹 AI 服务端能力不可用，客户端只能使用自定义模型。确定关闭全部模型商？',
      '全部关闭',
      { type: 'warning', confirmButtonText: '全部关闭', cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  closingAll.value = true
  try {
    for (const p of enabled) {
      await toggleAiProvider(p.id, false)
    }
    ElMessage.success('已关闭全部模型商')
    await load()
  } catch {
    await load().catch(() => {})
  } finally {
    closingAll.value = false
  }
}

async function removeProvider() {
  if (!editing.value) return
  const p = editing.value
  try {
    await ElMessageBox.confirm('确定删除自定义模型商「' + p.name + '」？删除后关联配置不可恢复。', '删除模型商', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消'
    })
  } catch {
    return
  }
  try {
    await deleteAiProvider(p.id)
    ElMessage.success('模型商已删除')
    dialogVisible.value = false
    await load()
  } catch {
    // 错误提示已由拦截器处理
  }
}

onMounted(load)
</script>

<style scoped lang="scss">
.section-head {
  margin: 4px 0 10px;
  flex-wrap: wrap;
  gap: 8px;

  .section-title { margin-bottom: 0; flex-wrap: wrap; }
}

.provider {
  .p-body {
    flex: 1;
    min-width: 0;
  }
}

.custom-empty {
  text-align: center;
  padding: 20px;
}

.rule-card {
  padding: 9px 12px;
  margin-top: 14px;
}

.dialog-tip {
  font-size: 12.5px;
  color: var(--text-3);
  line-height: 1.6;
}

.test-result {
  margin-top: 12px;

  &.ok {
    border-style: solid;
    border-color: var(--ok-line);
    background: var(--ok-bg);
    color: var(--ok-ink);
  }

  &.fail {
    border-style: solid;
    border-color: var(--fail-line);
    background: var(--fail-bg);
    color: var(--fail-ink);
  }
}

.mono-input :deep(input) {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
</style>

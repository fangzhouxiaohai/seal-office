<template>
  <div class="page-container">
    <div class="page-head">
      <div>
        <h1>支付配置</h1>
        <p>微信支付与支付宝官方接口已接入，默认未配置、未启用；填入商户资料并通过测试后按需启用</p>
      </div>
      <div class="actions">
        <el-button :loading="loading" @click="refresh"><el-icon><Refresh /></el-icon>刷新</el-button>
      </div>
    </div>

    <div class="alert-strip blue">
      <el-icon><CircleCheck /></el-icon>
      <span>
        支付配置默认留空，由管理员自行填写；回调地址已按当前服务地址预填（只读）。只启用微信时客户端只显示微信支付，全部关闭时不展示在线支付；密钥加密保存、只写不读。
        <template v-if="state && !state.payEnabled">当前在线支付总开关（seal.pay-enabled）已关闭，启用渠道也不会对客户端展示。</template>
      </span>
    </div>

    <div v-if="loading && !state" class="card card-body"><el-skeleton :rows="8" animated /></div>

    <template v-else-if="state">
      <div class="grid-2">
        <div v-for="ch in state.channels" :key="ch.channel" class="card pay-card">
          <div class="card-head" style="padding: 13px 16px 0; align-items: center; flex-wrap: wrap; gap: 8px">
            <span class="p-logo" :style="{ background: ch.channel === 'wechat' ? '#07c160' : '#1677ff' }">
              {{ ch.channel === 'wechat' ? '微' : '支' }}
            </span>
            <div class="grow">
              <div class="row" style="gap: 7px; flex-wrap: wrap">
                <b style="font-size: 14px">{{ ch.name }}</b>
                <span class="pill" :class="statusPill(ch)"><span class="dot" :class="statusDot(ch)"></span>{{ statusText(ch) }}</span>
                <span class="pill">{{ ch.channel === 'wechat' ? 'APIv3 直连' : '官方开放平台' }}</span>
              </div>
              <div class="note" style="margin-top: 2px">
                {{ ch.configured ? (ch.lastTestOk ? '配置已保存并测试通过' : '配置已保存 · 尚未通过测试') : '配置留空 · 填入商户资料并通过测试后启用' }}
              </div>
            </div>
            <div class="right" style="margin-left: auto">
              <el-switch
                :model-value="ch.enabled"
                :loading="busyChannel === ch.channel"
                :disabled="!ch.enabled && (!ch.configured || !ch.lastTestOk || !state.payEnabled)"
                @change="(val) => toggleChannel(ch, !!val)"
              />
            </div>
          </div>
          <div class="card-body" style="padding: 9px 16px 12px">
            <template v-if="ch.channel === 'wechat'">
              <div class="kv">
                <span class="k">AppID</span>
                <span :class="ch.fields.appId ? 'mono' : 'muted'">{{ ch.fields.appId || '未配置' }}</span>
                <span class="pill" :class="ch.fields.appId ? 'green' : 'orange'" style="margin-left: auto">…</span>
              </div>
              <div class="kv">
                <span class="k">商户号 MchID</span>
                <span :class="ch.fields.mchId ? 'mono' : 'muted'">{{ ch.fields.mchId || '未配置' }}</span>
                <span v-if="!ch.fields.mchId" class="pill orange" style="margin-left: auto">待填写</span>
              </div>
              <div class="kv">
                <span class="k">APIv3 密钥</span>
                <span :class="ch.fields.apiV3Key ? 'mono' : 'muted'">{{ ch.fields.apiV3Key || '未配置' }}</span>
                <span v-if="!ch.fields.apiV3Key" class="pill orange" style="margin-left: auto">待填写</span>
              </div>
              <div class="kv">
                <span class="k">商户证书序列号</span>
                <span :class="ch.fields.merchantSerialNo ? 'mono' : 'muted'">{{ ch.fields.merchantSerialNo || '未配置' }}</span>
                <span v-if="!ch.fields.merchantSerialNo" class="pill orange" style="margin-left: auto">待填写</span>
              </div>
              <div class="kv">
                <span class="k">私钥 / 平台证书</span>
                <span v-if="ch.fields.privateKey || ch.fields.platformCert" class="mono" style="font-size: 11.5px">
                  {{ ch.fields.privateKey || '未配置' }} / {{ ch.fields.platformCert || '未配置' }}
                </span>
                <span v-else class="muted">未配置</span>
                <span v-if="!ch.fields.privateKey || !ch.fields.platformCert" class="pill orange" style="margin-left: auto">待填写</span>
              </div>
            </template>
            <template v-else>
              <div class="kv">
                <span class="k">AppID</span>
                <span :class="ch.fields.appId ? 'mono' : 'muted'">{{ ch.fields.appId || '未配置' }}</span>
                <span v-if="!ch.fields.appId" class="pill orange" style="margin-left: auto">待填写</span>
              </div>
              <div class="kv">
                <span class="k">签名类型</span>
                <span>RSA2</span>
                <span class="pill green" style="margin-left: auto">固定</span>
              </div>
              <div class="kv">
                <span class="k">应用私钥</span>
                <span :class="ch.fields.privateKey ? 'mono' : 'muted'" style="font-size: 11.5px">{{ ch.fields.privateKey || '未配置' }}</span>
                <span v-if="!ch.fields.privateKey" class="pill orange" style="margin-left: auto">待填写</span>
              </div>
              <div class="kv">
                <span class="k">支付宝公钥 / 根证书</span>
                <span :class="ch.fields.alipayPublicKey ? 'mono' : 'muted'" style="font-size: 11.5px">{{ ch.fields.alipayPublicKey || '未配置' }}</span>
                <span v-if="!ch.fields.alipayPublicKey" class="pill orange" style="margin-left: auto">待填写</span>
              </div>
              <div class="kv">
                <span class="k">网关地址</span>
                <span class="mono muted" style="font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">{{ ch.fields.gateway || 'https://openapi.alipay.com/gateway.do' }}</span>
              </div>
            </template>
            <div class="kv">
              <span class="k">回调地址</span>
              <span class="mono muted notify-url" :title="ch.notifyUrl">{{ ch.notifyUrl }}</span>
              <span class="pill blue" style="margin-left: auto; flex: none">已预填</span>
            </div>
            <div class="kv" v-if="ch.lastTestAt">
              <span class="k">最近测试</span>
              <span class="note">{{ timeText(ch.lastTestAt) }} · {{ ch.lastTestOk ? '通过' : '未通过' }}</span>
              <span class="note" style="margin-left: auto">{{ ch.updatedBy || '' }}</span>
            </div>
            <div class="preview-badge" style="padding: 7px 10px; margin-top: 4px">
              <el-icon style="color: var(--warning)"><Warning /></el-icon>
              <div class="grow note" style="font-size: 11.5px; line-height: 1.5">{{ channelHint(ch) }}</div>
            </div>
            <div class="row" style="margin-top: 10px; gap: 8px; flex-wrap: wrap">
              <el-button size="small" type="primary" plain @click="openConfig(ch)">
                <el-icon><Key /></el-icon>填写配置
              </el-button>
              <el-button
                size="small"
                :loading="testingChannel === ch.channel"
                :disabled="!ch.configured || testingChannel === ch.channel"
                @click="runTest(ch)"
              >
                <el-icon><Lightning /></el-icon>{{ ch.channel === 'wechat' ? '测试连接' : '测试签名' }}
              </el-button>
              <el-button
                size="small"
                style="margin-left: auto"
                :type="ch.enabled ? 'danger' : 'primary'"
                :plain="ch.enabled"
                :loading="busyChannel === ch.channel"
                :disabled="!ch.enabled && (!ch.configured || !ch.lastTestOk || !state.payEnabled)"
                @click="toggleChannel(ch, !ch.enabled)"
              >
                {{ ch.enabled ? '停用渠道' : '启用渠道' }}
              </el-button>
            </div>
          </div>
        </div>
      </div>

      <div class="split" style="margin-top: 14px; align-items: stretch">
        <div class="card grow notify-card">
          <div class="card-head">
            <h3>最近支付回调</h3>
            <span class="sub">验签 · 金额校验 · 幂等入账</span>
            <span class="right"><span class="note">共 {{ logs.length }} 条</span></span>
          </div>
          <div class="card-body" style="padding-top: 8px">
            <div v-if="!logs.length" class="pay-empty">
              <span class="s-ic s-blue" style="width: 36px; height: 36px; border-radius: 10px"><el-icon><Wallet /></el-icon></span>
              <b style="font-size: 12.5px; color: var(--text-2)">暂无支付回调记录</b>
              <span class="note" style="font-size: 11.5px">填入商户资料并通过测试、启用渠道后，回调会在此显示验签与入账结果</span>
            </div>
            <el-table v-else :data="logs" size="small" style="width: 100%">
              <el-table-column label="时间" min-width="150">
                <template #default="{ row }"><span class="note">{{ timeText(row.created) }}</span></template>
              </el-table-column>
              <el-table-column label="渠道" min-width="90">
                <template #default="{ row }">{{ row.channel === 'wechat' ? '微信支付' : row.channel === 'alipay' ? '支付宝' : row.channel }}</template>
              </el-table-column>
              <el-table-column label="订单号" min-width="170">
                <template #default="{ row }"><span class="mono" style="font-size: 11px">{{ row.orderNo || '—' }}</span></template>
              </el-table-column>
              <el-table-column label="渠道单号" min-width="140">
                <template #default="{ row }"><span class="mono" style="font-size: 11px">{{ row.channelTradeNo || '—' }}</span></template>
              </el-table-column>
              <el-table-column label="处理结果" min-width="170">
                <template #default="{ row }">
                  <span class="pill" :class="/success|paid|ok/i.test(String(row.result || '')) ? 'green' : /fail|invalid|error/i.test(String(row.result || '')) ? 'red' : 'orange'">
                    {{ row.result || '—' }}
                  </span>
                  <div v-if="row.detail" class="note" style="font-size: 11px; margin-top: 3px">{{ row.detail }}</div>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </div>

        <div class="card preview-card">
          <div class="card-head">
            <h3>客户端开通页预览</h3>
            <span class="right"><span class="pill" :class="visibleChannels.length ? 'green' : ''">{{ visibleChannels.length ? '已开放在线支付' : '未启用' }}</span></span>
          </div>
          <div class="card-body" style="padding-top: 10px; display: flex; flex-direction: column; gap: 10px">
            <div class="note" style="line-height: 1.65">
              客户端按「已启用且配置完整且测试通过」的渠道渲染支付方式；当前{{ visibleChannels.length ? '开放：' + visibleChannels.map((c) => c.name).join('、') : '两个渠道均未配置启用' }}。
            </div>
            <div class="client-preview">
              <div class="row">
                <b style="font-size: 13px">开通 VIP 会员</b>
                <span class="pill gold" style="margin-left: auto">套餐以「VIP 套餐」为准</span>
              </div>
              <div v-if="visibleChannels.length" class="pay-options">
                <div v-for="c in visibleChannels" :key="c.channel" class="pay-option">
                  <span class="p-logo" :style="{ background: c.channel === 'wechat' ? '#07c160' : '#1677ff', width: '22px', height: '22px', borderRadius: '6px', fontSize: '11px' }">
                    {{ c.channel === 'wechat' ? '微' : '支' }}
                  </span>
                  <b>{{ c.name }}</b>
                  <el-icon style="margin-left: auto; color: var(--brand)"><CircleCheck /></el-icon>
                </div>
              </div>
              <div v-else class="pay-empty-box">
                <el-icon :size="17" style="color: var(--text-3)"><Wallet /></el-icon>
                <div style="font-size: 12.5px; font-weight: 600; margin-top: 4px">暂未开放在线支付</div>
                <div class="note" style="font-size: 11px; margin-top: 3px">管理员尚未配置并启用支付渠道，不展示支付按钮</div>
              </div>
              <div class="note" style="margin-top: 9px; font-size: 11px; line-height: 1.6">
                启用哪个渠道，客户端就只显示哪个；全部关闭时同样显示「暂未开放在线支付」并隐藏支付按钮，后台人工赠送 / 补单仍可用。
              </div>
            </div>
            <div class="note" style="font-size: 11.5px; line-height: 1.6">
              回调地址由服务端 <span class="mono">seal.public-origin</span> 自动拼接，只读展示；支付成功回调自动延长会员、失效配额缓存，重复回调不重复延长。修改配置会重置测试结果并自动停用渠道，需重新测试。
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- 填写配置 -->
    <el-dialog
      v-model="dialogVisible"
      :title="'填写' + (currentChannel?.name || '') + '配置'"
      width="680px"
      destroy-on-close
      align-center
    >
      <template v-if="currentChannel">
        <div class="dialog-tip">
          {{ currentChannel.channel === 'wechat' ? '官方 APIv3 直连' : '支付宝开放平台官方接口（RSA2）' }}；配置默认留空，保存并通过测试后才可启用，密钥加密保存且不回显明文。
        </div>
        <div class="form-grid" style="margin-top: 12px">
          <template v-if="currentChannel.channel === 'wechat'">
            <div class="field">
              <label>商户 AppID</label>
              <el-input v-model="form.appId" class="mono-input" placeholder="填写微信支付 AppID" />
              <span class="hint">与商户平台绑定一致</span>
            </div>
            <div class="field">
              <label>商户号 MchID</label>
              <el-input v-model="form.mchId" class="mono-input" placeholder="填写直连商户号" />
              <span class="hint">直连商户号</span>
            </div>
            <div class="field">
              <label>APIv3 密钥</label>
              <el-input
                v-model="form.apiV3Key"
                type="password"
                show-password
                autocomplete="new-password"
                :placeholder="currentChannel.fields.apiV3Key ? '已保存：' + currentChannel.fields.apiV3Key + '（留空不修改）' : '填写 32 位 APIv3 密钥'"
              />
              <span class="hint">用于回调与证书解密，加密落库，须为 32 位</span>
            </div>
            <div class="field">
              <label>商户证书序列号</label>
              <el-input v-model="form.merchantSerialNo" class="mono-input" placeholder="填写商户证书序列号" />
              <span class="hint">API 请求签名使用</span>
            </div>
            <div class="field full">
              <label>商户私钥（PEM）</label>
              <el-input
                v-model="form.privateKey"
                type="textarea"
                :rows="2"
                :placeholder="currentChannel.fields.privateKey ? '已保存：' + currentChannel.fields.privateKey + '（留空不修改）' : '粘贴 apiclient_key.pem 内容'"
              />
              <span class="hint">RSA 私钥，AES-256-GCM 加密落库</span>
            </div>
            <div class="field full">
              <label>微信支付平台证书 / 平台公钥</label>
              <el-input
                v-model="form.platformCert"
                type="textarea"
                :rows="2"
                :placeholder="currentChannel.fields.platformCert ? '已保存：' + currentChannel.fields.platformCert + '（留空不修改）' : '粘贴平台证书或平台公钥'"
              />
              <span class="hint">用于回调验签，支持平台公钥模式</span>
            </div>
          </template>
          <template v-else>
            <div class="field">
              <label>应用 AppID</label>
              <el-input v-model="form.appId" class="mono-input" placeholder="填写支付宝应用 AppID" />
              <span class="hint">与开放平台应用一致</span>
            </div>
            <div class="field">
              <label>网关地址</label>
              <el-input v-model="form.gateway" class="mono-input" placeholder="https://openapi.alipay.com/gateway.do" />
              <span class="hint">留空使用官方默认网关</span>
            </div>
            <div class="field full">
              <label>应用私钥（PEM）</label>
              <el-input
                v-model="form.privateKey"
                type="textarea"
                :rows="2"
                :placeholder="currentChannel.fields.privateKey ? '已保存：' + currentChannel.fields.privateKey + '（留空不修改）' : '粘贴应用私钥内容'"
              />
              <span class="hint">RSA2 签名，AES-256-GCM 加密落库</span>
            </div>
            <div class="field full">
              <label>支付宝公钥 / 根证书</label>
              <el-input
                v-model="form.alipayPublicKey"
                type="textarea"
                :rows="2"
                :placeholder="currentChannel.fields.alipayPublicKey ? '已保存：' + currentChannel.fields.alipayPublicKey + '（留空不修改）' : '粘贴支付宝公钥或根证书'"
              />
              <span class="hint">用于回调验签</span>
            </div>
          </template>
          <div class="field full">
            <label>回调地址（只读）</label>
            <el-input :model-value="currentChannel.notifyUrl" readonly class="mono-input">
              <template #append><span class="pill blue">已按当前服务地址预填</span></template>
            </el-input>
            <span class="hint">由服务端 <span class="mono">seal.public-origin</span> 生成，无需手工填写，部署域名不变时保持不变</span>
          </div>
          <div class="field">
            <label>订单有效期</label>
            <div class="row" style="height: 34px"><span>30 分钟</span><span class="note">超时自动关单，可查单补单</span></div>
          </div>
          <div class="field">
            <label>当前状态</label>
            <div class="row" style="height: 34px; gap: 8px">
              <span class="pill" :class="currentChannel.enabled ? 'green' : ''">{{ currentChannel.enabled ? '已启用' : '未启用' }}</span>
              <span class="note">保存后自动停用，需测试通过再启用</span>
            </div>
          </div>
          <div class="field full" v-if="currentChannel.configured">
            <el-checkbox v-model="form.clearConfig">清空该通道全部配置（保存后恢复未配置并保持停用）</el-checkbox>
          </div>
        </div>
        <div class="preview-badge" style="margin-top: 12px">
          <el-icon style="color: #2754b8"><CircleCheck /></el-icon>
          <div class="grow">
            <b style="font-size: 12.5px">配置留空，不影响现有功能</b>
            <div class="note" style="margin-top: 2px">
              保存后仍保持关闭，客户端不展示{{ currentChannel.name }}；测试{{ currentChannel.channel === 'wechat' ? '连接' : '签名' }}通过并开启后，客户端开通页才只显示已启用的渠道。密钥只写不读，所有修改写操作记录，不记录明文。
            </div>
          </div>
        </div>
      </template>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="saveConfig">保存配置</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  fetchPayNotifyLogs,
  fetchPayState,
  savePayChannel,
  testPayChannel,
  togglePayChannel
} from '@/api/admin'
import { timeText } from '@/utils/format'
import type { PayChannel, PayState } from '@/types'

const loading = ref(false)
const saving = ref(false)
const state = ref<PayState | null>(null)
const logs = ref<Record<string, any>[]>([])
const busyChannel = ref('')
const testingChannel = ref('')

const dialogVisible = ref(false)
const currentChannel = ref<PayChannel | null>(null)

const form = reactive({
  appId: '',
  mchId: '',
  apiV3Key: '',
  merchantSerialNo: '',
  privateKey: '',
  platformCert: '',
  gateway: '',
  alipayPublicKey: '',
  clearConfig: false
})

const visibleChannels = computed(() => {
  if (!state.value?.payEnabled) return []
  return state.value.channels.filter((c) => c.enabled && c.configured && c.lastTestOk)
})

function statusText(ch: PayChannel) {
  if (ch.enabled) return '已启用'
  if (!ch.configured) return '未配置'
  if (!ch.lastTestOk) return ch.lastTestAt ? '测试未通过' : '待测试'
  return '已通过测试 · 未启用'
}
function statusPill(ch: PayChannel) {
  if (ch.enabled) return 'green'
  if (!ch.configured || !ch.lastTestOk) return 'orange'
  return 'blue'
}
function statusDot(ch: PayChannel) {
  if (ch.enabled) return ''
  if (!ch.configured || !ch.lastTestOk) return 'orange'
  return 'blue'
}
function channelHint(ch: PayChannel) {
  if (!state.value?.payEnabled && ch.enabled) {
    return '在线支付总开关已关闭（seal.pay-enabled=false），客户端不会展示任何在线支付渠道。'
  }
  if (!ch.configured) {
    return ch.channel === 'wechat'
      ? '配置不完整：填入 AppID、商户号、APIv3 密钥、证书序列号、商户私钥与平台证书后测试连接，测试通过才可启用。'
      : '配置不完整：填入 AppID、应用私钥与支付宝公钥后测试签名，通过才可启用。'
  }
  if (!ch.lastTestOk) {
    return ch.lastTestAt
      ? '最近一次测试未通过：请核对密钥格式与内容后重新测试，测试通过才可启用。'
      : '配置已保存但尚未测试：请先测试' + (ch.channel === 'wechat' ? '连接' : '签名') + '，通过后才可启用。'
  }
  if (!ch.enabled) return '测试已通过，渠道尚未启用；启用后客户端开通页才会显示该渠道。'
  return '渠道已启用：客户端开通页会显示「' + ch.name + '」；停用后客户端立即隐藏，不影响历史订单。'
}

async function loadState() {
  state.value = await fetchPayState()
}

async function loadLogs() {
  try {
    const res = await fetchPayNotifyLogs(50)
    logs.value = res.items || []
  } catch {
    // 错误提示已由拦截器处理
  }
}

async function refresh() {
  loading.value = true
  try {
    await Promise.all([loadState(), loadLogs()])
  } catch {
    // 错误提示已由拦截器处理
  } finally {
    loading.value = false
  }
}

function openConfig(ch: PayChannel) {
  currentChannel.value = ch
  form.appId = ch.fields.appId || ''
  form.mchId = ch.fields.mchId || ''
  form.apiV3Key = ''
  form.merchantSerialNo = ch.fields.merchantSerialNo || ''
  form.privateKey = ''
  form.platformCert = ''
  form.gateway = ch.fields.gateway || 'https://openapi.alipay.com/gateway.do'
  form.alipayPublicKey = ''
  form.clearConfig = false
  dialogVisible.value = true
}

async function saveConfig() {
  const ch = currentChannel.value
  if (!ch) return
  if (form.clearConfig) {
    try {
      await ElMessageBox.confirm('清空后将删除该通道已保存的全部配置并停用，确定继续？', '清空配置', {
        type: 'warning',
        confirmButtonText: '清空并保存',
        cancelButtonText: '取消'
      })
    } catch {
      return
    }
  }
  const payload: Record<string, unknown> = { clearConfig: form.clearConfig }
  payload.appId = form.appId.trim()
  if (ch.channel === 'wechat') {
    payload.mchId = form.mchId.trim()
    payload.merchantSerialNo = form.merchantSerialNo.trim()
    if (form.apiV3Key.trim()) payload.apiV3Key = form.apiV3Key.trim()
    if (form.privateKey.trim()) payload.privateKey = form.privateKey.trim()
    if (form.platformCert.trim()) payload.platformCert = form.platformCert.trim()
    if (form.appId.trim() && !/^wx[0-9a-zA-Z]{14,20}$/.test(form.appId.trim())) {
      return ElMessage.warning('微信支付 AppID 格式无效，通常以 wx 开头')
    }
    if (form.apiV3Key.trim() && form.apiV3Key.trim().length !== 32) {
      return ElMessage.warning('APIv3 密钥须为 32 位')
    }
  } else {
    payload.gateway = form.gateway.trim()
    if (form.privateKey.trim()) payload.privateKey = form.privateKey.trim()
    if (form.alipayPublicKey.trim()) payload.alipayPublicKey = form.alipayPublicKey.trim()
  }
  // 脱敏值不提交
  for (const key of ['apiV3Key', 'privateKey', 'platformCert', 'alipayPublicKey']) {
    if (typeof payload[key] === 'string' && (payload[key] as string).startsWith('****')) delete payload[key]
  }
  saving.value = true
  try {
    const next = await savePayChannel(ch.channel, payload)
    state.value = next
    dialogVisible.value = false
    ElMessage.success('配置已保存并保持停用，请测试通过后再启用')
  } catch {
    // 错误提示已由拦截器处理
  } finally {
    saving.value = false
  }
}

async function runTest(ch: PayChannel) {
  testingChannel.value = ch.channel
  try {
    const res = await testPayChannel(ch.channel)
    if (res.ok) ElMessage.success(res.message || '测试通过')
    else ElMessage.error(res.message || '测试未通过')
    await loadState()
  } catch {
    // 错误提示已由拦截器处理
  } finally {
    testingChannel.value = ''
  }
}

async function toggleChannel(ch: PayChannel, enabled: boolean) {
  if (enabled) {
    if (!state.value?.payEnabled) return ElMessage.warning('在线支付总开关已关闭')
    if (!ch.configured) return ElMessage.warning('请先填写并保存通道配置')
    if (!ch.lastTestOk) return ElMessage.warning('启用前请先通过通道测试')
    try {
      await ElMessageBox.confirm(
        '启用后客户端开通页将显示「' + ch.name + '」；确定启用该渠道？',
        '启用支付渠道',
        { type: 'warning', confirmButtonText: '启用', cancelButtonText: '取消' }
      )
    } catch {
      return
    }
  }
  busyChannel.value = ch.channel
  try {
    state.value = await togglePayChannel(ch.channel, enabled)
    ElMessage.success(enabled ? ch.name + '已启用' : ch.name + '已停用，客户端立即隐藏')
  } catch {
    // 错误提示已由拦截器处理
  } finally {
    busyChannel.value = ''
  }
}

onMounted(refresh)
</script>

<style scoped lang="scss">
.pay-card {
  .p-logo {
    width: 34px;
    height: 34px;
    border-radius: 9px;
    display: grid;
    place-items: center;
    color: #fff;
    font-weight: 700;
    flex: none;
  }

  .kv {
    padding: 4px 0;
    font-size: 12px;

    .k { width: 112px; font-size: 11.5px; }
  }
}

.notify-url {
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.pay-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 30px 16px;
  text-align: center;
}

.notify-card {
  min-width: 0;
}

.preview-card {
  width: 318px;
  flex: none;
  display: flex;
  flex-direction: column;
}

.client-preview {
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 11px 12px;
  background: var(--surface-muted);
}

.pay-options {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin-top: 10px;
}

.pay-option {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--surface);
  font-size: 12.5px;

  b { font-weight: 600; }
}

.pay-empty-box {
  border: 1px dashed var(--border);
  border-radius: 9px;
  padding: 13px 10px;
  margin-top: 10px;
  text-align: center;
  background: var(--surface);
}

.dialog-tip {
  font-size: 12.5px;
  color: var(--text-3);
  line-height: 1.6;
}

.mono-input :deep(input),
.mono-input :deep(textarea) {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}

@media (max-width: 1180px) {
  .preview-card { width: 100%; }
}

@media (max-width: 768px) {
  .pay-card .kv { flex-wrap: wrap; }
}
</style>

<template>
  <div class="page-container">
    <div class="page-head">
      <div>
        <h1>VIP 会员与订单</h1>
        <p>查看会员有效期、到期回落与清理进度，处理订单补单、赠送与续费；空间显式显示，AI 次数仅后台可见</p>
      </div>
      <div class="actions">
        <el-button :loading="loading" @click="loadAll">刷新</el-button>
        <el-button @click="openGrant('gift')"><el-icon><Present /></el-icon>赠送会员</el-button>
        <el-button type="primary" @click="openGrant('grant')"><el-icon><Plus /></el-icon>手动补单</el-button>
      </div>
    </div>

    <div class="grid-4">
      <div class="card stat">
        <div class="stat-top"><span class="s-ic s-gold"><el-icon><Trophy /></el-icon></span>有效会员</div>
        <div class="stat-val">{{ stats.activeMembers ?? 0 }} <small>人</small></div>
        <div class="stat-foot">含宽限期 {{ stats.graceMembers ?? 0 }} 人 · 会员总数 {{ stats.membersTotal ?? 0 }}</div>
      </div>
      <div class="card stat">
        <div class="stat-top"><span class="s-ic s-green"><el-icon><Wallet /></el-icon></span>已支付收入</div>
        <div class="stat-val">¥{{ money(stats.revenueCents) }}</div>
        <div class="stat-foot">已支付订单 {{ stats.paidOrders ?? 0 }} 笔 · 待支付 {{ stats.pendingOrders ?? 0 }} 笔</div>
      </div>
      <div class="card stat">
        <div class="stat-top"><span class="s-ic s-orange"><el-icon><Clock /></el-icon></span>7 天内到期</div>
        <div class="stat-val">{{ expiringSoonCount }} <small>人</small></div>
        <div class="stat-foot">到期当天立即回落 300 MB 与免费额度</div>
      </div>
      <div class="card stat">
        <div class="stat-top"><span class="s-ic s-red"><el-icon><Warning /></el-icon></span>宽限期超量</div>
        <div class="stat-val">{{ graceOverCount }} <small>人</small></div>
        <div class="stat-foot">超出 300 MB 最多保留 15 天，期间只读</div>
      </div>
    </div>

    <div class="split" style="margin-top: 14px">
      <div class="card grow member-card">
        <div class="card-head">
          <h3>会员列表</h3>
          <span class="sub">共 {{ filteredMembers.length }} 位</span>
          <div class="right" style="flex-wrap: wrap">
            <div class="seg">
              <button
                v-for="tab in statusTabs"
                :key="tab.value"
                type="button"
                :class="{ on: statusFilter === tab.value }"
                @click="statusFilter = tab.value"
              >
                {{ tab.label }}
              </button>
            </div>
            <el-input
              v-model="keyword"
              clearable
              placeholder="手机号 / 用户 ID"
              style="width: 180px"
              :prefix-icon="Search"
            />
          </div>
        </div>
        <div class="card-body" style="padding-top: 8px">
          <el-table v-loading="loading" :data="pagedMembers" empty-text="暂无会员记录" style="width: 100%">
            <el-table-column label="会员" min-width="150">
              <template #default="{ row }">
                <div class="cell-main">
                  <span class="u-avatar" :class="{ gold: row.status === 'active' }">{{ (row.phone || '用').slice(0, 1) }}</span>
                  <div>
                    <b>{{ row.phone }}</b>
                    <small class="mono">{{ row.userId.slice(0, 8) }}…</small>
                  </div>
                </div>
              </template>
            </el-table-column>
            <el-table-column label="套餐" min-width="160">
              <template #default="{ row }">
                <div v-if="row.status === 'active'" class="row" style="gap: 6px">
                  <span class="vip-badge"><el-icon><Trophy /></el-icon>{{ row.badgeName || 'VIP 尊贵名牌' }}</span>
                </div>
                <div class="cell-sub">{{ row.planName }} · {{ sourceLabel(row.source) }}</div>
              </template>
            </el-table-column>
            <el-table-column label="状态" min-width="100">
              <template #default="{ row }">
                <span class="pill" :class="statusPill(row.status)">{{ statusLabel(row.status) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="到期时间" min-width="150">
              <template #default="{ row }">
                <b class="num" style="font-weight: 600" :style="row.status === 'grace' ? 'color: var(--danger)' : ''">
                  {{ dateText(row.expiresAt) }}
                </b>
                <div class="cell-sub">
                  <template v-if="row.status === 'active'">剩余 {{ daysLeft(row.expiresAt) }} 天</template>
                  <template v-else-if="row.status === 'grace'">
                    宽限期剩余 {{ daysLeft(row.graceUntil) }} 天（至 {{ dateText(row.graceUntil) }}）
                  </template>
                  <template v-else>{{ statusLabel(row.status) }}</template>
                </div>
              </template>
            </el-table-column>
            <el-table-column label="空间与 AI 额度（仅后台）" min-width="190">
              <template #default="{ row }">
                <div v-if="row.overBytes > 0" class="progress-wrap">
                  <div class="cap">
                    <span>{{ storageText(row.used) }} / {{ storageText(row.quota) }}</span>
                    <span style="color: var(--danger)">超 {{ Math.round(row.overBytes / 1000000) }} MB</span>
                  </div>
                  <div class="progress red"><i style="width: 100%"></i></div>
                </div>
                <div v-else class="cell-sub" style="margin-top: 0">
                  {{ storageText(row.used) }} / {{ storageText(row.quota) }}
                </div>
                <div class="cell-sub">AI 每日上限 {{ row.dailyAiLimit }} 次</div>
              </template>
            </el-table-column>
            <el-table-column label="操作" min-width="200" fixed="right">
              <template #default="{ row }">
                <div class="row" style="gap: 4px; flex-wrap: wrap">
                  <el-button link type="primary" @click="openDetail(row)">详情</el-button>
                  <el-button link type="primary" @click="openPurge(row)">清理预演</el-button>
                  <el-button link type="primary" @click="openGrant('renew', row)">续费</el-button>
                  <el-button v-if="row.status === 'active' || row.status === 'grace'" link type="danger" @click="cancelMember(row)">取消</el-button>
                </div>
              </template>
            </el-table-column>
          </el-table>

          <div class="pager">
            <span class="note">每页 10 条</span>
            <el-pagination
              v-model:current-page="memberPage"
              :page-size="10"
              :total="filteredMembers.length"
              layout="prev, pager, next"
              size="small"
              background
            />
          </div>
        </div>
      </div>

      <div class="col side-col">
        <div class="card">
          <div class="card-head">
            <h3>最近订单</h3>
            <span class="right"><el-button link type="primary" @click="loadOrders">刷新</el-button></span>
          </div>
          <div class="card-body" style="padding-top: 8px">
            <div v-if="!recentOrders.length" class="note">暂无订单记录</div>
            <div v-for="order in recentOrders" :key="order.id" class="log-row">
              <el-icon
                :style="{
                  color: order.status === 'paid' ? '#0b8a5f' : order.status === 'pending' ? '#c8601a' : order.status === 'refunded' ? '#c53643' : '#8d95a8'
                }"
              >
                <CircleCheck v-if="order.status === 'paid'" />
                <Clock v-else-if="order.status === 'pending'" />
                <Present v-else />
              </el-icon>
              <div class="grow">
                <b>{{ order.planName }} · ¥{{ money(order.amountCents) }}</b>
                <small>{{ order.phone || order.userId.slice(0, 8) }} · {{ channelLabel(order.channel) }} · {{ timeText(order.created) }}</small>
              </div>
              <span class="pill" :class="orderPill(order.status)">{{ orderStatusLabel(order.status) }}</span>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <h3>到期处理队列</h3>
            <span class="right"><span class="pill orange">自动任务</span></span>
          </div>
          <div class="card-body" style="padding-top: 8px">
            <div class="note" style="line-height: 1.75">
              到期当天立即恢复 300 MB 与免费 AI 次数，超出 300 MB 的部分最多保留 15 天；宽限期只读并可续费，续费立即中止清理。15 天后按 回收站 → 历史版本 → 最久未修改文件 的顺序释放空间，只删到 ≤ 300 MB 即停止，清理记录不可恢复。
            </div>
            <div class="note" style="margin-top: 8px; font-size: 11px">
              宽限期超量 {{ graceOverCount }} 人 · 7 天内到期 {{ expiringSoonCount }} 人
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="card" style="margin-top: 14px">
      <div class="card-head">
        <h3>订单记录</h3>
        <span class="sub">共 {{ orderTotal }} 笔 · 含在线支付与人工补单/赠送</span>
        <div class="right" style="flex-wrap: wrap">
          <el-select v-model="orderStatus" style="width: 130px" @change="loadOrders">
            <el-option label="全部状态" value="" />
            <el-option label="待支付" value="pending" />
            <el-option label="已支付" value="paid" />
            <el-option label="已关闭" value="closed" />
            <el-option label="已退款" value="refunded" />
          </el-select>
          <el-input
            v-model="orderKeyword"
            clearable
            placeholder="手机号 / 订单号 / 套餐"
            style="width: 200px"
            :prefix-icon="Search"
            @keyup.enter="searchOrders"
            @clear="searchOrders"
          />
          <el-button @click="searchOrders">查询</el-button>
          <el-button @click="exportOrders"><el-icon><Download /></el-icon>导出对账单</el-button>
        </div>
      </div>
      <div class="card-body" style="padding-top: 8px">
        <el-table :data="orders" empty-text="暂无订单" style="width: 100%">
          <el-table-column label="订单号" min-width="150">
            <template #default="{ row }"><span class="mono" style="font-size: 11.5px">{{ row.id }}</span></template>
          </el-table-column>
          <el-table-column label="用户" min-width="120">
            <template #default="{ row }">{{ row.phone || row.userId.slice(0, 8) }}</template>
          </el-table-column>
          <el-table-column label="套餐" min-width="110">
            <template #default="{ row }">{{ row.planName }}</template>
          </el-table-column>
          <el-table-column label="金额" min-width="90">
            <template #default="{ row }">¥{{ money(row.amountCents) }}</template>
          </el-table-column>
          <el-table-column label="渠道" min-width="100">
            <template #default="{ row }">{{ channelLabel(row.channel) }}</template>
          </el-table-column>
          <el-table-column label="状态" min-width="90">
            <template #default="{ row }">
              <span class="pill" :class="orderPill(row.status)">{{ orderStatusLabel(row.status) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="创建时间" min-width="160">
            <template #default="{ row }">{{ timeText(row.created) }}</template>
          </el-table-column>
          <el-table-column label="备注" min-width="140">
            <template #default="{ row }">{{ row.reason || row.operator || '—' }}</template>
          </el-table-column>
        </el-table>
        <div class="pager">
          <span class="note">每页 20 条</span>
          <el-pagination
            v-model:current-page="orderPage"
            :page-size="20"
            :total="orderTotal"
            layout="prev, pager, next"
            size="small"
            background
            @current-change="loadOrders"
          />
        </div>
      </div>
    </div>

    <!-- 赠送 / 手动补单 / 续费 -->
    <el-dialog v-model="grantVisible" :title="grantTitle" width="560px" destroy-on-close align-center>
      <div class="form-grid">
        <div class="field full">
          <label>会员账号</label>
          <el-input v-model="grantForm.account" :disabled="!!grantForm.fixedUserId" :placeholder="grantForm.fixedUserId ? '' : '手机号或用户 ID'" />
          <span class="hint">{{ grantForm.fixedUserId ? '已选定会员 ' + grantForm.account : '按手机号或用户 ID 匹配现有用户' }}</span>
        </div>
        <div class="field full">
          <label>套餐</label>
          <el-select v-model="grantForm.planId" style="width: 100%" placeholder="选择套餐">
            <el-option
              v-for="p in grantPlans"
              :key="p.id"
              :label="p.name + ' · ¥' + money(p.priceCents) + ' / ' + p.durationMonths + ' 个月'"
              :value="p.id"
              :disabled="!p.enabled"
            />
          </el-select>
          <span class="hint">续费从当前到期时间顺延；月卡/季卡 1024 MB，年卡 2048 MB</span>
        </div>
        <div class="field full">
          <label>原因（必填并写入操作记录）</label>
          <el-input v-model="grantForm.reason" maxlength="120" show-word-limit :placeholder="grantForm.mode === 'gift' ? '例如：活动赠送 / 客户补偿' : '例如：线下收款补单 / 续费'" />
        </div>
      </div>
      <div class="preview-badge" style="margin-top: 12px">
        <el-icon style="color: var(--warning)"><Warning /></el-icon>
        <div class="grow note" style="font-size: 12px; line-height: 1.6">
          提交后立即生成一笔人工订单并生效会员权益，同时中止到期清理。退款不会自动撤销会员，如需终止请在会员列表「取消」。
        </div>
      </div>
      <template #footer>
        <el-button @click="grantVisible = false">取消</el-button>
        <el-button type="primary" :loading="granting" @click="submitGrant">确认{{ grantForm.mode === 'gift' ? '赠送' : '补单' }}</el-button>
      </template>
    </el-dialog>

    <!-- 会员详情 -->
    <el-dialog v-model="detailVisible" title="会员详情" width="620px" destroy-on-close align-center>
      <template v-if="detailMember">
        <div class="preview-badge" style="margin-bottom: 10px">
          <span class="u-avatar gold">{{ (detailMember.phone || '用').slice(0, 1) }}</span>
          <div class="grow">
            <b>{{ detailMember.phone }}</b>
            <div class="note mono" style="font-size: 11px">用户 ID：{{ detailMember.userId }}</div>
          </div>
          <span class="pill" :class="statusPill(detailMember.status)">{{ statusLabel(detailMember.status) }}</span>
          <span v-if="detailMember.status === 'active'" class="vip-badge"><el-icon><Trophy /></el-icon>{{ detailMember.badgeName }}</span>
        </div>
        <div class="kv"><span class="k">当前套餐</span><span>{{ detailMember.planName }}（{{ detailMember.planCode }}）</span></div>
        <div class="kv"><span class="k">开始时间</span><span>{{ timeText(detailMember.startedAt) }}</span></div>
        <div class="kv"><span class="k">到期时间</span><span>{{ timeText(detailMember.expiresAt) }}</span></div>
        <div class="kv" v-if="detailMember.graceUntil"><span class="k">宽限截止</span><span>{{ timeText(detailMember.graceUntil) }}</span></div>
        <div class="kv"><span class="k">来源</span><span>{{ sourceLabel(detailMember.source) }}</span></div>
        <div class="kv"><span class="k">云空间</span><span>已用 {{ storageText(detailMember.used) }} / 总额 {{ storageText(detailMember.quota) }}（VIP 快照 {{ storageText(detailMember.storageBytes) }}）</span></div>
        <div class="kv"><span class="k">每日 AI 上限</span><span>{{ detailMember.dailyAiLimit }} 次（仅后台可见）</span></div>
        <div class="kv"><span class="k">超额数据</span><span :style="detailMember.overBytes > 0 ? 'color: var(--danger)' : ''">{{ detailMember.overBytes > 0 ? '超出基础额度 ' + Math.round(detailMember.overBytes / 1000000) + ' MB' : '未超出 300 MB' }}</span></div>
      </template>
    </el-dialog>

    <!-- 清理预演 / 清理记录 -->
    <el-dialog v-model="purgeVisible" title="到期清理预演与记录" width="640px" destroy-on-close align-center>
      <template v-if="purgeMember">
        <div class="alert-strip blue" style="margin-bottom: 10px">
          <el-icon><InfoFilled /></el-icon>
          <span>
            {{ purgeMember.phone }} 当前已用 {{ storageText(purgeMember.used) }}，基础额度 300 MB，超出 {{ Math.round(purgeMember.overBytes / 1048576) }} MB。
            未续费时宽限期最多 15 天（{{ purgeMember.graceUntil ? '至 ' + dateText(purgeMember.graceUntil) : '到期后开始计算' }}），只读；清理顺序为 回收站 → 历史版本 → 最久未修改文件，只删到 ≤ 300 MB 即停止。
          </span>
        </div>
        <div class="section-title" style="margin-top: 4px">清理执行记录</div>
        <el-table v-loading="purgeLoading" :data="purgeRecords" empty-text="暂无清理记录" size="small">
          <el-table-column label="开始时间" min-width="150">
            <template #default="{ row }">{{ timeText(row.started_at ?? row.startedAt) }}</template>
          </el-table-column>
          <el-table-column label="释放空间" min-width="100">
            <template #default="{ row }">{{ storageText(Number(row.freed_bytes ?? row.freedBytes ?? 0)) }}</template>
          </el-table-column>
          <el-table-column label="详情" min-width="220">
            <template #default="{ row }">{{ row.detail || '—' }}</template>
          </el-table-column>
        </el-table>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Download, Present, Search } from '@element-plus/icons-vue'
import {
  cancelVip,
  fetchVipMembers,
  fetchVipOrders,
  fetchVipPurgeRecords,
  grantVip
} from '@/api/admin'
import { dateText, storageText, timeText } from '@/utils/format'
import type { VipMember, VipOrder, VipPlan, VipPurgeRecord } from '@/types'

const loading = ref(false)
const members = ref<VipMember[]>([])
const stats = ref<Record<string, any>>({})
const statusFilter = ref('all')
const keyword = ref('')
const memberPage = ref(1)

const statusTabs = [
  { value: 'all', label: '全部' },
  { value: 'active', label: '有效会员' },
  { value: 'grace', label: '宽限期' },
  { value: 'expired', label: '已到期' },
  { value: 'cancelled', label: '已取消' }
]

const filteredMembers = computed(() => {
  const q = keyword.value.trim()
  return members.value.filter((m) => {
    if (statusFilter.value !== 'all' && m.status !== statusFilter.value) return false
    if (q && !(m.phone || '').includes(q) && !m.userId.includes(q)) return false
    return true
  })
})

const pagedMembers = computed(() => {
  const start = (memberPage.value - 1) * 10
  return filteredMembers.value.slice(start, start + 10)
})

const expiringSoonCount = computed(
  () => members.value.filter((m) => m.status === 'active' && m.expiresAt && daysLeft(m.expiresAt) <= 7).length
)
const graceOverCount = computed(() => members.value.filter((m) => m.status === 'grace' && m.overBytes > 0).length)

const grantPlans = computed<VipPlan[]>(() => (stats.value.plans as VipPlan[]) || [])

const orders = ref<VipOrder[]>([])
const orderTotal = ref(0)
const orderPage = ref(1)
const orderStatus = ref('')
const orderKeyword = ref('')
const recentOrders = computed(() => orders.value.slice(0, 4))
const exporting = ref(false)

async function exportOrders() {
  if (exporting.value) return
  exporting.value = true
  try {
    const res = await fetchVipOrders({
      q: orderKeyword.value.trim() || undefined,
      status: orderStatus.value || undefined,
      page: 1,
      size: 500
    })
    const list = res.items || []
    if (!list.length) {
      ElMessage.warning('当前筛选条件下没有可导出的订单')
      return
    }
    const statusLabels: Record<string, string> = {
      pending: '待支付',
      paid: '已支付',
      closed: '已关闭',
      refunded: '已退款'
    }
    const channels: Record<string, string> = {
      wechat: '微信支付',
      alipay: '支付宝',
      manual: '人工补单',
      gift: '赠送',
      redeem: '兑换码'
    }
    const esc = (v: unknown) => '"' + String(v ?? '').replace(/"/g, '""') + '"'
    const header = ['订单号', '手机号', '用户ID', '套餐', '金额(元)', '状态', '渠道', '渠道单号', '支付时间', '创建时间', '操作人', '原因']
    const rows = list.map((o) =>
      [
        o.id,
        o.phone,
        o.userId,
        o.planName || o.planCode,
        (Number(o.amountCents || 0) / 100).toFixed(2),
        statusLabels[o.status] || o.status,
        channels[o.channel] || o.channel,
        o.channelTradeNo || '',
        o.paidAt ? timeText(o.paidAt) : '',
        o.created ? timeText(o.created) : '',
        o.operator || '',
        o.reason || ''
      ]
        .map(esc)
        .join(',')
    )
    const csv = '\ufeff' + header.map(esc).join(',') + '\n' + rows.join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'seal-vip-orders-' + new Date().toISOString().slice(0, 10) + '.csv'
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
    ElMessage.success('已导出 ' + list.length + ' 笔订单')
  } catch {
    // 错误提示已由拦截器处理
  } finally {
    exporting.value = false
  }
}

const grantVisible = ref(false)
const granting = ref(false)
const grantForm = reactive({
  mode: 'grant' as 'grant' | 'gift' | 'renew',
  fixedUserId: '',
  account: '',
  planId: '',
  reason: ''
})
const grantTitle = computed(() =>
  grantForm.mode === 'gift' ? '赠送 VIP 会员' : grantForm.mode === 'renew' ? '会员续费' : '手动补单'
)

const detailVisible = ref(false)
const detailMember = ref<VipMember | null>(null)

const purgeVisible = ref(false)
const purgeLoading = ref(false)
const purgeMember = ref<VipMember | null>(null)
const purgeRecords = ref<VipPurgeRecord[]>([])

function money(cents: unknown) {
  const v = (Number(cents) || 0) / 100
  return Number.isInteger(v) ? v.toLocaleString('zh-CN') : v.toFixed(2)
}

function daysLeft(value?: number) {
  if (!value) return 0
  return Math.max(0, Math.ceil((Number(value) - Date.now()) / 86400000))
}

function statusLabel(status: string) {
  return (
    { active: '生效中', grace: '到期宽限', expired: '已到期', cancelled: '已取消' }[status] || status || '免费'
  )
}
function statusPill(status: string) {
  return status === 'active' ? 'green' : status === 'grace' ? 'red' : ''
}
function sourceLabel(source: string) {
  return (
    { order: '在线支付', admin_grant: '管理员赠送/补单', manual: '人工补单', admin: '管理员操作' }[source] || source || '—'
  )
}
function channelLabel(channel: string) {
  return (
    { wechat: '微信支付', alipay: '支付宝', manual: '人工补单', admin: '管理员' }[channel] || channel || '—'
  )
}
function orderStatusLabel(status: string) {
  return { pending: '待支付', paid: '已支付', closed: '已关闭', refunded: '已退款' }[status] || status || '—'
}
function orderPill(status: string) {
  return status === 'paid' ? 'green' : status === 'pending' ? 'orange' : status === 'refunded' ? 'red' : ''
}

async function loadMembers() {
  loading.value = true
  try {
    const res = await fetchVipMembers()
    members.value = res.items || []
    stats.value = res.stats || {}
  } catch {
    // 错误提示已由拦截器处理
  } finally {
    loading.value = false
  }
}

async function loadOrders() {
  try {
    const res = await fetchVipOrders({
      q: orderKeyword.value.trim(),
      status: orderStatus.value,
      page: orderPage.value,
      size: 20
    })
    orders.value = res.items || []
    orderTotal.value = res.total || 0
  } catch {
    // 错误提示已由拦截器处理
  }
}

function searchOrders() {
  orderPage.value = 1
  loadOrders()
}

async function loadAll() {
  await Promise.all([loadMembers(), loadOrders()])
}

function openGrant(mode: 'grant' | 'gift' | 'renew', member?: VipMember) {
  grantForm.mode = mode
  grantForm.fixedUserId = member ? member.userId : ''
  grantForm.account = member ? member.phone : ''
  grantForm.reason = mode === 'gift' ? '' : member ? '会员续费' : ''
  const enabled = grantPlans.value.filter((p) => p.enabled)
  grantForm.planId = member
    ? enabled.find((p) => p.code === member.planCode)?.id || enabled[0]?.id || ''
    : enabled[0]?.id || ''
  grantVisible.value = true
}

async function submitGrant() {
  const planId = grantForm.planId
  if (!planId) return ElMessage.warning('请选择套餐')
  const account = grantForm.account.trim()
  if (!account) return ElMessage.warning(grantForm.fixedUserId ? '缺少会员账号' : '请填写手机号或用户 ID')
  const reason = grantForm.reason.trim()
  if (!reason) return ElMessage.warning('请填写原因')
  const payload: Record<string, unknown> = { planId, reason }
  if (grantForm.fixedUserId) payload.userId = grantForm.fixedUserId
  else if (/^1\d{10}$/.test(account)) payload.phone = account
  else payload.userId = account
  granting.value = true
  try {
    await grantVip(payload)
    ElMessage.success(grantForm.mode === 'gift' ? '会员已赠送并生效' : '补单成功，会员已生效')
    grantVisible.value = false
    await loadAll()
  } catch {
    // 错误提示已由拦截器处理
  } finally {
    granting.value = false
  }
}

async function cancelMember(member: VipMember) {
  let reason = ''
  try {
    const res = await ElMessageBox.prompt(
      '取消后该会员立即回落 300 MB 与免费额度并摘除名牌，确定取消会员「' + member.phone + '」？',
      '取消会员',
      {
        type: 'warning',
        confirmButtonText: '确认取消',
        cancelButtonText: '返回',
        inputPlaceholder: '填写取消原因（写入操作记录）',
        inputValue: '管理员取消'
      }
    )
    reason = (res as any).value || '管理员取消'
  } catch {
    return
  }
  try {
    await cancelVip(member.userId, { reason })
    ElMessage.success('会员已取消，即时回落免费额度')
    await loadAll()
  } catch {
    // 错误提示已由拦截器处理
  }
}

function openDetail(member: VipMember) {
  detailMember.value = member
  detailVisible.value = true
}

async function openPurge(member: VipMember) {
  purgeMember.value = member
  purgeRecords.value = []
  purgeVisible.value = true
  purgeLoading.value = true
  try {
    const res = await fetchVipPurgeRecords(member.userId)
    purgeRecords.value = res.items || []
  } catch {
    // 错误提示已由拦截器处理
  } finally {
    purgeLoading.value = false
  }
}

onMounted(loadAll)
</script>

<style scoped lang="scss">
.member-card {
  min-width: 0;
}

.side-col {
  width: 318px;
  flex: none;
}

.u-avatar {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  display: inline-grid;
  place-items: center;
  background: var(--brand-soft);
  color: var(--brand);
  font-weight: 700;
  font-size: 12px;
  flex: none;

  &.gold {
    background: linear-gradient(135deg, var(--gold-bg-a), var(--gold-bg-b));
    color: var(--gold-ink);
  }
}

.cell-main {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;

  b { display: block; font-size: 12.5px; white-space: nowrap; }
  small { display: block; font-size: 11px; color: var(--text-3); margin-top: 1px; }
}

.cell-sub {
  font-size: 11.5px;
  color: var(--text-3);
  margin-top: 3px;
  line-height: 1.45;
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
  .side-col { width: 100%; }
}
</style>

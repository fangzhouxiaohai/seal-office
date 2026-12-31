import request from './request'
import { expireSession, readToken } from '@/utils/session'
import type {
  AdminRow,
  AiProvider,
  AiSettings,
  AiUsageData,
  PayChannel,
  PayState,
  QuotaSettings,
  VipMember,
  VipOrder,
  VipPlan,
  VipPurgeRecord,
  ConverterState,
  QueuePolicy,
  DashboardStats,
  MenuRow,
  OverviewData,
  PublicationDetail,
  ReleaseAsset,
  ReleaseItem,
  ReleaseStatistics,
  RoleRow,
  SmsConfig,
  SmsLogRow,
  SmsSummary
} from '@/types'

// ------------------------------------------------------------------ 数据概览（按权限裁剪返回段落）
export function fetchOverview() {
  return request.get<any, OverviewData>('/v1/admin/overview')
}

export function fetchDashboardStats() {
  return request.get<any, DashboardStats>('/v1/admin/overview/stats')
}

// ------------------------------------------------------------------ 短信服务
export function fetchSmsSummary() {
  return request.get<any, SmsSummary>('/v1/admin/sms')
}

export function fetchSmsLogs(params: { page: number; size: number; status?: string; phone?: string }) {
  return request.get<any, { items: SmsLogRow[]; total: number }>('/v1/admin/sms/logs', { params })
}

export function updateSmsSettings(sign: string, template: string) {
  return request.patch<any, SmsConfig>('/v1/admin/sms/settings', { sign, template })
}

export function sendSmsTest(phone: string) {
  return request.post<any, { ok: boolean; phone: string; requestId?: string }>('/v1/admin/sms/test', { phone })
}

// ------------------------------------------------------------------ 公开内容审核
export function fetchPublication(id: string) {
  return request.get<any, PublicationDetail>(`/v1/admin/publications/${encodeURIComponent(id)}`)
}

export function reviewPublication(id: string, status: 'approved' | 'rejected' | 'withdrawn') {
  return request.patch<any, { status: string }>(`/v1/admin/publications/${encodeURIComponent(id)}`, { status })
}

// 公开原文件为二进制流，走 fetch 下载并触发浏览器保存
export async function downloadPublication(id: string, filename: string): Promise<void> {
  const response = await fetch(`/api/v1/admin/publications/${encodeURIComponent(id)}/download`, {
    headers: { Authorization: 'Bearer ' + readToken() }
  })
  if (response.status === 401) {
    expireSession()
    throw new Error('管理员登录已过期，请重新登录')
  }
  if (!response.ok) {
    let msg = '公开原文件下载失败'
    try {
      const result = await response.json()
      msg = result.error || msg
    } catch {
      // 保留默认提示
    }
    throw new Error(msg)
  }
  const url = URL.createObjectURL(await response.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

// ------------------------------------------------------------------ 文档转换
export function fetchConverter() {
  return request.get<any, ConverterState>('/v1/admin/converter')
}

export function cancelConversion(id: string) {
  return request.post('/v1/admin/converter/cancel', { id })
}

export function saveConverter(data: { enabled: boolean; concurrency: number; policy: QueuePolicy }) {
  return request.patch<any, ConverterState>('/v1/admin/converter', data)
}

export function resetConverterToken() {
  return request.post<any, { token: string }>('/v1/admin/converter/token')
}

export function testConverter() {
  return request.post<any, { passed: boolean }>('/v1/admin/converter/test')
}

// ------------------------------------------------------------------ 版本管理
export function fetchReleases() {
  return request.get<any, { items: ReleaseItem[]; statistics: ReleaseStatistics }>('/v1/admin/releases')
}

export function batchRelease(data: {
  version: string
  channel: string
  mandatory: boolean
  minVersion: string | null
  notes: string
  platforms: { platform: string; assetId?: string; url?: string }[]
}) {
  return request.post<any, any>('/v1/admin/releases/batch', data)
}

export function updateRelease(id: string, data: {
  mandatory?: boolean
  withdrawn?: boolean
  assetId?: string
  expectedAssetId?: string | null
}) {
  return request.patch<any, { item: ReleaseItem }>(`/v1/admin/releases/${encodeURIComponent(id)}`, data)
}

export function deleteRelease(id: string) {
  return request.delete<any, any>(`/v1/admin/releases/${encodeURIComponent(id)}`)
}

export function deleteReleaseVersion(data: { version: string; channel: string }) {
  return request.post<any, { deleted: number }>('/v1/admin/releases/delete-version', data)
}

// ------------------------------------------------------------------ 访问控制（管理员 / 角色 / 菜单）
export type AccessScope = 'admins' | 'roles' | 'menus'

export function listAccess(scope: 'admins'): Promise<{ items: AdminRow[] }>
export function listAccess(scope: 'roles'): Promise<{ items: RoleRow[] }>
export function listAccess(scope: 'menus'): Promise<{ items: MenuRow[] }>
export function listAccess(scope: AccessScope): Promise<{ items: AdminRow[] | RoleRow[] | MenuRow[] }>
export function listAccess(scope: AccessScope) {
  return request.get<any, any>(`/v1/admin/access/${scope}`)
}

export function createAccess(scope: AccessScope, data: Record<string, unknown>) {
  return request.post<any, { item: any }>(`/v1/admin/access/${scope}`, data)
}

export function updateAccess(scope: AccessScope, id: string, data: Record<string, unknown>) {
  return request.patch<any, { item: any }>(`/v1/admin/access/${scope}/${encodeURIComponent(id)}`, data)
}

export function deleteAccess(scope: AccessScope, id: string) {
  return request.delete<any, { deleted: boolean }>(`/v1/admin/access/${scope}/${encodeURIComponent(id)}`)
}

export function menuCandidates() {
  return request.get<any, { items: MenuRow[] }>('/v1/admin/access/menu-candidates')
}

// ------------------------------------------------------------------ 安装包上传（octet-stream，带进度与取消）
export function uploadReleaseAsset(
  platform: string,
  version: string,
  file: File,
  progress: (value: number) => void,
  signal: AbortSignal
): Promise<{ item: ReleaseAsset }> {
  const owner = readToken()
  return new Promise((resolve, reject) => {
    if (!owner) {
      reject(new Error('请先登录管理后台'))
      return
    }
    if (signal.aborted) {
      reject(new Error('安装包上传已取消'))
      return
    }
    const request2 = new XMLHttpRequest()
    const abort = () => request2.abort()
    request2.open(
      'POST',
      '/api/v1/admin/release-assets?' + new URLSearchParams({ platform, version, filename: file.name })
    )
    request2.setRequestHeader('Authorization', 'Bearer ' + owner)
    request2.setRequestHeader('Content-Type', 'application/octet-stream')
    request2.timeout = 30 * 60 * 1000
    request2.upload.onprogress = (event) => {
      if (event.lengthComputable) progress(Math.min(99, Math.round((event.loaded / event.total) * 100)))
    }
    request2.onload = () => {
      if (request2.status === 401) {
        expireSession()
        reject(new Error('管理员登录已过期，请重新登录'))
        return
      }
      let result: any
      try {
        result = JSON.parse(request2.responseText)
      } catch {
        reject(new Error(request2.status === 413 ? '安装包超过允许大小，请检查服务器配置' : '上传服务返回内容无效'))
        return
      }
      if (request2.status < 200 || request2.status >= 300) {
        const error = new Error(result.error || '安装包上传失败') as any
        error.__handled = true
        reject(error)
        return
      }
      if (owner !== readToken()) {
        reject(new Error('管理员会话已变更，请重新进入版本管理'))
        return
      }
      resolve(result)
    }
    request2.onerror = () => reject(new Error('安装包上传连接中断，请检查网络后重试'))
    request2.ontimeout = () => reject(new Error('安装包上传超时，请检查网络后重新上传'))
    request2.onabort = () => reject(new Error('安装包上传已取消'))
    request2.onloadend = () => signal.removeEventListener('abort', abort)
    signal.addEventListener('abort', abort, { once: true })
    request2.send(file)
  })
}

// ------------------------------------------------------------------ 海豹 AI 配置与用量
export function fetchAiProviders() {
  return request.get<any, { items: AiProvider[]; settings: AiSettings }>('/v1/admin/ai/providers')
}

export function createAiProvider(data: Record<string, unknown>) {
  return request.post<any, AiProvider>('/v1/admin/ai/providers', data)
}

export function updateAiProvider(id: string, data: Record<string, unknown>) {
  return request.put<any, AiProvider>(`/v1/admin/ai/providers/${encodeURIComponent(id)}`, data)
}

export function deleteAiProvider(id: string) {
  return request.delete<any, { deleted: boolean }>(`/v1/admin/ai/providers/${encodeURIComponent(id)}`)
}

export function testAiProvider(id: string) {
  return request.post<any, { ok: boolean; message?: string; latencyMs?: number; model?: string }>(
    `/v1/admin/ai/providers/${encodeURIComponent(id)}/test`
  )
}

export function toggleAiProvider(id: string, enabled: boolean) {
  return request.patch<any, AiProvider>(`/v1/admin/ai/providers/${encodeURIComponent(id)}/toggle`, { enabled })
}

export function fetchAiSettings() {
  return request.get<any, AiSettings>('/v1/admin/ai/settings')
}

export function updateAiSettings(data: Record<string, unknown>) {
  return request.put<any, AiSettings>('/v1/admin/ai/settings', data)
}

export function fetchAiUsage() {
  return request.get<any, AiUsageData>('/v1/admin/ai/usage')
}

// ------------------------------------------------------------------ 额度与权益
export function fetchQuota() {
  return request.get<any, QuotaSettings>('/v1/admin/quota')
}

export function updateQuota(data: Record<string, unknown>) {
  return request.put<any, QuotaSettings>('/v1/admin/quota', data)
}

// ------------------------------------------------------------------ VIP 套餐、会员与订单
export function fetchVipPlans() {
  return request.get<any, { items: VipPlan[]; benefitText: string }>('/v1/admin/vip/plans')
}

export function createVipPlan(data: Record<string, unknown>) {
  return request.post<any, VipPlan>('/v1/admin/vip/plans', data)
}

export function updateVipPlan(id: string, data: Record<string, unknown>) {
  return request.put<any, VipPlan>(`/v1/admin/vip/plans/${encodeURIComponent(id)}`, data)
}

export function toggleVipPlan(id: string, enabled: boolean) {
  return request.patch<any, VipPlan>(`/v1/admin/vip/plans/${encodeURIComponent(id)}/toggle`, { enabled })
}

export function deleteVipPlan(id: string) {
  return request.delete<any, { deleted: boolean }>(`/v1/admin/vip/plans/${encodeURIComponent(id)}`)
}

export function fetchVipMembers(q = '') {
  return request.get<any, { items: VipMember[]; stats: Record<string, any> }>('/v1/admin/vip/members', { params: { q } })
}

export function fetchVipPurgeRecords(userId: string) {
  return request.get<any, { items: VipPurgeRecord[] }>(`/v1/admin/vip/members/${encodeURIComponent(userId)}/purge-records`)
}

export function grantVip(data: Record<string, unknown>) {
  return request.post<any, VipOrder>('/v1/admin/vip/grant', data)
}

export function cancelVip(userId: string, data: Record<string, unknown> = {}) {
  return request.post<any, Record<string, unknown>>(`/v1/admin/vip/members/${encodeURIComponent(userId)}/cancel`, data)
}

export function fetchVipOrders(params: { q?: string; status?: string; page?: number; size?: number }) {
  return request.get<any, { items: VipOrder[]; total: number; page: number; size: number }>('/v1/admin/vip/orders', { params })
}

// ------------------------------------------------------------------ 支付配置
export function fetchPayState() {
  return request.get<any, PayState>('/v1/admin/pay')
}

export function savePayChannel(channel: string, data: Record<string, unknown>) {
  return request.patch<any, PayState>(`/v1/admin/pay/channels/${encodeURIComponent(channel)}`, data)
}

export function testPayChannel(channel: string) {
  return request.post<any, { ok: boolean; channel: string; message: string; lastTestAt: number }>(
    `/v1/admin/pay/channels/${encodeURIComponent(channel)}/test`
  )
}

export function togglePayChannel(channel: string, enabled: boolean) {
  return request.post<any, PayState>(`/v1/admin/pay/channels/${encodeURIComponent(channel)}/toggle`, { enabled })
}

export function fetchPayNotifyLogs(limit = 50) {
  return request.get<any, { items: Record<string, any>[] }>('/v1/admin/pay/notify-logs', { params: { limit } })
}

export function queryPayOrder(id: string) {
  return request.post<any, Record<string, unknown>>(`/v1/admin/pay/orders/${encodeURIComponent(id)}/query`)
}

export function closePayOrder(id: string) {
  return request.post<any, Record<string, unknown>>(`/v1/admin/pay/orders/${encodeURIComponent(id)}/close`)
}

export function refundPayOrder(id: string, data: Record<string, unknown> = {}) {
  return request.post<any, Record<string, unknown>>(`/v1/admin/pay/orders/${encodeURIComponent(id)}/refund`, data)
}

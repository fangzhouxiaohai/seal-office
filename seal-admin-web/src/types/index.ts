// ------------------------------------------------------------------ 会话与权限
export interface SessionUser {
  id: string
  username: string
  nickname: string
  avatar?: string
  email?: string
  mobile?: string
  is_super?: number
}

export interface SessionRole {
  id: string
  name: string
  code: string
  data_scope: string
}

export interface SessionMenu {
  id: number
  parent_id: number
  type: string
  title: string
  name: string
  path: string
  component: string
  icon: string
  permission: string
  sort: number
  visible: number
  status: number
}

export interface SessionProfile {
  user: SessionUser
  roles: SessionRole[]
  permissions: string[]
  menus: SessionMenu[]
}

// ------------------------------------------------------------------ 数据概览
export interface OverviewCounts {
  users: number
  used: number
  pending: number
}

export interface RuntimeInfo {
  diskFree: number
  memory: number
  uptime: number
  pendingUploads: number
}

// ------------------------------------------------------------------ 数据概览统计
export interface CountItem {
  count: number
  [key: string]: string | number
}

export interface DashboardStats {
  generated: number
  kpis: {
    users: number
    newUsersToday: number
    newUsers7d: number
    activeUsers7d: number
    spaceUsers: number
    storageUsed: number
    quota: number
    files: number
    folders: number
    trashed: number
    versions: number
    uploadsToday: number
    publications: number
    pendingReviews: number
    shares: number
    shareLinks: number
    teams: number
    devices: number
    onlineDevices24h: number
    releases: number
    operationsToday: number
  }
  trend: {
    days: string[]
    newUsers: number[]
    totalUsers: number[]
    activeUsers: number[]
    uploads: number[]
    uploadBytes: number[]
    operations: number[]
  }
  hourly: number[]
  weekday: number[]
  actions: CountItem[]
  publicationKinds: CountItem[]
  publicationStatus: CountItem[]
  releasePlatforms: CountItem[]
  storage: { top: { phone: string; used: number }[]; buckets: CountItem[] }
  runtime: RuntimeInfo & { diskTotal: number }
}

// ------------------------------------------------------------------ 短信服务
export interface SmsConfig {
  provider: string
  region: string
  accessKey: string
  sign: string
  template: string
  defaultSign: string
  defaultTemplate: string
  customized: boolean
  updated: number
  configured: boolean
}

export interface SmsSummary {
  config: SmsConfig
  limits: {
    phoneInterval: number
    phoneDaily: number
    ipHourly: number
    codeTtl: number
    maxAttempts: number
    retentionDays: number
  }
  stats: {
    todaySent: number
    todayFailed: number
    weekSent: number
    monthSent: number
    monthFailed: number
    successRate: number | null
    uniquePhones7d: number
    window24h: number
    activeCodes: number
  }
  trend: { days: string[]; sent: number[]; failed: number[] }
  hourly: number[]
  purposes: CountItem[]
  errors: CountItem[]
  topIps: CountItem[]
}

export interface SmsLogRow {
  id: number
  phone: string
  ip: string
  purpose: string
  source: string
  status: 'sent' | 'failed'
  error?: string
  time: number
}

export interface CloudUser {
  id: string
  phone: string
  enabled: boolean | number
  autosave: boolean | number
  created: number
  used: number
  lastAction: number
}

export interface Publication {
  id: string
  kind: string
  title: string
  description?: string
  cover?: string
  category?: string
  status: string
  created: number
}

export interface PublicationDetail {
  id: string
  title: string
  name: string
  text: string
  kind: string
}

export interface AuditRow {
  id?: string | number
  user_id: string
  action: string
  detail?: string
  time: number
}

export interface OverviewData {
  users?: CloudUser[]
  quota?: number
  publications?: Publication[]
  audit?: AuditRow[]
  overviewCounts?: OverviewCounts
  runtime?: RuntimeInfo
}

// ------------------------------------------------------------------ 文档转换
export interface ConverterJob {
  startedAt: number
  inputFormat: string
  outputFormat: string
  inputBytes: number
  milliseconds: number
  status: string
  error?: string
}

export interface QueuePolicy {
  adaptive: boolean
  capacity: number
  queueSeconds: number
  cpuLimit: number
  memoryLimit: number
}

export interface ConverterState {
  connected: boolean
  error?: string
  testing?: boolean
  config: {
    enabled: boolean
    concurrency: number
    policy?: QueuePolicy
    endpoint: string
    tokenConfigured: boolean
    tokenFingerprint?: string
  }
  engine?: { ready: boolean; id?: string; name?: string; version?: string }
  statistics?: {
    active: number
    succeeded: number
    failed: number
    effective: number
    pending: number
    capacity: number
    queued: number
    timedOut: number
    rejected: number
    cancelled: number
    crashes: number
    averageMs: number
    longestMs: number
    reason: string
    tasks: { id: string; queuedAt: number; startedAt?: number; inputFormat?: string; outputFormat?: string }[]
    resources?: { cpu: number; memory: number; totalMiB: number; availableMiB: number; serviceMiB: number; limitMiB: number }
    recent: ConverterJob[]
  }
  lastTest?: { passed: boolean; finishedAt: number }
}

// ------------------------------------------------------------------ 版本发布
export interface ReleaseAsset {
  id: string
  platform: string
  version: string
  filename: string
  sha256: string
  bytes: number
  url: string
}

export interface ReleaseItem {
  id: string
  platform: string
  version: string
  channel: string
  mandatory: boolean
  withdrawn: boolean
  minVersion?: string | null
  notes?: string
  publishedAt: number
  bytes?: number
  url?: string
  downloadCount: number
  asset?: ReleaseAsset | null
}

export interface ReleaseStatistics {
  all: number
  published: number
  withdrawn: number
}

// ------------------------------------------------------------------ 访问控制
export interface AdminRow {
  nickname: string
  avatar: string
  id: string
  username: string
  enabled: boolean
  builtin?: boolean
  roleIds: string[]
  roleNames?: string[]
  created: number
}

export interface RoleRow {
  id: string
  name: string
  permissions: string[]
  created: number
}

export interface MenuRow {
  key: string
  title: string
  path: string
  visible: boolean
  enabled: boolean
  sort: number
  readPermission: string
}

// ------------------------------------------------------------------ 海豹 AI / VIP / 额度 / 支付
export interface AiProvider {
  id: string
  code: string
  name: string
  kind: string
  builtin: boolean
  protocol: string
  baseUrl: string
  hasApiKey: boolean
  apiKeyMasked: string
  models: string[]
  defaultModel: string
  contextTokens: number
  thinkingParamMode: string
  enabled: boolean
  isDefault: boolean
  sort: number
  updatedBy?: string
  updated?: number
}

export interface AiSettings {
  thinkingEnabled: boolean
  thinkingLevel: string
  freeDailyLimit: number
  vipDailyLimit: number
  quotaWarnThreshold: number
  benefitMultiplierMode: string
  benefitMultiplierText: string
  multiplierText: string
  benefitText: string
  baseQuota: number
  monthlyStorageBytes: number
  yearlyStorageBytes: number
  updatedBy?: string
  updated?: number
}

export interface QuotaSettings extends AiSettings {
  aiQuotaEnabled?: boolean
  vipStorageEnabled?: boolean
  vipPurgeEnabled?: boolean
}

export interface AiUsageUser {
  userId: string
  phone: string
  used: number
  reserved: number
  limit: number
  vip: boolean
  updated?: number
}

export interface AiUsageLog {
  id: number
  requestId: string
  userId: string
  phone: string
  providerCode: string
  providerName: string
  model: string
  source: string
  status: string
  errorCode?: string
  durationMs: number
  created: number
}

export interface AiUsageData {
  summary: {
    todayRequests: number
    todaySuccess: number
    todayFailed: number
    todayUsers: number
    todayFreeLimitReached: number
    todayVipRequests: number
    todayVipShare: number
    freeDailyLimit: number
    vipDailyLimit: number
    quotaWarnThreshold: number
    quotaEnabled: boolean
  }
  trend: { days: string[]; total: number[]; success: number[]; failed: number[] }
  providers: { name: string; count: number }[]
  models: { name: string; count: number }[]
  errors: { name: string; count: number }[]
  users: AiUsageUser[]
  logs: AiUsageLog[]
}

export interface VipPlan {
  id: string
  code: string
  name: string
  priceCents: number
  durationMonths: number
  storageBytes: number
  dailyAiLimit: number
  benefitAiText: string
  badgeName: string
  badgeStyle: string
  enabled: boolean
  sort: number
  created?: number
  updated?: number
}

export interface VipMember {
  userId: string
  phone: string
  planCode: string
  planName: string
  status: string
  startedAt?: number
  expiresAt?: number
  graceUntil?: number
  storageBytes: number
  dailyAiLimit: number
  badgeName: string
  badgeStyle: string
  source: string
  used: number
  quota: number
  overBytes: number
}

export interface VipOrder {
  id: string
  userId: string
  phone: string
  planCode: string
  planName: string
  amountCents: number
  status: string
  channel: string
  channelTradeNo?: string
  paidAt?: number
  created?: number
  operator?: string
  reason?: string
}

export interface VipPurgeRecord {
  id?: string | number
  user_id?: string
  started_at?: number
  finished_at?: number
  freed_bytes?: number
  detail?: string
  [key: string]: unknown
}

export interface PayChannel {
  channel: string
  name: string
  enabled: boolean
  storedEnabled: boolean
  configured: boolean
  lastTestAt?: number
  lastTestOk: boolean
  updatedBy?: string
  updated?: number
  notifyUrl: string
  fields: Record<string, string>
}

export interface PayState {
  payEnabled: boolean
  channels: PayChannel[]
}

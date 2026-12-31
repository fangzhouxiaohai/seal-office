<template>
  <div class="page-container" :class="{ 'has-mobile-bar': canWrite }">
    <div class="page-head"><div><h1>版本管理</h1><p>管理客户端版本、安装包与下载渠道；发行文件名统一使用 seal-office 前缀，界面仍显示「海豹办公」</p></div></div>

    <el-card shadow="never">
      <FilterBar
        v-model="search"
        placeholder="筛选版本号"
        :count-text="`共 ${rows.length} 个版本`"
        :active-filters="activeFilters"
        @search="applyQuery"
        @open="filterOpen = true"
        @remove="removeFilter"
      >
        <template #inline>
          <div class="segment-tabs" role="tablist" aria-label="发布状态">
            <button
              v-for="item in filters"
              :key="item.key"
              type="button"
              :class="{ active: filter === item.key }"
              :aria-selected="filter === item.key"
              role="tab"
              @click="filter = item.key"
            >
              {{ item.label }} <span>{{ statistics[item.key] }}</span>
            </button>
          </div>
          <el-select v-model="platformFilter" placeholder="全部平台" aria-label="平台筛选" style="width: 170px">
            <el-option label="全部平台" value="" />
            <el-option v-for="p in platforms" :key="p.key" :label="p.label" :value="p.key" />
          </el-select>
          <el-button type="primary" plain @click="applyQuery">应用筛选</el-button>
          <el-button @click="resetQuery">清除筛选</el-button>
          <el-button v-if="canWrite" type="primary" :disabled="busy" @click="openComposer()">发布版本</el-button>
        </template>
      </FilterBar>

      <el-table v-loading="busy" :data="pagedRows" row-key="key" class="desktop-table">
        <el-table-column prop="version" label="版本" min-width="110" />
        <el-table-column label="通道" width="90" align="center">
          <template #default="{ row }">{{ row.channel === 'beta' ? '测试版' : '稳定版' }}</template>
        </el-table-column>
        <el-table-column label="已发布平台" min-width="260">
          <template #default="{ row }">
            <ClickText :text="row.items.map((item: ReleaseItem) => label(item.platform)).join('、')" />
          </template>
        </el-table-column>
        <el-table-column label="下载次数" width="110" align="right">
          <template #default="{ row }">{{ row.downloadCount.toLocaleString('zh-CN') }}</template>
        </el-table-column>
        <el-table-column label="状态" width="90" align="center">
          <template #default="{ row }">
            <el-tag :type="row.published ? 'success' : 'danger'" effect="light">{{ row.published ? '已上架' : '已下架' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="发布时间" width="170">
          <template #default="{ row }">{{ stamp(row.publishedAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="130" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" :disabled="busy" @click="detail = row">{{ canWrite ? '编辑' : '查看' }}</el-button>
            <el-button v-if="canWrite" link type="danger" :disabled="busy" @click="pendingVersionDelete = row">删除</el-button>
          </template>
        </el-table-column>
      </el-table>

      <div v-if="pagedRows.length" class="mobile-record-list">
        <article v-for="row in pagedRows" :key="row.key" class="record-card">
          <div class="record-card__head">
            <div>
              <div class="record-card__title">{{ row.version }}</div>
              <div class="record-card__meta">{{ row.channel === 'beta' ? '测试版' : '稳定版' }}，{{ stamp(row.publishedAt) }}</div>
            </div>
            <el-tag :type="row.published ? 'success' : 'danger'" effect="light">{{ row.published ? '已上架' : '已下架' }}</el-tag>
          </div>
          <dl class="record-card__facts">
            <div class="record-card__fact" style="grid-column: 1 / -1">
              <dt>已发布平台</dt>
              <dd>{{ row.items.map((item: ReleaseItem) => label(item.platform)).join('、') }}</dd>
            </div>
            <div class="record-card__fact"><dt>通道</dt><dd>{{ row.channel === 'beta' ? '测试版' : '稳定版' }}</dd></div>
            <div class="record-card__fact"><dt>下载次数</dt><dd>{{ row.downloadCount.toLocaleString('zh-CN') }}</dd></div>
            <div class="record-card__fact" style="grid-column: 1 / -1"><dt>发布时间</dt><dd>{{ stamp(row.publishedAt) }}</dd></div>
          </dl>
          <div class="record-card__actions">
            <el-button @click="detail = row">{{ canWrite ? '编辑' : '查看' }}</el-button>
            <el-button v-if="canWrite" type="danger" plain @click="pendingVersionDelete = row">删除</el-button>
          </div>
        </article>
      </div>

      <div v-if="!pagedRows.length" class="mobile-empty">暂无匹配的版本</div>

      <div class="pagination-bar">
        <el-pagination
          v-model:current-page="page"
          :page-size="pageSize"
          :total="rows.length"
          layout="total, prev, pager, next"
          background
        />
      </div>
    </el-card>

    <MobileActionBar v-if="canWrite">
      <el-button type="primary" :disabled="busy" @click="openComposer()">发布版本</el-button>
      <el-button @click="moreOpen = true">更多</el-button>
    </MobileActionBar>

    <BottomSheet v-model="filterOpen" title="筛选版本">
      <el-form label-position="top">
        <el-form-item label="发布状态">
          <el-select v-model="filter" style="width: 100%">
            <el-option v-for="item in filters" :key="item.key" :label="item.label" :value="item.key" />
          </el-select>
        </el-form-item>
        <el-form-item label="平台">
          <el-select v-model="platformFilter" style="width: 100%">
            <el-option label="全部平台" value="" />
            <el-option v-for="p in platforms" :key="p.key" :label="p.label" :value="p.key" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="resetFilters">重置</el-button>
        <el-button type="primary" @click="applyFilters">应用筛选</el-button>
      </template>
    </BottomSheet>

    <BottomSheet v-model="moreOpen" title="更多操作">
      <div class="bottom-sheet__actions">
        <el-button :loading="busy" @click="refresh(); moreOpen = false">刷新列表</el-button>
        <el-button @click="resetFilters(); moreOpen = false">清除筛选</el-button>
      </div>
    </BottomSheet>

    <!-- 发布版本弹窗 -->
    <el-dialog
      v-model="composing"
      :title="replacing ? '上传平台附件' : supplementing ? '补发平台' : '发布版本'"
      width="1100px"
      :close-on-click-modal="false"
      :before-close="requestClose"
      class="release-dialog"
    >
      <div class="release-scroll">
        <p class="text-muted">未选择的平台不发布。</p>
        <el-form label-position="top" class="release-fields">
          <el-form-item label="版本号">
            <el-input v-model="form.version" :disabled="busy || hasAssets || supplementing" placeholder="例如 2.7.2" />
            <small v-if="hasAssets && !supplementing" class="text-muted">附件已上传，清空选择后才能修改版本号。</small>
          </el-form-item>
          <el-form-item label="发布通道">
            <el-select v-model="form.channel" :disabled="busy || supplementing">
              <el-option label="稳定版" value="stable" />
              <el-option label="测试版" value="beta" />
            </el-select>
          </el-form-item>
          <el-form-item v-if="!replacing" label="更新说明" class="span-all">
            <el-input v-model="form.notes" type="textarea" :rows="4" />
          </el-form-item>
          <el-form-item v-if="!replacing" label="最低可用版本">
            <el-input v-model="form.minVersion" placeholder="低于此版本时强制更新" />
          </el-form-item>
          <el-form-item v-if="!replacing" label="强制更新">
            <div class="mandatory-row">
              <el-tag :type="form.mandatory ? 'danger' : 'info'" effect="light">{{ form.mandatory ? '已开启' : '未开启' }}</el-tag>
              <el-button size="small" @click="form.mandatory ? (form.mandatory = false) : (confirmMandatory = true)">
                {{ form.mandatory ? '关闭强制更新' : '开启强制更新' }}
              </el-button>
            </div>
          </el-form-item>
        </el-form>

        <div class="release-platforms">
          <section v-for="p in availablePlatforms" :key="p.key" class="release-platform">
            <el-checkbox v-if="!replacing" v-model="selections[p.key].selected" :disabled="busy">
              <strong>{{ p.label }}</strong>
            </el-checkbox>
            <strong v-else>{{ p.label }}</strong>
            <p class="text-muted">{{ p.hint }}</p>
            <template v-if="selections[p.key].selected">
              <div class="file-row">
                <input
                  :ref="(el) => setFileInput(p.key, el)"
                  type="file"
                  :accept="p.extension"
                  class="file-input"
                  :disabled="busy"
                  @change="chooseFile(p.key, $event)"
                />
                <el-button size="small" :disabled="busy" @click="triggerFile(p.key)">
                  {{ selections[p.key].file ? '重新选择' : '选择文件' }}
                </el-button>
                <span class="file-name">{{ selections[p.key].file?.name || '未选择文件' }}</span>
              </div>
              <div class="file-actions">
                <el-button size="small" type="primary" plain :disabled="busy || !selections[p.key].file" @click="uploadFile(p)">
                  上传附件
                </el-button>
                <el-button v-if="uploading === p.key" size="small" @click="controller?.abort()">取消上传</el-button>
              </div>
              <el-progress
                v-if="uploading === p.key"
                :percentage="selections[p.key].progress"
                :stroke-width="8"
                class="upload-progress"
              />
              <div v-if="selections[p.key].asset" class="asset-info">
                <p>上传完成：{{ selections[p.key].asset?.filename }}（{{ fileSize(selections[p.key].asset?.bytes ?? 0) }}）</p>
                <p class="text-muted">SHA-256：{{ selections[p.key].asset?.sha256 }}</p>
              </div>
            </template>
          </section>
        </div>
      </div>

      <template #footer>
        <div class="release-footer">
          <span v-if="closeHint" class="close-hint">{{ closeHint }}</span>
          <span class="text-muted">已选择 {{ selected.length }} 个平台</span>
          <el-button v-if="!supplementing" :disabled="busy" @click="resetDraft">清空选择</el-button>
          <el-button :disabled="busy" @click="requestClose(() => (composing = false))">取消</el-button>
          <el-button
            type="primary"
            :loading="busy && !uploading"
            :disabled="busy || !selected.length || !form.version.trim() || (replacing && !selections[replacing.platform].asset)"
            @click="publish"
          >
            {{ replacing ? '保存附件' : '发布所选平台' }}
          </el-button>
        </div>
      </template>
    </el-dialog>

    <el-dialog
      :model-value="Boolean(detail)"
      :title="detail ? detail.version + ' 平台发布管理' : ''"
      width="760px"
      class="release-dialog"
      :before-close="requestClose"
      @close="detail = null"
    >
      <div class="release-scroll">
        <section v-for="row in detail?.items || []" :key="row.id" class="detail-platform">
          <h3>
            {{ label(row.platform) }}
            <el-tag :type="row.withdrawn ? 'danger' : 'success'" effect="light" size="small">
              {{ row.withdrawn ? '已下架' : '已上架' }}
            </el-tag>
            <el-tag v-if="row.mandatory" type="warning" effect="light" size="small">强制更新</el-tag>
          </h3>
          <p>{{ row.notes || '未填写更新说明' }}</p>
          <p class="text-muted">
            <a v-if="row.asset && !row.withdrawn" :href="row.asset.url">{{ row.asset.filename }}</a>
            <template v-else>{{ row.asset?.filename || row.url || '无附件' }}</template>
            <template v-if="row.asset?.bytes">，{{ fileSize(row.asset.bytes) }}</template>
          </p>
          <p class="text-muted">下载次数：{{ row.downloadCount.toLocaleString('zh-CN') }}</p>
          <div v-if="canWrite" class="detail-actions">
            <el-button v-if="platforms.some((p) => p.key === row.platform)" size="small" :disabled="busy" @click="openComposer(detail, row)">
              {{ row.asset ? '替换附件' : '上传附件' }}
            </el-button>
            <el-button size="small" :disabled="busy" @click="requestMandatory(row)">
              {{ row.mandatory ? '取消强制' : '设为强制' }}
            </el-button>
            <el-button size="small" :disabled="busy" @click="setWithdrawn(row, !row.withdrawn)">
              {{ row.withdrawn ? '重新上架' : '下架' }}
            </el-button>
            <el-button size="small" type="danger" plain :disabled="busy" @click="pendingDelete = row">删除</el-button>
          </div>
        </section>
      </div>
      <template #footer>
        <el-button v-if="canWrite && detail && missingPlatforms(detail).length" type="primary" :disabled="busy" @click="openComposer(detail)">补发平台</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="confirmMandatory" title="确认开启强制更新" width="420px">
      <span>开启后低于此版本的用户无法跳过更新。请确认安装包与发布内容已经验收。</span>
      <template #footer>
        <el-button @click="confirmMandatory = false">取消</el-button>
        <el-button type="primary" @click="form.mandatory = true; confirmMandatory = false">确认开启</el-button>
      </template>
    </el-dialog>

    <el-dialog :model-value="Boolean(pendingMandatory)" title="确认设为强制更新" width="420px" @close="pendingMandatory = null">
      <span>该平台低于此版本的用户将无法跳过更新。</span>
      <template #footer>
        <el-button @click="pendingMandatory = null">取消</el-button>
        <el-button type="primary" @click="pendingMandatory && setMandatory(pendingMandatory, true)">确认设置</el-button>
      </template>
    </el-dialog>

    <el-dialog :model-value="Boolean(pendingDelete)" title="确认删除发布记录" width="460px" @close="pendingDelete = null">
      <span>删除后客户端不再收到该平台版本，对应安装包文件一并清除。若只是暂停分发，请改用下架。</span>
      <template #footer>
        <el-button @click="pendingDelete = null">取消</el-button>
        <el-button type="danger" :loading="busy" @click="remove">确认删除</el-button>
      </template>
    </el-dialog>

    <el-dialog :model-value="Boolean(pendingVersionDelete)" title="确认删除整个版本" width="480px" @close="pendingVersionDelete = null">
      <span v-if="pendingVersionDelete">
        将删除 {{ pendingVersionDelete.version }}（{{ pendingVersionDelete.channel === 'beta' ? '测试版' : '稳定版' }}）全部
        {{ pendingVersionDelete.items.length }} 个平台的发布记录及对应安装包文件，删除后不可恢复。若只是暂停分发，请进入编辑改用下架。
      </span>
      <template #footer>
        <el-button @click="pendingVersionDelete = null">取消</el-button>
        <el-button type="danger" :loading="busy" @click="removeVersion">确认删除</el-button>
      </template>
    </el-dialog>
  </div>
</template>
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import FilterBar from '@/components/FilterBar.vue'
import BottomSheet from '@/components/BottomSheet.vue'
import MobileActionBar from '@/components/MobileActionBar.vue'
import ClickText from '@/components/ClickText.vue'
import {
  batchRelease,
  deleteRelease,
  deleteReleaseVersion,
  fetchReleases,
  updateRelease,
  uploadReleaseAsset
} from '@/api/admin'
import { runTask } from '@/utils/run'
import { fileSize, stamp } from '@/utils/format'
import { useUserStore } from '@/stores/user'
import type { ReleaseAsset, ReleaseItem, ReleaseStatistics } from '@/types'

const userStore = useUserStore()
const canWrite = computed(() => userStore.hasPerm('releases:write'))

interface Platform {
  key: string
  label: string
  extension: string
  filename: (version: string) => string
  hint: string
}

const platforms: Platform[] = [
  { key: 'windows', label: 'Windows 安装版', extension: '.exe', filename: (v) => `seal-office-setup-${v}.exe`, hint: '安装程序下载后自动校验，确认一致才启动安装。' },
  { key: 'macos-arm64', label: 'macOS Apple 芯片', extension: '.dmg', filename: (v) => `seal-office-${v}-macos-arm64.dmg`, hint: '官网下载。' },
  { key: 'macos-intel', label: 'macOS Intel 芯片', extension: '.dmg', filename: (v) => `seal-office-${v}-macos-intel.dmg`, hint: '官网下载。' },
  { key: 'linux', label: 'Ubuntu', extension: '.deb', filename: (v) => `seal-office-${v}-amd64.deb`, hint: '下载 DEB 安装包后，由用户按系统提示安装。' },
  { key: 'android', label: 'Android', extension: '.apk', filename: (v) => `seal-office-${v}-android.apk`, hint: '上传已验收的正式 APK，用户下载后确认安装。' },
  { key: 'harmony', label: 'HarmonyOS', extension: '.hap', filename: (v) => `seal-office-${v}-harmony.hap`, hint: '上传独立签名的 HAP，不能使用 App Pack 代替。' }
]

interface Selection {
  selected: boolean
  file: File | null
  asset: ReleaseAsset | null
  progress: number
}

const blankPlatforms = (): Record<string, Selection> =>
  Object.fromEntries(platforms.map((p) => [p.key, { selected: false, file: null, asset: null, progress: 0 }]))

const form = ref({
  version: '',
  channel: 'stable',
  mandatory: false,
  minVersion: '',
  notes: ''
})
const selections = ref(blankPlatforms())
const items = ref<ReleaseItem[]>([])
const statistics = ref<ReleaseStatistics>({ all: 0, published: 0, withdrawn: 0 })

const busy = ref(false)
const uploading = ref('')
const composing = ref(false)
const closeHint = ref('')
const confirmMandatory = ref(false)
const pendingMandatory = ref<ReleaseItem | null>(null)
const pendingDelete = ref<ReleaseItem | null>(null)
interface ReleaseGroup {
  key: string
  version: string
  channel: string
  publishedAt: number
  downloadCount: number
  items: ReleaseItem[]
}
const pendingVersionDelete = ref<any>(null)
const detail = ref<ReleaseGroup | null>(null)
const supplementing = ref<ReleaseGroup | null>(null)
const replacing = ref<ReleaseItem | null>(null)

const filter = ref<'all' | 'published' | 'withdrawn'>('all')
const search = ref('')
const platformFilter = ref('')
const query = ref({ search: '', platform: '' })
const page = ref(1)
const pageSize = 10
const filters = [
  { key: 'all', label: '全部' },
  { key: 'published', label: '已上架' },
  { key: 'withdrawn', label: '已下架' }
] as const

const filterOpen = ref(false)
const moreOpen = ref(false)
const activeFilters = computed(() => {
  const list: { key: string; label: string }[] = []
  if (filter.value !== 'all') {
    list.push({ key: 'status', label: filter.value === 'published' ? '已上架' : '已下架' })
  }
  if (platformFilter.value) list.push({ key: 'platform', label: label(platformFilter.value) })
  return list
})

const fileInputs = new Map<string, HTMLInputElement>()
let disposed = false
let controller: AbortController | null = null

const missingPlatforms = (group: ReleaseGroup) => platforms.filter((p) => !group.items.some((row) => row.platform === p.key))
const availablePlatforms = computed(() => {
  if (replacing.value) return platforms.filter((p) => p.key === replacing.value?.platform)
  return supplementing.value ? missingPlatforms(supplementing.value) : platforms
})
const selected = computed(() => availablePlatforms.value.filter((p) => selections.value[p.key].selected))
const hasAssets = computed(() => Object.values(selections.value).some((row) => Boolean(row.asset)))
const label = (key: string) => platforms.find((p) => p.key === key)?.label || key

// 按 版本/通道 分组，组内任意平台未下架即视为已上架
const groups = computed(() => {
  const map = new Map<string, ReleaseGroup>()
  for (const item of items.value) {
    const key = item.version + '/' + item.channel
    const group = map.get(key) || { key, version: item.version, channel: item.channel, publishedAt: 0, downloadCount: 0, items: [] }
    group.items.push(item)
    group.publishedAt = Math.max(group.publishedAt, item.publishedAt)
    group.downloadCount += item.downloadCount
    map.set(key, group)
  }
  return [...map.values()]
    .map((group) => ({ ...group, published: group.items.some((item: ReleaseItem) => !item.withdrawn) }))
    .sort((a, b) => b.publishedAt - a.publishedAt)
})

const rows = computed(() =>
  groups.value.filter(
    (row) =>
      (filter.value === 'all' || (filter.value === 'published') === row.published) &&
      row.version.includes(query.value.search) &&
      (!query.value.platform || row.items.some((item: ReleaseItem) => item.platform === query.value.platform))
  )
)

const pagedRows = computed(() => rows.value.slice((page.value - 1) * pageSize, page.value * pageSize))

function setFileInput(key: string, el: any) {
  if (el) fileInputs.set(key, el as HTMLInputElement)
  else fileInputs.delete(key)
}

function triggerFile(key: string) {
  fileInputs.get(key)?.click()
}

function refresh() {
  void runTask(busy, load)
}

async function load() {
  const result = await fetchReleases()
  if (disposed) return
  items.value = result.items
  statistics.value = result.statistics
  if (detail.value) detail.value = groups.value.find((group) => group.key === detail.value.key) || null
}

function chooseFile(key: string, event: Event) {
  const input = event.target as HTMLInputElement
  selections.value[key].file = input.files?.[0] || null
  selections.value[key].asset = null
  selections.value[key].progress = 0
}

function uploadFile(platform: Platform) {
  void runTask(busy, async () => {
    const state = selections.value[platform.key]
    const version = form.value.version.trim()
    if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error('请先填写有效版本号，例如 2.7.2')
    if (!state.file) throw new Error('请先选择 ' + platform.label + ' 安装包')
    if (state.file.name !== platform.filename(version)) {
      throw new Error('文件名与平台或版本不一致，应为 ' + platform.filename(version))
    }
    if (state.file.size > 1024 * 1024 * 1024) throw new Error('单个安装包不能超过 1 GiB')
    controller = new AbortController()
    uploading.value = platform.key
    try {
      const result = await uploadReleaseAsset(
        platform.key,
        version,
        state.file,
        (value) => {
          if (!disposed) state.progress = value
        },
        controller.signal
      )
      if (!disposed) {
        state.asset = result.item
        state.progress = 100
        ElMessage.success(platform.label + ' 上传完成')
      }
    } finally {
      controller = null
      if (!disposed) uploading.value = ''
    }
  })
}

function resetDraft() {
  if (busy.value) return
  selections.value = blankPlatforms()
  form.value = {
    version: '',
    channel: 'stable',
    mandatory: false,
    minVersion: '',
    notes: ''
  }
}

function openComposer(group?: ReleaseGroup | null, row?: ReleaseItem) {
  resetDraft()
  supplementing.value = group || null
  replacing.value = row || null
  if (group) {
    form.value.version = group.version
    form.value.channel = group.channel
    form.value.notes = group.items.find((item) => item.notes)?.notes || ''
  }
  if (row) selections.value[row.platform].selected = true
  closeHint.value = ''
  composing.value = true
}

// 上传或发布进行中禁止关闭弹窗，避免进度丢失
function requestClose(done: () => void) {
  if (busy.value) {
    closeHint.value = uploading.value
      ? '安装包正在上传，请等待上传完成后关闭，当前进度会保留。'
      : '正在提交发布，请等待完成后关闭。'
    return
  }
  closeHint.value = ''
  done()
}

function protectUpload(event: BeforeUnloadEvent) {
  if (composing.value && busy.value) {
    event.preventDefault()
    event.returnValue = ''
  }
}

function publish() {
  void runTask(busy, async () => {
    const target = replacing.value
    if (target) {
      const asset = selections.value[target.platform].asset
      if (!asset) throw new Error('请先上传安装包')
      await updateRelease(target.id, { assetId: asset.id, expectedAssetId: target.asset?.id ?? null })
      if (disposed) return
      composing.value = false
      ElMessage.success(label(target.platform) + ' 附件已保存')
      await load()
      return
    }
    if (!selected.value.length) throw new Error('请至少选择一个需要发布的平台')
    const entries = selected.value.map((p) => {
      const state = selections.value[p.key]
      if (!state.asset) {
        throw new Error('请先上传 ' + p.label + ' 安装包，或取消选择该平台')
      }
      return {
        platform: p.key,
        assetId: state.asset.id
      }
    })
    const version = form.value.version.trim()
    await batchRelease({
      version,
      channel: form.value.channel,
      mandatory: form.value.mandatory,
      minVersion: form.value.minVersion.trim() || null,
      notes: form.value.notes,
      platforms: entries
    })
    if (disposed) return
    composing.value = false
    selections.value = blankPlatforms()
    form.value.version = ''
    form.value.notes = ''
    ElMessage.success(`已发布 ${version}，共 ${entries.length} 个平台；未选择的平台保持原状`)
    await load()
  })
}

function requestMandatory(row: ReleaseItem) {
  if (row.mandatory) {
    void setMandatory(row, false)
  } else {
    pendingMandatory.value = row
  }
}

async function setMandatory(row: ReleaseItem, mandatory: boolean) {
  pendingMandatory.value = null
  void runTask(busy, async () => {
    await updateRelease(row.id, { mandatory })
    await load()
    if (!disposed) ElMessage.success(mandatory ? '已设为强制更新' : '已取消强制更新')
  })
}

function setWithdrawn(row: ReleaseItem, withdrawn: boolean) {
  void runTask(busy, async () => {
    await updateRelease(row.id, { withdrawn })
    await load()
    if (!disposed) ElMessage.success(withdrawn ? '已下架所选平台，客户端不再收到该版本' : '已重新上架所选平台')
  })
}

function remove() {
  const row = pendingDelete.value
  pendingDelete.value = null
  if (!row) return
  void runTask(busy, async () => {
    await deleteRelease(row.id)
    await load()
    if (!disposed) ElMessage.success('已删除所选平台的发布记录与安装包')
  })
}

function removeVersion() {
  const row = pendingVersionDelete.value
  pendingVersionDelete.value = null
  if (!row) return
  void runTask(busy, async () => {
    const result = await deleteReleaseVersion({ version: row.version, channel: row.channel })
    if (detail.value?.key === row.key) detail.value = null
    await load()
    if (!disposed) ElMessage.success(`已删除 ${row.version} 全部 ${result.deleted} 个平台的发布记录与安装包`)
  })
}

function applyQuery() {
  query.value = { search: search.value.trim(), platform: platformFilter.value }
  page.value = 1
}

function resetQuery() {
  filter.value = 'all'
  search.value = ''
  platformFilter.value = ''
  applyQuery()
}

function removeFilter(key: string) {
  if (key === 'status') filter.value = 'all'
  if (key === 'platform') platformFilter.value = ''
  applyQuery()
}

function applyFilters() {
  applyQuery()
  filterOpen.value = false
}

function resetFilters() {
  resetQuery()
  filterOpen.value = false
}

onMounted(() => {
  refresh()
  window.addEventListener('beforeunload', protectUpload)
})

onUnmounted(() => {
  disposed = true
  controller?.abort()
  window.removeEventListener('beforeunload', protectUpload)
})
</script>

<style scoped lang="scss">
.release-scroll {
  max-height: 62vh;
  overflow-y: auto;
  padding-right: 6px;
}

.release-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 16px;

  .span-all {
    grid-column: 1 / -1;
  }
}

.mandatory-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.release-platforms {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  margin-top: 8px;
}

.release-platform {
  padding: 14px;
  border: 1px solid var(--border);
  border-radius: 8px;
}

.file-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 8px;
}

.file-input {
  display: none;
}

.file-name {
  font-size: 12px;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-actions {
  display: flex;
  gap: 10px;
  margin-top: 10px;
}

.upload-progress {
  margin-top: 10px;
}

.asset-info {
  margin-top: 10px;
  font-size: 12px;

  p {
    margin: 2px 0;
    overflow-wrap: anywhere;
  }
}

.store-url {
  margin-top: 10px;
}

.release-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  flex-wrap: wrap;
}

.close-hint {
  color: var(--warning);
  font-size: 12px;
  margin-right: auto;
}

.detail-platform {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 14px;
  margin-bottom: 12px;

  h3 {
    margin: 0 0 8px;
    font-size: 15px;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  p {
    margin: 4px 0;
  }
}

.detail-actions {
  display: flex;
  gap: 10px;
  margin-top: 10px;
  flex-wrap: wrap;
}

@media (max-width: 900px) {
  .release-fields,
  .release-platforms {
    grid-template-columns: minmax(0, 1fr);
  }

  .release-fields .span-all {
    grid-column: auto;
  }
}

@media (max-width: 768px) {
  .release-scroll {
    max-height: none;
    padding-right: 0;
  }

  .file-row {
    flex-direction: column;
    align-items: stretch;
  }

  .file-name {
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .release-footer {
    align-items: stretch;
  }

  .release-footer > .text-muted,
  .release-footer .close-hint {
    width: 100%;
  }

  .release-footer .el-button {
    flex: 1 1 calc(50% - 5px);
    min-height: 44px;
    margin: 0;
  }

  .release-footer .el-button--primary {
    flex-basis: 100%;
    order: 2;
  }

  .release-footer .el-button:not(.el-button--primary) {
    order: 1;
  }
}
</style>

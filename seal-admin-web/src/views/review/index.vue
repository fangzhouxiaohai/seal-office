<template>
  <div class="page-container">
    <div class="page-head"><div><h1>{{ title }}</h1><p>{{ subtitle }}</p></div></div>

    <el-card shadow="never">
      <FilterBar
        v-model="query"
        placeholder="搜索标题、分类或说明"
        :count-text="`共 ${filtered.length} 条`"
        :active-filters="activeFilters"
        @open="filterOpen = true"
        @remove="removeFilter"
      >
        <template #inline>
          <div class="segment-tabs" role="tablist" aria-label="审核状态">
            <button
              v-for="tab in statusTabs"
              :key="tab.value"
              type="button"
              role="tab"
              :aria-selected="status === tab.value"
              :class="{ active: status === tab.value }"
              @click="status = tab.value"
            >
              {{ tab.label }} <span>{{ tab.count }}</span>
            </button>
          </div>
        </template>
      </FilterBar>

      <div v-if="!filtered.length" class="review-empty" v-loading="busy">暂无匹配的公开内容</div>
      <div v-else class="review-grid" v-loading="busy">
        <el-card v-for="item in pagedRows" :key="item.id" shadow="never" class="review-card">
          <div class="review-card__title">{{ item.title }}</div>
          <div class="review-card__meta">
            <span>{{ item.category || '未分类' }}</span>
            <el-tag effect="light" size="small">{{ statusLabels[item.status] || item.status }}</el-tag>
          </div>
          <p v-if="item.description" class="review-card__desc">{{ item.description }}</p>
          <el-button :disabled="busy" @click="openReview(item.id)">查看资料并审核</el-button>
        </el-card>
      </div>

      <div class="pagination-bar">
        <el-pagination
          v-model:current-page="page"
          :page-size="pageSize"
          :total="filtered.length"
          layout="total, prev, pager, next"
          background
        />
      </div>
    </el-card>

    <BottomSheet v-model="filterOpen" title="筛选审核状态">
      <div class="filter-status-list" role="tablist" aria-label="审核状态">
        <button
          v-for="tab in statusTabs"
          :key="tab.value"
          type="button"
          role="tab"
          :aria-selected="status === tab.value"
          :class="{ active: status === tab.value }"
          @click="status = tab.value"
        >
          <span>{{ tab.label }}</span>
          <span>{{ tab.count }}</span>
        </button>
      </div>
      <template #footer>
        <el-button @click="resetFilters">重置</el-button>
        <el-button type="primary" @click="filterOpen = false">应用筛选</el-button>
      </template>
    </BottomSheet>

    <el-dialog
      :model-value="Boolean(review)"
      title="公开内容审核"
      width="800px"
      :close-on-click-modal="false"
      @close="review = null"
    >
      <template v-if="review">
        <h2 class="review-dialog__title">{{ review.title }}</h2>
        <p class="review-dialog__status">状态：{{ statusLabels[review.status] || review.status }}</p>
        <p class="text-muted">仅显示用户主动公开的资料。</p>
        <div class="review-dialog__actions">
          <el-button :disabled="busy || review.status === 'withdrawn'" @click="download">下载公开原文件检查</el-button>
        </div>
        <pre class="review-dialog__text">{{ review.text || '没有文字预览，请下载原文件。' }}</pre>
      </template>
      <template #footer>
        <template v-if="review && canReview">
          <el-button
            type="primary"
            :disabled="busy || ['withdrawn', 'approved'].includes(review.status)"
            @click="decide('approved')"
          >
            通过并公开
          </el-button>
          <el-button
            type="warning"
            :disabled="busy || ['withdrawn', 'rejected'].includes(review.status)"
            @click="decide('rejected')"
          >
            拒绝发布
          </el-button>
          <el-button type="danger" :disabled="busy || review.status === 'withdrawn'" @click="confirmWithdraw">
            下架
          </el-button>
        </template>
        <el-button @click="review = null">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { ElMessageBox } from 'element-plus'
import FilterBar from '@/components/FilterBar.vue'
import BottomSheet from '@/components/BottomSheet.vue'
import { downloadPublication, fetchOverview, fetchPublication, reviewPublication } from '@/api/admin'
import { runTask } from '@/utils/run'
import { useUserStore } from '@/stores/user'
import type { Publication, PublicationDetail } from '@/types'

const props = defineProps<{ section: 'template' | 'knowledge' | 'skin' }>()
const userStore = useUserStore()

const titles: Record<string, string> = {
  template: '演示模板审核',
  knowledge: '知识内容审核',
  skin: '皮肤审核'
}
const subtitles: Record<string, string> = {
  template: '审核用户提交的演示模板，通过后进入模板库；拒绝需填写原因并通知提交者',
  knowledge: '审核用户上传的知识资料；通过后参与 AI 检索，拒绝或下架后立即从知识库移除',
  skin: '审核用户提交的编辑器皮肤；通过后上架皮肤市场，客户端下载后立即生效'
}
const title = computed(() => titles[props.section])
const subtitle = computed(() => subtitles[props.section])

const statusLabels: Record<string, string> = {
  pending: '待审核',
  approved: '已公开',
  rejected: '已拒绝',
  withdrawn: '已撤回'
}

const rows = ref<Publication[]>([])
const busy = ref(false)
const query = ref('')
const status = ref('all')
const page = ref(1)
const pageSize = 12
const filterOpen = ref(false)
const review = ref<(Publication & Partial<PublicationDetail>) | null>(null)
// 防止详情请求在组件卸载或会话变更后回填
let reviewEpoch = 0

const canReview = computed(() => userStore.hasPerm(`${props.section}:review`))

const activeFilters = computed(() => {
  if (status.value === 'all') return []
  return [{ key: 'status', label: statusLabels[status.value] || status.value }]
})

// 状态页签带上当前分类下的数量
const statusTabs = computed(() =>
  [{ value: 'all', label: '全部' }, ...Object.entries(statusLabels).map(([value, label]) => ({ value, label }))].map(
    (tab) => ({
      ...tab,
      count: rows.value.filter(
        (row) => row.kind === props.section && (tab.value === 'all' || row.status === tab.value)
      ).length
    })
  )
)

const filtered = computed(() => {
  const text = query.value.trim().toLowerCase()
  return rows.value.filter(
    (row) =>
      row.kind === props.section &&
      (status.value === 'all' || row.status === status.value) &&
      [row.title, row.category, row.description].join(' ').toLowerCase().includes(text)
  )
})

const pagedRows = computed(() => filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize))

watch([query, status], () => {
  page.value = 1
})

function removeFilter() {
  status.value = 'all'
}

function resetFilters() {
  query.value = ''
  status.value = 'all'
  page.value = 1
  filterOpen.value = false
}

function refresh() {
  void runTask(busy, async () => {
    const result = await fetchOverview()
    if (!Array.isArray(result.publications)) throw new Error(`无权查看${title.value}`)
    rows.value = result.publications
  })
}

function openReview(id: string) {
  const requestId = ++reviewEpoch
  void runTask(busy, async () => {
    const detail = await fetchPublication(id)
    const item = rows.value.find((row) => row.id === id)
    if (!item) throw new Error('所选公开资料已不存在，请刷新列表')
    if (detail.id !== item.id) throw new Error('资料详情与所选记录不一致')
    if (requestId === reviewEpoch) review.value = { ...item, ...detail, status: item.status }
  })
}

function decide(next: 'approved' | 'rejected' | 'withdrawn') {
  void runTask(busy, async () => {
    if (!review.value) return
    await reviewPublication(review.value.id, next)
    review.value = null
    await reload()
  })
}

async function reload() {
  const result = await fetchOverview()
  rows.value = result.publications || []
}

async function confirmWithdraw() {
  try {
    await ElMessageBox.confirm('下架会清除该公开资料的原文件，操作后无法从后台恢复。确定继续吗？', '确认下架公开资料', {
      type: 'warning',
      confirmButtonText: '确认下架',
      cancelButtonText: '取消'
    })
  } catch {
    return
  }
  decide('withdrawn')
}

function download() {
  void runTask(busy, async () => {
    if (!review.value) return
    await downloadPublication(review.value.id, review.value.name || review.value.title)
  })
}

onMounted(refresh)
onUnmounted(() => {
  reviewEpoch++
  review.value = null
})
</script>

<style scoped lang="scss">
.review-empty {
  padding: 48px 16px;
  color: var(--text-3);
  text-align: center;
}

.review-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 12px;
}

.review-card {
  min-width: 0;

  :deep(.el-card__body) {
    display: flex;
    flex-direction: column;
    height: 100%;
    gap: 10px;
  }

  .el-button {
    margin-top: auto;
    align-self: flex-start;
  }
}

.review-card__title {
  display: -webkit-box;
  overflow: hidden;
  color: var(--text-1);
  font-size: 15px;
  font-weight: 600;
  line-height: 1.45;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.review-card__meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  color: var(--text-3);
  font-size: 12px;
}

.review-card__desc {
  display: -webkit-box;
  min-height: 34px;
  margin: 0;
  overflow: hidden;
  color: var(--text-2);
  font-size: 12px;
  line-height: 1.55;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.review-dialog__title {
  margin: 0 0 8px;
  color: var(--text-1);
  font-size: 18px;
  line-height: 1.4;
}

.review-dialog__status {
  margin: 0 0 4px;
  color: var(--text-2);
  font-size: 13px;
}

.review-dialog__actions {
  margin: 12px 0;
}

.review-dialog__text {
  max-height: 40vh;
  margin: 0;
  padding: 16px;
  overflow: auto;
  color: var(--text-1);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.65;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: var(--surface-muted);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

.filter-status-list {
  display: flex;
  flex-direction: column;
  gap: 8px;

  button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 48px;
    padding: 0 14px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text-1);
    font-size: 14px;
    cursor: pointer;
  }

  button.active {
    border-color: var(--brand);
    background: var(--brand-soft);
    color: var(--brand-active);
    font-weight: 500;
  }

  button span:last-child {
    color: var(--text-3);
    font-size: 12px;
  }
}

@media (max-width: 768px) {
  .review-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .review-card :deep(.el-card__body) {
    gap: 12px;
  }

  .review-card .el-button {
    width: 100%;
    margin-top: 2px;
  }

  .review-dialog__text {
    max-height: none;
  }
}
</style>
<template>
  <div class="page-container">
    <header class="page-heading">
      <div>
        <h1>操作记录</h1>
      </div>
      <div class="page-actions">
        <el-button :loading="busy" :icon="Refresh" aria-label="刷新" @click="refresh">刷新</el-button>
      </div>
    </header>

    <el-card shadow="never">
      <FilterBar
        v-model="query"
        placeholder="搜索账号、动作或记录"
        :count-text="`共 ${filtered.length} 条记录`"
        :active-filters="activeFilters"
        @open="filterOpen = true"
        @remove="removeFilter"
      >
        <template #inline>
          <el-select v-model="action" aria-label="动作筛选" style="width: 180px">
            <el-option v-for="item in actionOptions" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </template>
      </FilterBar>

      <el-table v-loading="busy" :data="pagedRows" class="desktop-table">
        <el-table-column label="时间" width="170">
          <template #default="{ row }">{{ stamp(row.time) }}</template>
        </el-table-column>
        <el-table-column label="操作账号" width="150">
          <template #default="{ row }">{{ actorLabel(row) }}</template>
        </el-table-column>
        <el-table-column label="动作" width="140">
          <template #default="{ row }">{{ actionLabels[row.action] || row.action }}</template>
        </el-table-column>
        <el-table-column label="记录" min-width="260">
          <template #default="{ row }">
            <ClickText :text="auditDetail(row)" />
          </template>
        </el-table-column>
      </el-table>

      <div v-if="pagedRows.length" class="mobile-record-list">
        <article v-for="row in pagedRows" :key="`${row.time}-${row.user_id}-${row.action}`" class="record-card">
          <div class="record-card__head">
            <div>
              <div class="record-card__title">{{ actorLabel(row) }}</div>
              <div class="record-card__meta">{{ stamp(row.time) }}</div>
            </div>
            <el-tag effect="plain">{{ actionLabels[row.action] || row.action }}</el-tag>
          </div>
          <dl v-if="auditDetail(row) !== '—'" class="record-card__facts">
            <div class="record-card__fact" style="grid-column: 1 / -1">
              <dt>记录</dt>
              <dd>{{ auditDetail(row) }}</dd>
            </div>
          </dl>
        </article>
      </div>

      <div v-if="!pagedRows.length" class="mobile-empty">暂无匹配的操作记录</div>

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

    <BottomSheet v-model="filterOpen" title="筛选操作记录">
      <el-form label-position="top">
        <el-form-item label="动作">
          <el-select v-model="action" style="width: 100%">
            <el-option v-for="item in actionOptions" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="resetFilters">重置</el-button>
        <el-button type="primary" @click="filterOpen = false">应用筛选</el-button>
      </template>
    </BottomSheet>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Refresh } from '@element-plus/icons-vue'
import FilterBar from '@/components/FilterBar.vue'
import BottomSheet from '@/components/BottomSheet.vue'
import ClickText from '@/components/ClickText.vue'
import { fetchOverview } from '@/api/admin'
import { runTask } from '@/utils/run'
import { stamp } from '@/utils/format'
import { actionLabels, auditDetail } from '@/utils/auditText'
import type { AuditRow, CloudUser } from '@/types'

const rows = ref<AuditRow[]>([])
const users = ref<CloudUser[]>([])
const busy = ref(false)
const query = ref('')
const action = ref('all')
const page = ref(1)
const pageSize = 20
const filterOpen = ref(false)

// 动作下拉按当前记录中实际出现的类型生成
const actionOptions = computed(() => [
  { label: '全部动作', value: 'all' },
  ...Array.from(new Set(rows.value.map((row) => row.action))).map((value) => ({
    value,
    label: actionLabels[value] || value
  }))
])

const activeFilters = computed(() => {
  if (action.value === 'all') return []
  return [{ key: 'action', label: actionLabels[action.value] || action.value }]
})

const phoneOf = (userId: string) => users.value.find((user) => user.id === userId)?.phone || userId

const actorLabel = (row: AuditRow) => (row.user_id === 'admin' ? '管理员' : phoneOf(row.user_id))

const filtered = computed(() => {
  const text = query.value.trim().toLowerCase()
  return rows.value.filter((row) => {
    if (action.value !== 'all' && row.action !== action.value) return false
    if (!text) return true
    return [
      row.user_id,
      actorLabel(row),
      row.action,
      actionLabels[row.action],
      row.detail,
      auditDetail(row),
      stamp(row.time)
    ]
      .join(' ')
      .toLowerCase()
      .includes(text)
  })
})

const pagedRows = computed(() => filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize))

watch([query, action], () => {
  page.value = 1
})

function removeFilter() {
  action.value = 'all'
}

function resetFilters() {
  query.value = ''
  action.value = 'all'
  page.value = 1
  filterOpen.value = false
}

function refresh() {
  void runTask(busy, async () => {
    const result = await fetchOverview()
    if (!Array.isArray(result.audit)) throw new Error('无权查看操作记录')
    rows.value = result.audit
    users.value = result.users || []
  })
}

onMounted(refresh)
</script>
<template>
  <div class="page-container">
    <header class="page-heading">
      <div>
        <h1>用户管理</h1>
      </div>
      <div class="page-actions">
        <el-button :loading="busy" :icon="Refresh" aria-label="刷新" @click="refresh">刷新</el-button>
      </div>
    </header>

    <el-card shadow="never">
      <FilterBar
        v-model="query"
        placeholder="搜索手机号或账号标识"
        :count-text="`共 ${filtered.length} 个账号`"
        :show-filter="false"
      />

      <el-table v-loading="busy" :data="pagedRows" row-key="id" class="desktop-table">
        <el-table-column prop="phone" label="手机号" min-width="130" />
        <el-table-column label="账号标识" min-width="200">
          <template #default="{ row }">
            <ClickText :text="row.id" />
          </template>
        </el-table-column>
        <el-table-column label="云空间" width="90" align="center">
          <template #default="{ row }">
            <el-tag :type="row.enabled ? 'success' : 'info'" effect="light">
              {{ row.enabled ? '已开通' : '关闭' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="自动保存" width="90" align="center">
          <template #default="{ row }">{{ row.autosave ? '开启' : '关闭' }}</template>
        </el-table-column>
        <el-table-column label="注册时间" width="170">
          <template #default="{ row }">{{ stamp(row.created) }}</template>
        </el-table-column>
        <el-table-column label="最后一次操作" width="170">
          <template #default="{ row }">{{ stamp(row.lastAction) }}</template>
        </el-table-column>
        <el-table-column label="实际占用" width="110" align="right">
          <template #default="{ row }">{{ sizeMB(row.used) }} MB</template>
        </el-table-column>
      </el-table>

      <div v-if="pagedRows.length" class="mobile-record-list">
        <article v-for="row in pagedRows" :key="row.id" class="record-card">
          <div class="record-card__head">
            <div>
              <div class="record-card__title">{{ row.phone }}</div>
              <div class="record-card__meta">{{ row.id }}</div>
            </div>
            <el-tag :type="row.enabled ? 'success' : 'info'" effect="light">
              {{ row.enabled ? '已开通' : '关闭' }}
            </el-tag>
          </div>
          <dl class="record-card__facts">
            <div class="record-card__fact"><dt>自动保存</dt><dd>{{ row.autosave ? '开启' : '关闭' }}</dd></div>
            <div class="record-card__fact"><dt>实际占用</dt><dd>{{ sizeMB(row.used) }} MB</dd></div>
            <div class="record-card__fact"><dt>注册时间</dt><dd>{{ stamp(row.created) }}</dd></div>
            <div class="record-card__fact"><dt>最后操作</dt><dd>{{ stamp(row.lastAction) }}</dd></div>
          </dl>
        </article>
      </div>

      <div v-if="!pagedRows.length" class="mobile-empty">暂无匹配的账号</div>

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
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Refresh } from '@element-plus/icons-vue'
import FilterBar from '@/components/FilterBar.vue'
import ClickText from '@/components/ClickText.vue'
import { fetchOverview } from '@/api/admin'
import { runTask } from '@/utils/run'
import { sizeMB, stamp } from '@/utils/format'
import type { CloudUser } from '@/types'

const rows = ref<CloudUser[]>([])
const busy = ref(false)
const query = ref('')
const page = ref(1)
const pageSize = 20

// 按最近一次操作时间倒排，再按搜索词过滤
const filtered = computed(() => {
  const text = query.value.trim().toLowerCase()
  return [...rows.value]
    .sort((a, b) => (Number(b.lastAction) || 0) - (Number(a.lastAction) || 0))
    .filter((user) => !text || `${user.phone} ${user.id}`.toLowerCase().includes(text))
})

const pagedRows = computed(() => filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize))

watch(query, () => {
  page.value = 1
})

function refresh() {
  void runTask(busy, async () => {
    const result = await fetchOverview()
    if (!Array.isArray(result.users)) throw new Error('无权查看用户管理')
    rows.value = result.users
  })
}

onMounted(refresh)
</script>
<template>
  <el-card shadow="never" class="chart-card">
    <template #header>
      <div class="chart-head">
        <div class="chart-head__text">
          <span class="chart-title">{{ title }}</span>
          <span v-if="subtitle" class="chart-subtitle">{{ subtitle }}</span>
        </div>
        <slot name="extra" />
      </div>
    </template>
    <div v-if="empty" class="chart-empty" :style="{ height: height + 'px' }">
      <span>{{ emptyText }}</span>
    </div>
    <v-chart v-else-if="option" class="chart-body" :style="{ height: height + 'px' }" :option="option" autoresize />
    <slot />
  </el-card>
</template>

<script setup lang="ts">
import VChart from 'vue-echarts'
import '@/utils/charts'

withDefaults(
  defineProps<{
    title: string
    subtitle?: string
    option?: Record<string, any>
    height?: number
    empty?: boolean
    emptyText?: string
  }>(),
  { height: 280, empty: false, emptyText: '暂无数据' }
)
</script>

<style scoped lang="scss">
.chart-card {
  height: 100%;
  min-width: 0;
}

.chart-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.chart-head__text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.chart-title {
  color: var(--text-1);
  font-size: 15px;
  font-weight: 600;
}

.chart-subtitle {
  margin-top: 2px;
  color: var(--text-3);
  font-size: 12px;
  line-height: 1.45;
}

.chart-body {
  width: 100%;
}

.chart-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-3);
  font-size: 13px;
  border-radius: var(--radius-sm);
  background: var(--surface-muted);
}

@media (max-width: 768px) {
  .chart-body,
  .chart-empty {
    height: 180px !important;
  }
}
</style>
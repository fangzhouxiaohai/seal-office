<template>
  <div class="filter-bar">
    <div class="filter-bar__search">
      <el-input
        :model-value="modelValue"
        :placeholder="placeholder"`n        :aria-label="placeholder"
        clearable
        @update:model-value="$emit('update:modelValue', $event)"
        @keyup.enter="$emit('search')"
      />
    </div>
    <div class="filter-bar__inline">
      <slot name="inline" />
    </div>
    <button v-if="showFilter" type="button" class="filter-trigger" aria-haspopup="dialog" @click="$emit('open')">
      <el-icon aria-hidden="true"><Filter /></el-icon>
      筛选
      <span v-if="activeFilters.length" class="filter-trigger__count">{{ activeFilters.length }}</span>
    </button>
    <span v-if="countText" class="filter-bar__count">{{ countText }}</span>
  </div>
  <div v-if="activeFilters.length" class="filter-chips" aria-label="已选筛选条件">
    <button
      v-for="item in activeFilters"
      :key="item.key"
      type="button"
      class="filter-chip"
      :aria-label="`移除筛选条件：${item.label}`"
      @click="$emit('remove', item.key)"
    >
      {{ item.label }}
      <span class="filter-chip__remove" aria-hidden="true">×</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { Filter } from '@element-plus/icons-vue'

withDefaults(
  defineProps<{
    modelValue: string
    placeholder: string
    countText?: string
    activeFilters?: { key: string; label: string }[]
    showFilter?: boolean
  }>(),
  { activeFilters: () => [], showFilter: true }
)

defineEmits<{
  'update:modelValue': [value: string]
  open: []
  search: []
  remove: [key: string]
}>()
</script>

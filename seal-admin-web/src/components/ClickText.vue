<template>
  <el-popover
    trigger="click"
    placement="top"
    :width="280"
    :show-after="0"
    :hide-after="0"
    popper-class="click-text-popover"
  >
    <template #reference>
      <button type="button" class="click-text" :aria-label="`展开完整内容：${text}`">{{ text }}</button>
    </template>
    <p class="click-text-popover__content">{{ text }}</p>
  </el-popover>
</template>

<script setup lang="ts">
defineProps<{ text: string }>()
</script>

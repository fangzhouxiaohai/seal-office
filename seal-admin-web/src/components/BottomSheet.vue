<template>
  <el-drawer
    v-model="open"
    direction="btt"
    :with-header="false"
    size="auto"`n    :title="title"
    append-to-body
    class="bottom-sheet"
    :close-on-click-modal="true"
  >
    <div class="bottom-sheet__head">
      <h3>{{ title }}</h3>
      <button type="button" class="bottom-sheet__close" aria-label="关闭" @click="open = false">×</button>
    </div>
    <div class="bottom-sheet__body">
      <slot />
    </div>
    <div v-if="$slots.footer" class="bottom-sheet__foot">
      <slot name="footer" />
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ modelValue: boolean; title: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

const open = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value)
})
</script>

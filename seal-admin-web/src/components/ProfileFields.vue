<template>
  <el-form-item label="昵称">
    <el-input v-model="nickname" maxlength="32" clearable />
  </el-form-item>
  <el-form-item label="头像">
    <div class="avatar-editor">
      <el-avatar :src="avatar || undefined" :size="48">{{ (nickname || username).slice(0, 1) }}</el-avatar>
      <input ref="picker" hidden type="file" accept="image/jpeg,image/png,image/webp" @change="selectImage" />
      <el-button :loading="reading" @click="picker?.click()">上传头像</el-button>
      <el-button v-if="avatar" link :disabled="reading" @click="avatar = ''">移除</el-button>
    </div>
  </el-form-item>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { ElMessage } from 'element-plus'

defineProps<{ username: string }>()
const avatar = defineModel<string>('avatar', { required: true })
const nickname = defineModel<string>('nickname', { required: true })
const reading = defineModel<boolean>('reading', { required: true })
const picker = ref<HTMLInputElement>()

let disposed = false
onBeforeUnmount(() => {
  disposed = true
  reading.value = false
})

async function selectImage(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
    ElMessage.error('请选择不超过 5 兆的 JPG、PNG 或 WebP 图片')
    return
  }
  reading.value = true
  let bitmap: ImageBitmap | undefined
  try {
    bitmap = await createImageBitmap(file)
    if (disposed) return
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 192
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 192, 192)
    const size = Math.min(bitmap.width, bitmap.height)
    ctx.drawImage(bitmap, (bitmap.width - size) / 2, (bitmap.height - size) / 2, size, size, 0, 0, 192, 192)
    avatar.value = canvas.toDataURL('image/jpeg', 0.9)
  } catch {
    if (!disposed) ElMessage.error('图片无法读取，请选择其他头像')
  } finally {
    bitmap?.close()
    if (!disposed) reading.value = false
  }
}
</script>

<style scoped>
.avatar-editor { display: flex; align-items: center; gap: 12px; }
</style>

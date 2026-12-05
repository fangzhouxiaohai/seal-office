<template>
  <div class="error-page">
    <div class="error-code">403</div>
    <p class="error-text">当前账号没有访问该页面的权限</p>
    <el-button type="primary" @click="router.push('/')">返回首页</el-button>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router'

const router = useRouter()
</script>

<style scoped>
.error-page {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  background: var(--bg-page);
}

.error-code {
  font-size: 40px;
  font-weight: 600;
  color: var(--brand);
  letter-spacing: -0.02em;
}

.error-text {
  color: var(--text-2);
  margin: 0 0 8px;
}
</style>

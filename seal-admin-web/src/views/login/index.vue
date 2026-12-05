<template>
  <div class="login-page">
    <section class="brand-panel">
      <div class="brand-inner">
        <header class="brand-head">
          <img :src="logoUrl" alt="海豹办公" class="logo-img" />
          <div class="logo-text">
            <strong>海豹办公</strong>
            <span>云端管理</span>
          </div>
        </header>

        <div class="brand-main">
          <h1>云端管理</h1>
          <p>账号、内容审核、文档转换与版本发布。</p>
        </div>

        <footer class="brand-foot">管理员专用入口</footer>
      </div>
    </section>

    <section class="form-panel">
      <div class="form-inner">
        <div class="mobile-brand">
          <img :src="logoUrl" alt="海豹办公" class="logo-img logo-img--sm" />
          <strong>海豹办公云端管理</strong>
        </div>

        <div class="form-head">
          <h2>管理员登录</h2>
        </div>

        <el-form
          ref="formRef"
          :model="form"
          :rules="rules"
          class="login-form"
          label-position="top"
          @keyup.enter="submit"
        >
          <el-form-item label="管理员账号" prop="username">
            <el-input
              v-model="form.username"
              clearable
              autocomplete="username"
            />
          </el-form-item>
          <el-form-item label="密码" prop="password">
            <el-input
              v-model="form.password"
              type="password"
              show-password
              autocomplete="current-password"
            />
          </el-form-item>

          <div class="form-extra">
            <el-checkbox v-model="remember">记住账号</el-checkbox>
            <span class="forgot">连续输错将临时锁定</span>
          </div>

          <el-button
            class="submit-btn"
            type="primary"
            :loading="loading"
            @click="submit"
          >
            {{ loading ? '登录中…' : '登录' }}
          </el-button>
        </el-form>

        <div class="copyright">
          海豹办公云端管理后台
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { useUserStore } from '@/stores/user'
import { registerDynamicRoutes } from '@/router'

const route = useRoute()
const router = useRouter()
const userStore = useUserStore()

const REMEMBER_KEY = 'seal_admin_login_username'

// Logo 位于 public 目录，按部署基础路径拼接
const logoUrl = import.meta.env.BASE_URL + 'seal-logo.png'

const formRef = ref<FormInstance>()
const loading = ref(false)
const remember = ref(false)
const form = reactive({ username: '', password: '' })

const rules: FormRules = {
  username: [{ required: true, message: '请输入管理员账号', trigger: 'blur' }],
  password: [{ required: true, message: '请输入密码', trigger: 'blur' }]
}

// 回填上次登录的账号
const savedName = localStorage.getItem(REMEMBER_KEY)
if (savedName) {
  form.username = savedName
  remember.value = true
}

async function submit() {
  if (!formRef.value) return
  const valid = await formRef.value.validate().catch(() => false)
  if (!valid) return

  loading.value = true
  try {
    await userStore.login({ username: form.username.trim(), password: form.password })
    registerDynamicRoutes()
    if (remember.value) {
      localStorage.setItem(REMEMBER_KEY, form.username.trim())
    } else {
      localStorage.removeItem(REMEMBER_KEY)
    }
    ElMessage.success('登录成功')
    const redirect = (route.query.redirect as string) || '/'
    router.push(redirect)
  } catch {
    // 错误提示已由请求拦截器统一处理
  } finally {
    loading.value = false
  }
}
</script>

<style scoped lang="scss">
.login-page {
  display: flex;
  min-height: 100dvh;
  background: var(--bg-page);
}

/* ============ 左侧品牌区 ============ */
.brand-panel {
  flex: 1 1 46%;
  min-width: 320px;
  color: var(--text-1);
  background: var(--brand-soft);
  border-right: 1px solid #ddd8ff;
}

.brand-inner {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  height: 100%;
  max-width: 640px;
  padding: 48px clamp(40px, 6vw, 80px);
}

.brand-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.logo-img {
  width: 40px;
  height: 40px;
  border-radius: 9px;
  object-fit: contain;
}

.logo-img--sm {
  width: 34px;
  height: 34px;
  border-radius: 8px;
}

.logo-text {
  display: flex;
  flex-direction: column;
  line-height: 1.35;

  strong {
    color: var(--text-1);
    font-size: 16px;
    font-weight: 600;
  }

  span {
    color: var(--text-3);
    font-size: 12px;
  }
}

.brand-main {
  margin: 32px 0;

  h1 {
    max-width: 12ch;
    margin: 0 0 16px;
    font-size: clamp(32px, 3.2vw, 44px);
    line-height: 1.2;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  p {
    max-width: 34ch;
    margin: 0;
    color: var(--text-2);
    font-size: 15px;
    line-height: 1.8;
  }
}

.brand-foot {
  padding-top: 20px;
  border-top: 1px solid #d8d2ff;
  color: var(--text-3);
  font-size: 12px;
}

/* ============ 右侧表单区 ============ */
.form-panel {
  flex: 1 1 54%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 40px 24px;
  background: var(--surface);
}

.form-inner {
  width: 100%;
  max-width: 360px;
}

.mobile-brand {
  display: none;
  align-items: center;
  gap: 10px;
  margin-bottom: 32px;

  strong {
    color: var(--text-1);
    font-size: 16px;
    font-weight: 600;
  }
}

.form-head {
  margin-bottom: 24px;

  h2 {
    margin: 0;
    color: var(--text-1);
    font-size: 26px;
    line-height: 1.35;
    font-weight: 600;
    letter-spacing: -0.01em;
  }
}

.login-form {
  :deep(.el-form-item) {
    margin-bottom: 18px;
  }

  :deep(.el-form-item__label) {
    margin-bottom: 6px;
    color: var(--text-2);
    font-size: 13px;
    font-weight: 500;
    line-height: 1.4;
  }

  :deep(.el-input__wrapper) {
    min-height: 44px;
    padding: 0 12px;
    border-radius: var(--radius-sm);
    background: var(--surface);
    box-shadow: 0 0 0 1px var(--border-strong) inset;
    transition: box-shadow 0.15s ease;
  }

  :deep(.el-input__wrapper:hover) {
    box-shadow: 0 0 0 1px var(--border-strong) inset;
  }

  :deep(.el-input__wrapper.is-focus) {
    box-shadow: 0 0 0 2px var(--brand) inset;
  }

  :deep(.el-input__inner) {
    height: 42px;
    font-size: 14px;
  }
}

.form-extra {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 2px 0 20px;

  :deep(.el-checkbox__label) {
    color: var(--text-2);
    font-size: 13px;
  }
}

.forgot {
  color: var(--text-3);
  font-size: 12px;
}

.submit-btn {
  width: 100%;
  height: 46px;
  border: 0;
  border-radius: var(--radius-sm);
  background: var(--brand);
  color: #fff;
  font-size: 15px;
  font-weight: 500;
  letter-spacing: 0;
  box-shadow: none;
  transition: background 0.15s ease;

  &:hover:not(.is-loading) {
    background: var(--brand-hover);
  }

  &:active:not(.is-loading) {
    background: var(--brand-active);
  }
}

.copyright {
  margin-top: 28px;
  color: var(--text-3);
  font-size: 12px;
  text-align: center;
}

/* ============ 响应式 ============ */
@media (max-width: 860px) {
  .brand-panel {
    display: none;
  }

  .form-panel {
    flex-basis: 100%;
    background: var(--bg-page);
  }

  .form-inner {
    max-width: 420px;
    padding: 24px 20px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }

  .mobile-brand {
    display: flex;
  }
}

@media (max-width: 480px) {
  .form-panel {
    align-items: flex-start;
    padding: 0;
    background: var(--surface);
  }

  .form-inner {
    max-width: none;
    min-height: 100dvh;
    padding: 28px 20px;
    border: 0;
    border-radius: 0;
  }

  .form-head h2 {
    font-size: 24px;
  }

  .login-form :deep(.el-input__inner) {
    font-size: 16px;
  }
}
</style>
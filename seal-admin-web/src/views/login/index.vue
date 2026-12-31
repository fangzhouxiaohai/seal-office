<template>
  <div class="login-page">
    <section class="login-brand">
      <div class="login-grid"></div>
      <header class="lb-head">
        <img :src="logoUrl" alt="海豹办公" />
        <div>
          <b>海豹办公</b>
          <span>云端管理后台</span>
        </div>
      </header>

      <div class="lb-main">
        <span class="tag"><el-icon><Lock /></el-icon>管理员专用入口</span>
        <h1>把云端运营，<br />装进一块清晰的工作台。</h1>
        <p>账号、内容审核、文档转换、版本发布，以及 VIP 会员与 AI 模型配置，统一在一个后台完成。</p>
        <div class="lb-feats">
          <div class="lb-feat"><el-icon><Odometer /></el-icon>数据概览与趋势</div>
          <div class="lb-feat"><el-icon><MagicStick /></el-icon>海豹 AI 模型配置</div>
          <div class="lb-feat"><el-icon><Trophy /></el-icon>VIP 套餐与会员</div>
          <div class="lb-feat"><el-icon><Upload /></el-icon>版本发布与下载</div>
        </div>
      </div>

      <footer class="lb-foot"><el-icon><Lock /></el-icon>管理后台操作将记录日志，请使用管理员账号登录</footer>
    </section>

    <section class="login-form-panel">
      <div class="login-box">
        <div class="form-head">
          <h2>管理员登录</h2>
          <div class="sub">使用云端管理账号继续</div>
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
            <el-input v-model="form.username" clearable autocomplete="username" placeholder="请输入管理员账号">
              <template #prefix><el-icon><User /></el-icon></template>
            </el-input>
          </el-form-item>
          <el-form-item label="密码" prop="password">
            <el-input
              v-model="form.password"
              type="password"
              show-password
              autocomplete="current-password"
              placeholder="请输入密码"
            >
              <template #prefix><el-icon><Lock /></el-icon></template>
            </el-input>
          </el-form-item>

          <div class="form-extra">
            <el-checkbox v-model="remember">记住账号</el-checkbox>
            <span class="warn">连续输错 5 次将临时锁定 15 分钟</span>
          </div>

          <el-button class="submit-btn" type="primary" :loading="loading" @click="submit">
            {{ loading ? '登录中…' : '登录' }}
            <el-icon v-if="!loading"><Right /></el-icon>
          </el-button>
        </el-form>

        <div class="login-secure">
          <el-icon><CircleCheck /></el-icon>
          登录后按角色授予菜单与操作权限，所有敏感操作写入操作记录。
        </div>
        <div class="login-foot">海豹办公云端管理后台 · seal.xingmasoft.com</div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { CircleCheck, Lock, MagicStick, Odometer, Right, Trophy, Upload, User } from '@element-plus/icons-vue'
import { useUserStore } from '@/stores/user'
import { registerDynamicRoutes } from '@/router'

const route = useRoute()
const router = useRouter()
const userStore = useUserStore()

const REMEMBER_KEY = 'seal_admin_login_username'
const logoUrl = import.meta.env.BASE_URL + 'seal-logo.png'

const formRef = ref<FormInstance>()
const loading = ref(false)
const remember = ref(false)
const form = reactive({ username: '', password: '' })

const rules: FormRules = {
  username: [{ required: true, message: '请输入管理员账号', trigger: 'blur' }],
  password: [{ required: true, message: '请输入密码', trigger: 'blur' }]
}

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
  background: var(--surface);
}

/* ============ 左侧品牌区 ============ */
.login-brand {
  position: relative;
  flex: 0 0 43%;
  min-width: 360px;
  max-width: 620px;
  padding: 46px 54px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: #fff;
  background: linear-gradient(150deg, #1749bd 0%, #2b6cf6 48%, #5b8cff 100%);

  &::before {
    content: '';
    position: absolute;
    right: -160px;
    top: -140px;
    width: 520px;
    height: 520px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.08);
  }

  &::after {
    content: '';
    position: absolute;
    left: -120px;
    bottom: -180px;
    width: 480px;
    height: 480px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.06);
  }
}

.login-grid {
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(rgba(255, 255, 255, 0.045) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255, 255, 255, 0.045) 1px, transparent 1px);
  background-size: 36px 36px;
}

.lb-head {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 12px;

  img {
    width: 42px;
    height: 42px;
    border-radius: 12px;
    background: #fff;
    padding: 7px;
    object-fit: contain;
  }

  b {
    display: block;
    font-size: 17px;
    font-weight: 700;
    letter-spacing: 0.02em;
  }

  span {
    display: block;
    margin-top: 2px;
    font-size: 12px;
    opacity: 0.78;
  }
}

.lb-main {
  position: relative;
  z-index: 1;
  margin-top: 12vh;

  .tag {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 12px;
    border-radius: 14px;
    background: rgba(255, 255, 255, 0.16);
    font-size: 12px;
    font-weight: 500;
    backdrop-filter: blur(6px);
  }

  h1 {
    margin: 18px 0 0;
    font-size: clamp(30px, 2.6vw, 38px);
    line-height: 1.25;
    font-weight: 700;
    letter-spacing: 0.01em;
  }

  p {
    max-width: 430px;
    margin: 14px 0 0;
    font-size: 14px;
    line-height: 1.7;
    opacity: 0.82;
  }
}

.lb-feats {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  max-width: 460px;
  margin-top: 34px;
}

.lb-feat {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 12px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.11);
  font-size: 12.5px;
  font-weight: 500;

  .el-icon {
    font-size: 17px;
    opacity: 0.95;
  }
}

.lb-foot {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: auto;
  padding-top: 24px;
  font-size: 12px;
  opacity: 0.68;
}

/* ============ 右侧表单区 ============ */
.login-form-panel {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 40px 24px;
  background: var(--surface);
}

.login-box {
  width: 100%;
  max-width: 376px;
}

.form-head {
  margin-bottom: 24px;

  h2 {
    margin: 0;
    color: var(--text-1);
    font-size: 25px;
    font-weight: 700;
  }

  .sub {
    margin-top: 7px;
    color: var(--text-3);
    font-size: 13px;
  }
}

.login-form {
  :deep(.el-form-item) {
    margin-bottom: 18px;
  }

  :deep(.el-form-item__label) {
    margin-bottom: 7px;
    color: var(--text-2);
    font-size: 12.5px;
    font-weight: 500;
    line-height: 1.4;
  }

  :deep(.el-input__wrapper) {
    min-height: 44px;
    padding: 0 13px;
    border-radius: 10px;
    background: #fbfcfe;
    box-shadow: 0 0 0 1px var(--border) inset;
    transition: box-shadow 0.15s ease, background 0.15s ease;
  }

  :deep(.el-input__wrapper:hover) {
    box-shadow: 0 0 0 1px var(--border-strong) inset;
  }

  :deep(.el-input__wrapper.is-focus) {
    background: var(--surface);
    box-shadow: 0 0 0 1px var(--brand) inset, 0 0 0 3px rgba(43, 108, 246, 0.12);
  }

  :deep(.el-input__inner) {
    height: 42px;
    font-size: 13.5px;
  }

  :deep(.el-input__prefix) {
    color: var(--text-3);
    font-size: 16px;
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
    font-size: 12.5px;
  }
}

.warn {
  color: var(--text-3);
  font-size: 12px;
}

.submit-btn {
  width: 100%;
  height: 44px;
  border: 0;
  border-radius: 10px;
  background: var(--brand);
  color: #fff;
  font-size: 14.5px;
  font-weight: 600;
  box-shadow: 0 2px 6px rgba(30, 70, 180, 0.3);
  transition: background 0.15s ease;

  .el-icon {
    margin-left: 7px;
    transform: rotate(90deg);
  }

  &:hover:not(.is-loading) {
    background: var(--brand-hover);
  }

  &:active:not(.is-loading) {
    background: var(--brand-active);
  }
}

.login-secure {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 28px;
  padding: 9px 12px;
  border: 1px solid var(--rule);
  border-radius: 10px;
  background: #f7f9fc;
  color: var(--text-3);
  font-size: 11.5px;
  line-height: 1.5;

  .el-icon {
    flex: none;
    color: #6b8fe0;
    font-size: 15px;
  }
}

.login-foot {
  margin-top: 22px;
  text-align: center;
  color: var(--text-3);
  font-size: 11.5px;
  line-height: 1.7;
}

/* ============ 响应式 ============ */
@media (max-width: 1000px) {
  .login-brand {
    flex-basis: 40%;
    min-width: 300px;
    padding: 36px;
  }

  .lb-main {
    margin-top: 8vh;
  }
}

@media (max-width: 820px) {
  .login-page {
    background: var(--bg-page);
  }

  .login-brand {
    display: none;
  }

  .login-form-panel {
    background: transparent;
  }

  .login-box {
    max-width: 420px;
    padding: 28px 24px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    box-shadow: var(--shadow-card);
  }
}

@media (max-width: 480px) {
  .login-form-panel {
    align-items: flex-start;
    padding: 0;
  }

  .login-box {
    max-width: none;
    min-height: 100dvh;
    padding: 32px 20px;
    border: 0;
    border-radius: 0;
    box-shadow: none;
  }

  .login-form :deep(.el-input__inner) {
    font-size: 16px;
  }
}
</style>

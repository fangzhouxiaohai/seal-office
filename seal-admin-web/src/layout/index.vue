<template>
  <el-container class="layout">
    <el-aside :width="collapsed ? '68px' : '232px'" class="aside desktop-only" :class="{ collapsed }">
      <div class="logo">
        <img :src="logoUrl" alt="海豹办公" class="logo-img" />
        <div class="logo-text">
          <strong>海豹办公</strong>
          <span>云端管理</span>
        </div>
      </div>
      <el-scrollbar class="menu-scroll">
        <AppNav :menus="menus" :collapsed="collapsed" />
      </el-scrollbar>
      <div class="aside-foot">
        <span>云端管理后台</span>
        <a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">新ICP备2024014104号-7</a>
      </div>
    </el-aside>

    <el-container class="right-wrap">
      <el-header class="header">
        <div class="header-left">
          <button
            type="button"
            class="mobile-menu-button"
            aria-label="打开导航菜单"
            :aria-expanded="drawerOpen"
            @click="drawerOpen = true"
          >
            <el-icon><MenuIcon /></el-icon>
          </button>
          <button type="button" class="header-icon-button desktop-only"
            :aria-label="collapsed ? '展开侧栏' : '折叠侧栏'" :aria-expanded="!collapsed" @click="collapsed = !collapsed">
            <el-icon><Expand v-if="collapsed" /><Fold v-else /></el-icon>
          </button>
          <el-breadcrumb separator="/" class="desktop-breadcrumb">
            <el-breadcrumb-item :to="{ path: '/' }">首页</el-breadcrumb-item>
            <el-breadcrumb-item v-if="route.meta.title">{{ route.meta.title }}</el-breadcrumb-item>
          </el-breadcrumb>
          <span class="mobile-header-title">{{ route.meta.title }}</span>
        </div>

        <div class="header-right">
          <button type="button" class="header-icon-button" :aria-label="dark ? '切换到浅色模式' : '切换到暗黑模式'"
            :aria-pressed="dark" @click="dark = !dark">
            <el-icon><Sunny v-if="dark" /><Moon v-else /></el-icon>
          </button>
          <el-dropdown trigger="click" @command="handleCommand">
            <button type="button" class="user-info" aria-label="账号菜单">
              <el-avatar :size="28" class="avatar" :src="userStore.user?.avatar || undefined">{{ initials }}</el-avatar>
              <span class="username">{{ displayName }}</span>
              <el-icon class="user-chevron" aria-hidden="true"><ArrowDown /></el-icon>
            </button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item disabled>
                  <span class="role-text">{{ roleText }}</span>
                </el-dropdown-item>
                <el-dropdown-item command="profile" divided>
                  <el-icon><User /></el-icon> 个人资料
                </el-dropdown-item>
                <el-dropdown-item command="password">
                  <el-icon><Lock /></el-icon> 修改密码
                </el-dropdown-item>
                <el-dropdown-item command="logout">
                  <el-icon><SwitchButton /></el-icon> 退出登录
                </el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </el-header>

      <el-main class="main">
        <router-view v-slot="{ Component, route: childRoute }">
          <component :is="Component" :key="childRoute.fullPath" />
        </router-view>
      </el-main>
    </el-container>

    <el-drawer
      v-model="drawerOpen"
      direction="ltr"
      size="min(86vw, 320px)"
      :with-header="false"
      title="导航菜单"
      append-to-body
      class="mobile-drawer"
    >
      <div class="drawer-shell">
        <div class="drawer-head">
          <div class="logo">
            <img :src="logoUrl" alt="海豹办公" class="logo-img" />
            <div class="logo-text">
              <strong>海豹办公</strong>
              <span>云端管理</span>
            </div>
          </div>
          <button type="button" class="drawer-close" aria-label="关闭导航菜单" @click="drawerOpen = false">
            <el-icon><Close /></el-icon>
          </button>
        </div>
        <el-scrollbar class="drawer-scroll">
          <AppNav :menus="menus" mobile @navigate="drawerOpen = false" />
        </el-scrollbar>
        <div class="drawer-foot">
          <a class="drawer-icp" href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">新ICP备2024014104号-7</a>
          <div class="drawer-user">
            <el-avatar :size="32" class="avatar" :src="userStore.user?.avatar || undefined">{{ initials }}</el-avatar>
            <div>
              <strong>{{ displayName }}</strong>
              <span>{{ roleText }}</span>
            </div>
          </div>
          <el-button class="drawer-action" @click="openProfile">
            <el-icon><User /></el-icon> 个人资料
          </el-button>
          <el-button class="drawer-action" @click="drawerOpen = false; passwordVisible = true">
            <el-icon><Lock /></el-icon> 修改密码
          </el-button>
          <el-button class="drawer-action" @click="drawerOpen = false; doLogout()">
            <el-icon><SwitchButton /></el-icon> 退出登录
          </el-button>
        </div>
      </div>
    </el-drawer>

    <el-dialog v-model="profileVisible" title="个人资料" width="min(92vw, 420px)" destroy-on-close>
      <el-form label-position="top">
        <ProfileFields v-if="profileVisible" v-model:nickname="nickname" v-model:avatar="avatar" v-model:reading="reading"
          :username="userStore.user?.username || ''" />
      </el-form>
      <template #footer>
        <el-button @click="profileVisible = false">取消</el-button>
        <el-button type="primary" :disabled="reading" :loading="saving" @click="saveProfile">保存</el-button>
      </template>
    </el-dialog>
    <ChangePasswordDialog v-model="passwordVisible" />
  </el-container>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ArrowDown, Close, Expand, Fold, Moon, Sunny, User, Lock, Menu as MenuIcon, SwitchButton } from '@element-plus/icons-vue'
import ProfileFields from '@/components/ProfileFields.vue'
import { updateProfile } from '@/api/auth'
import { runTask } from '@/utils/run'
import { dark, collapsed } from '@/utils/appearance'
import AppNav from '@/components/AppNav.vue'
import ChangePasswordDialog from '@/components/ChangePasswordDialog.vue'
import { useUserStore } from '@/stores/user'
import { clearDynamicRoutes } from '@/router'

const route = useRoute()
const router = useRouter()
const userStore = useUserStore()

// Logo 位于 public 目录，按部署基础路径拼接
const logoUrl = import.meta.env.BASE_URL + 'seal-logo.png'

const menus = computed(() => userStore.menus)
const displayName = computed(() => userStore.displayName)
const initials = computed(() => (displayName.value || 'U').charAt(0).toUpperCase())
const roleText = computed(() =>
  userStore.user?.is_super ? '超级管理员' : userStore.roles.map((role) => role.name).join('、') || '未分配角色'
)

const drawerOpen = ref(false)
const passwordVisible = ref(false)

watch(
  () => route.path,
  () => {
    drawerOpen.value = false
  }
)

const profileVisible = ref(false)
const saving = ref(false)
const reading = ref(false)
const avatar = ref('')
const nickname = ref('')

function openProfile() {
  drawerOpen.value = false
  avatar.value = userStore.user?.avatar || ''
  nickname.value = displayName.value
  profileVisible.value = true
}

function saveProfile() {
  void runTask(saving, async () => {
    const response = await updateProfile({ nickname: nickname.value.trim(), avatar: avatar.value })
    if (!response.item?.user) throw new Error('个人资料保存结果不完整，请刷新核对')
    userStore.user = response.item.user
    profileVisible.value = false
    ElMessage.success('已保存')
  })
}

function handleCommand(command: string) {
  if (command === 'profile') return openProfile()
  if (command === 'password') {
    passwordVisible.value = true
  } else if (command === 'logout') {
    doLogout()
  }
}

async function doLogout() {
  try {
    await ElMessageBox.confirm('确定退出登录吗？', '提示', { type: 'warning', confirmButtonText: '退出', cancelButtonText: '取消' })
  } catch {
    return
  }
  await userStore.logout()
  clearDynamicRoutes()
  router.push('/login')
}
</script>

<style scoped lang="scss">
.layout {
  height: 100%;
  background: var(--bg-page);
}

.aside {
  display: flex;
  flex-direction: column;
  background: var(--surface);
  border-right: 1px solid var(--border);
  overflow: hidden;
}

.logo {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 64px;
  padding: 0 16px;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.collapsed {
  .logo-text, .aside-foot { display: none; }
  .logo { justify-content: center; padding: 0; }
}

.logo-img {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  object-fit: contain;
  background: var(--surface);
  border: 1px solid var(--border);
  padding: 3px;
  flex: none;
}

.logo-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.3;

  strong {
    color: var(--text-1);
    font-size: 15px;
    font-weight: 600;
  }

  span {
    color: var(--text-3);
    font-size: 11px;
  }
}

.menu-scroll {
  flex: 1;
  padding: 12px 8px;
}

.aside-foot {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 12px 16px;
  border-top: 1px solid var(--border);
  color: var(--text-3);
  font-size: 11px;
  line-height: 1.5;

  a {
    color: inherit;
    text-decoration: none;

    &:hover {
      color: var(--text-2);
      text-decoration: underline;
    }
  }
}

.right-wrap {
  min-width: 0;
  overflow: hidden;
}

.header {
  height: 56px;
  padding: 0 20px;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  z-index: 10;
}

.header-left,
.header-right {
  display: flex;
  align-items: center;
  min-width: 0;
}

.header-left {
  gap: 12px;
}

.header-right {
  gap: 12px;
}

.desktop-breadcrumb {
  min-width: 0;

  :deep(.el-breadcrumb__inner) {
    color: var(--text-3);
    font-size: 13px;
    font-weight: 400;
  }

  :deep(.el-breadcrumb__item:last-child .el-breadcrumb__inner) {
    color: var(--text-1);
  }
}

.mobile-menu-button {
  display: none;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-1);
  font-size: 20px;
  cursor: pointer;

  &:hover {
    background: var(--surface-muted);
  }

  &:focus-visible {
    outline: 2px solid var(--brand);
    outline-offset: 2px;
  }
}

.mobile-header-title {
  display: none;
  min-width: 0;
  overflow: hidden;
  color: var(--text-1);
  font-size: 15px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.header-icon-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-2);
  font-size: 18px;
  cursor: pointer;

  &:hover {
    background: var(--surface-muted);
    color: var(--text-1);
  }

  &:focus-visible {
    outline: 2px solid var(--brand);
    outline-offset: 2px;
  }
}

.user-info {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-1);
  cursor: pointer;

  &:hover {
    background: var(--surface-muted);
  }

  &:focus-visible {
    outline: 2px solid var(--brand);
    outline-offset: 2px;
  }
}

.avatar {
  background: linear-gradient(135deg, #4b8bff, #2b5fe0);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
}

.username {
  max-width: 120px;
  overflow: hidden;
  color: var(--text-1);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-chevron {
  color: var(--text-3);
  font-size: 12px;
}

.role-text {
  color: var(--text-3);
  font-size: 12px;
}

.main {
  min-width: 0;
  padding: 0;
  overflow-y: auto;
  background: var(--bg-page);
}

.drawer-shell {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex: none;
  border-bottom: 1px solid var(--border);

  .logo {
    border-bottom: 0;
  }
}

.drawer-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  margin-right: 8px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-2);
  font-size: 20px;
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid var(--brand);
    outline-offset: 2px;
  }
}

.drawer-scroll {
  flex: 1;
  min-height: 0;
  padding: 12px 8px;
}

.drawer-foot {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: none;
  padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
  border-top: 1px solid var(--border);
}

.drawer-icp {
  display: block;
  padding: 2px 0;
  color: var(--text-3);
  font-size: 11px;
  text-align: center;
  text-decoration: none;

  &:hover {
    color: var(--text-2);
    text-decoration: underline;
  }
}

.drawer-user {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 4px 0 8px;

  > div {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  strong {
    color: var(--text-1);
    font-size: 14px;
    font-weight: 500;
  }

  span {
    color: var(--text-3);
    font-size: 12px;
  }
}

.drawer-action {
  justify-content: flex-start;
  width: 100%;
  min-height: 44px;
  margin: 0;
}

@media (max-width: 1024px) {
  .header {
    height: 52px;
    padding: 0 8px 0 4px;
  }

  .header-right { flex: none; gap: 0; }

  .mobile-menu-button {
    display: inline-flex;
  }

  .mobile-header-title {
    display: block;
  }

  .desktop-breadcrumb {
    display: none;
  }

  .username {
    display: none;
  }
  .user-info {
    padding: 0 6px;
  }
}

@media (max-width: 768px) {
  .header {
    padding-right: 4px;
  }

  .mobile-header-title {
    display: block;
  }
}
</style>
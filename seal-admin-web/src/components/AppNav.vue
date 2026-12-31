<template>
  <nav class="app-nav" :class="{ collapsed }" aria-label="主导航">
    <div v-for="group in groups" :key="group.key" class="app-nav__group">
      <button
        v-if="mobile && group.items.length > 1"
        type="button"
        class="app-nav__group-title"
        :aria-expanded="mobile ? isOpen(group.key) : true"
        @click="toggle(group.key)"
      >
        <span>{{ group.title }}</span>
        <el-icon class="app-nav__chevron" :class="{ 'is-open': !mobile || isOpen(group.key) }">
          <ArrowDown />
        </el-icon>
      </button>
      <div v-else class="app-nav__group-title app-nav__group-title--plain">{{ group.title }}</div>
      <div v-show="!mobile || group.items.length === 1 || isOpen(group.key)" class="app-nav__items">
        <router-link
          v-for="menu in group.items"
          :key="menuKey(menu)"
          :to="'/' + menuKey(menu)"
          class="app-nav__item"
          :title="collapsed ? menu.title : undefined"
          :aria-label="menu.title"
          :class="{ 'is-active': isActive(menu) }"
          @click="$emit('navigate')"
        >
          <el-icon class="app-nav__icon"><component :is="menuIcon(menu.icon)" /></el-icon>
          <span class="app-nav__label">{{ menu.title }}</span>
        </router-link>
      </div>
    </div>
  </nav>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ArrowDown } from '@element-plus/icons-vue'
import { menuKey } from '@/stores/user'
import { menuIcon } from '@/utils/icons'
import type { SessionMenu } from '@/types'

const props = defineProps<{
  menus: SessionMenu[]
  mobile?: boolean
  collapsed?: boolean
}>()

defineEmits<{ navigate: [] }>()

const route = useRoute()

const GROUP_DEFS = [
  { key: 'workspace', title: '工作台', keys: ['overview'] },
  { key: 'ai-vip', title: 'AI 与会员', keys: ['ai-config', 'ai-usage', 'vip-plans', 'vip-members', 'quota', 'pay'] },
  { key: 'content', title: '内容审核', keys: ['template', 'knowledge', 'skin'] },
  { key: 'operations', title: '运营服务', keys: ['users', 'audit', 'converter', 'sms'] },
  { key: 'release', title: '发布与权限', keys: ['releases', 'admins', 'roles', 'menus'] }
]

const groups = computed(() => {
  const used = new Set<string>()
  const result = GROUP_DEFS.map((def) => {
    const items = props.menus.filter((menu) => {
      const key = menuKey(menu)
      if (!def.keys.includes(key)) return false
      used.add(key)
      return true
    })
    return { ...def, items }
  }).filter((group) => group.items.length)
  const leftovers = props.menus.filter((menu) => !used.has(menuKey(menu)))
  if (leftovers.length) result.push({ key: 'other', title: '其他', keys: [], items: leftovers })
  return result
})

const openGroups = ref<string[]>([])

function activeGroupKey(): string | undefined {
  return groups.value.find((group) => group.items.some((menu) => isActive(menu)))?.key
}

function syncOpenGroups() {
  const active = activeGroupKey()
  if (active && !openGroups.value.includes(active)) openGroups.value = [active]
}

function isOpen(key: string) {
  return openGroups.value.includes(key)
}

function toggle(key: string) {
  if (!props.mobile) return
  openGroups.value = isOpen(key) ? [] : [key]
}

function isActive(menu: SessionMenu) {
  return route.path === '/' + menuKey(menu)
}

watch(() => route.path, syncOpenGroups, { immediate: true })
</script>

<style scoped lang="scss">
.app-nav {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.collapsed {
  .app-nav__group-title, .app-nav__label { display: none; }
  .app-nav__item { justify-content: center; }
}

.app-nav__group + .app-nav__group {
  margin-top: 12px;
}

.app-nav__group-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  min-height: 32px;
  padding: 4px 12px;
  border: 0;
  background: transparent;
  color: var(--text-3);
  font-size: 12px;
  font-weight: 500;
  text-align: left;
  cursor: default;
}

.app-nav__group-title--plain {
  cursor: default;
}

.app-nav__chevron {
  font-size: 12px;
  transition: transform 0.15s ease;
}

.app-nav__chevron.is-open {
  transform: rotate(180deg);
}

.app-nav__items {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.app-nav__item {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 40px;
  padding: 0 12px;
  border-radius: var(--radius-sm);
  color: var(--text-2);
  font-size: 14px;
  line-height: 1.4;

  &:hover {
    background: var(--surface-muted);
    color: var(--text-1);
  }

  &:focus-visible {
    outline: 2px solid var(--brand);
    outline-offset: -2px;
  }

  &.is-active {
    background: var(--brand-soft);
    color: var(--brand-active);
    font-weight: 600;
  }

  &.is-active .app-nav__icon {
    color: var(--brand);
  }
}

.app-nav__icon {
  flex: none;
  color: var(--text-3);
  font-size: 18px;
}

.app-nav__label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 1024px) {
  .app-nav__group-title {
    min-height: 48px;
    font-size: 12px;
    cursor: pointer;
  }

  .app-nav__item {
    min-height: 48px;
    font-size: 15px;
  }

  .app-nav__icon {
    font-size: 19px;
  }
}
</style>

import { ref, watch } from 'vue'

export const dark = ref(localStorage.getItem('seal-admin-dark') === 'true')
export const collapsed = ref(localStorage.getItem('seal-admin-collapsed') === 'true')

watch(dark, (enabled) => {
  document.documentElement.classList.toggle('dark', enabled)
  localStorage.setItem('seal-admin-dark', String(enabled))
}, { immediate: true, flush: 'sync' })
watch(collapsed, (enabled) => localStorage.setItem('seal-admin-collapsed', String(enabled)))

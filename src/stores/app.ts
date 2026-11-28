import { computed, reactive, ref } from 'vue'
import { defineStore } from 'pinia'
import * as settingsApi from '@/api/settings'
import type { ThemeMode } from '@/types'

const THEME_KEY = 'myfinance_theme'

export const useAppStore = defineStore('app', () => {
  const theme = ref<ThemeMode>((localStorage.getItem(THEME_KEY) as ThemeMode) || 'light')
  const sidebarCollapsed = ref(false)
  const quickRecordVisible = ref(false)
  /** 账单数据版本号：记账后自增，页面监听后自动刷新 */
  const billVersion = ref(0)

  const preferences = reactive({
    currency: 'CNY',
    dateFormat: 'YYYY-MM-DD',
    defaultAccountId: null as number | null,
    defaultCategoryId: null as number | null,
    budgetAlert: true,
  })

  const isDark = computed(() => theme.value === 'dark')

  function applyTheme(): void {
    document.documentElement.classList.toggle('dark', theme.value === 'dark')
    document.documentElement.setAttribute('data-theme', theme.value)
  }

  function setTheme(value: ThemeMode): void {
    theme.value = value
    localStorage.setItem(THEME_KEY, value)
    applyTheme()
  }

  function toggleTheme(): void {
    setTheme(theme.value === 'dark' ? 'light' : 'dark')
  }

  /** 首次进入时调用，应用本地主题 */
  function initTheme(): void {
    applyTheme()
    if (window.matchMedia?.('(prefers-color-scheme: dark)').matches && !localStorage.getItem(THEME_KEY)) {
      setTheme('dark')
    }
  }

  function toggleSidebar(): void {
    sidebarCollapsed.value = !sidebarCollapsed.value
  }

  function openQuickRecord(): void {
    quickRecordVisible.value = true
  }

  function closeQuickRecord(): void {
    quickRecordVisible.value = false
  }

  function bumpBills(): void {
    billVersion.value += 1
  }

  /** 登录后拉取用户配置 */
  async function loadPreferences(): Promise<void> {
    try {
      const configs = await settingsApi.listSettings()
      const map = new Map(configs.map((item) => [item.configKey, item.configValue]))
      const themeValue = map.get('theme')
      // 本地已选择过主题时以本地为准，避免系统偏好与账号配置来回切换
      if (!localStorage.getItem(THEME_KEY) && (themeValue === 'light' || themeValue === 'dark')) {
        setTheme(themeValue)
      }
      preferences.currency = map.get('currency') || 'CNY'
      preferences.dateFormat = map.get('dateFormat') || 'YYYY-MM-DD'
      const accountId = Number(map.get('defaultAccountId'))
      preferences.defaultAccountId = Number.isFinite(accountId) && accountId > 0 ? accountId : null
      const categoryId = Number(map.get('defaultCategoryId'))
      preferences.defaultCategoryId = Number.isFinite(categoryId) && categoryId > 0 ? categoryId : null
      preferences.budgetAlert = map.get('budgetAlert') !== 'false'
    } catch {
      // 配置接口不可用时使用默认值
    }
  }

  return {
    theme,
    isDark,
    sidebarCollapsed,
    quickRecordVisible,
    billVersion,
    preferences,
    initTheme,
    setTheme,
    toggleTheme,
    toggleSidebar,
    openQuickRecord,
    closeQuickRecord,
    bumpBills,
    loadPreferences,
  }
})

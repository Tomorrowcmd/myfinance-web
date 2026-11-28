/**
 * 应用全局状态仓库（Pinia）
 *
 * 管理与业务数据无关的 UI 级全局状态：
 * - theme：明暗主题，持久化于 localStorage，登录后可与账号云端配置同步
 * - sidebarCollapsed / quickRecordVisible：侧边栏折叠与快捷记账弹窗的显隐
 * - billVersion：账单数据版本号，记账变更后自增，页面监听后自动刷新
 * - preferences：用户偏好（币种、日期格式、默认账户/分类、预算提醒）
 *
 * 主要 action：initTheme/setTheme/toggleTheme 主题管理、
 * bumpBills 通知账单刷新、loadPreferences 拉取云端偏好配置
 */
import { computed, reactive, ref } from 'vue'
import { defineStore } from 'pinia'
import * as settingsApi from '@/api/settings'
import type { ThemeMode } from '@/types'

/** 主题在 localStorage 中的持久化键名 */
const THEME_KEY = 'myfinance_theme'

export const useAppStore = defineStore('app', () => {
  /** 当前主题：优先读取本地持久化值，默认浅色 */
  const theme = ref<ThemeMode>((localStorage.getItem(THEME_KEY) as ThemeMode) || 'light')
  /** 侧边栏是否折叠 */
  const sidebarCollapsed = ref(false)
  /** 快捷记账弹窗是否可见 */
  const quickRecordVisible = ref(false)
  /** 账单数据版本号：记账后自增，页面监听后自动刷新 */
  const billVersion = ref(0)

  /** 用户偏好设置，登录后由 loadPreferences 从服务端填充 */
  const preferences = reactive({
    currency: 'CNY',
    dateFormat: 'YYYY-MM-DD',
    defaultAccountId: null as number | null,
    defaultCategoryId: null as number | null,
    budgetAlert: true,
  })

  /** 是否暗色模式（图表主题、组件样式据此切换） */
  const isDark = computed(() => theme.value === 'dark')

  /** 将主题应用到页面根元素：切换 dark 类名与 data-theme 属性，驱动 CSS 变量 */
  function applyTheme(): void {
    document.documentElement.classList.toggle('dark', theme.value === 'dark')
    document.documentElement.setAttribute('data-theme', theme.value)
  }

  /** 设置主题：更新状态、持久化到 localStorage 并立即应用到页面 */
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
    // 用户未手动选过主题且系统偏好为暗色时，跟随系统切换为暗色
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

  /** 递增账单版本号，通知所有监听 billVersion 的页面刷新数据 */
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

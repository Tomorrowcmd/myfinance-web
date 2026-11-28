/**
 * 用户状态仓库（Pinia）
 *
 * 管理登录态与用户资料：
 * - token：登录令牌，持久化于 localStorage（键为 TOKEN_KEY，即 myfinance_token），
 *   请求拦截器携带该 token，路由守卫依据它判断登录状态
 * - profile：当前登录用户的资料信息
 *
 * 主要 action：login 登录、register 注册、logout 退出、
 * fetchProfile 拉取资料（带缓存）、updateProfile 更新资料
 */
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import * as authApi from '@/api/auth'
import type { LoginParams, RegisterParams, User } from '@/types'
import { TOKEN_KEY } from '@/api/request'

export const useUserStore = defineStore('user', () => {
  /** 登录令牌：从 localStorage 恢复，页面刷新后仍保持登录态 */
  const token = ref<string>(localStorage.getItem(TOKEN_KEY) ?? '')
  /** 当前用户资料，未登录或未拉取时为 null */
  const profile = ref<User | null>(null)
  /** 登录/注册请求进行中标记，用于按钮防重复提交 */
  const loading = ref(false)

  /** 是否已登录：token 非空即视为已登录 */
  const isLoggedIn = computed(() => Boolean(token.value))
  /** 展示名：优先昵称，其次用户名，未登录时显示占位文案 */
  const displayName = computed(() => profile.value?.nickname || profile.value?.username || '未登录')
  /** 默认头像文字：取展示名首字母大写 */
  const avatarText = computed(() => displayName.value.slice(0, 1).toUpperCase())

  /** 设置 token 并同步 localStorage（传空串表示清除登录态） */
  function setToken(value: string): void {
    token.value = value
    if (value) localStorage.setItem(TOKEN_KEY, value)
    else localStorage.removeItem(TOKEN_KEY)
  }

  /** 登录：成功后保存 token 并写入用户资料 */
  async function login(params: LoginParams): Promise<void> {
    loading.value = true
    try {
      const result = await authApi.login(params)
      setToken(result.token)
      profile.value = result.user
    } finally {
      loading.value = false
    }
  }

  /** 注册：注册成功后后端直接返回 token，等同于自动登录 */
  async function register(params: RegisterParams): Promise<void> {
    loading.value = true
    try {
      const result = await authApi.register(params)
      setToken(result.token)
      profile.value = result.user
    } finally {
      loading.value = false
    }
  }

  /** 拉取用户资料：已有缓存且非强制刷新时直接返回缓存；未登录返回 null */
  async function fetchProfile(force = false): Promise<User | null> {
    if (profile.value && !force) return profile.value
    if (!token.value) return null
    const user = await authApi.getProfile()
    profile.value = user
    return user
  }

  /** 更新昵称/头像并同步本地资料 */
  async function updateProfile(data: { nickname: string | null; avatar: string | null }): Promise<void> {
    const user = await authApi.updateProfile(data)
    profile.value = user
  }

  /** 退出登录：无论服务端接口是否成功，本地登录态都必须清理 */
  async function logout(): Promise<void> {
    try {
      await authApi.logout()
    } catch {
      // 忽略退出接口异常，本地状态必须清理
    }
    setToken('')
    profile.value = null
  }

  return {
    token,
    profile,
    loading,
    isLoggedIn,
    displayName,
    avatarText,
    setToken,
    login,
    register,
    fetchProfile,
    updateProfile,
    logout,
  }
})

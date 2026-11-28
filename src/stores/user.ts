import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import * as authApi from '@/api/auth'
import type { LoginParams, RegisterParams, User } from '@/types'
import { TOKEN_KEY } from '@/api/request'

export const useUserStore = defineStore('user', () => {
  const token = ref<string>(localStorage.getItem(TOKEN_KEY) ?? '')
  const profile = ref<User | null>(null)
  const loading = ref(false)

  const isLoggedIn = computed(() => Boolean(token.value))
  const displayName = computed(() => profile.value?.nickname || profile.value?.username || '未登录')
  const avatarText = computed(() => displayName.value.slice(0, 1).toUpperCase())

  function setToken(value: string): void {
    token.value = value
    if (value) localStorage.setItem(TOKEN_KEY, value)
    else localStorage.removeItem(TOKEN_KEY)
  }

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

  async function fetchProfile(force = false): Promise<User | null> {
    if (profile.value && !force) return profile.value
    if (!token.value) return null
    const user = await authApi.getProfile()
    profile.value = user
    return user
  }

  async function updateProfile(data: { nickname: string | null; avatar: string | null }): Promise<void> {
    const user = await authApi.updateProfile(data)
    profile.value = user
  }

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

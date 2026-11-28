/**
 * 字典数据仓库（Pinia）
 *
 * 对账户、分类等高频使用的字典数据做统一缓存，
 * 各页面共享同一份数据，避免重复请求后端。
 *
 * - state：账户/分类完整列表及各自的加载状态
 * - computed：按 id 索引的 Map（快速查名称）、启用中账户、收入/支出分类等派生列表
 * - actions：loadAccounts/loadCategories/loadAll 懒加载（已加载则跳过），
 *   reset 退出登录时清空缓存
 */
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { listAccounts } from '@/api/account'
import { listCategories } from '@/api/category'
import type { Account, Category, CategoryType, Id } from '@/types'

/** 账户 / 分类等高频字典数据统一缓存 */
export const useDictStore = defineStore('dict', () => {
  /** 账户完整列表（含停用的） */
  const accounts = ref<Account[]>([])
  /** 分类完整列表（含收入/支出全部层级） */
  const categories = ref<Category[]>([])
  const accountLoading = ref(false)
  const categoryLoading = ref(false)
  /** 是否已完成过加载（账户与分类共用，用于懒加载判断） */
  const loaded = ref(false)

  /** 账户索引：id → 账户，供列表回显快速查找 */
  const accountMap = computed(() => new Map(accounts.value.map((item) => [item.id, item])))
  /** 分类索引：id → 分类，供列表回显快速查找 */
  const categoryMap = computed(() => new Map(categories.value.map((item) => [item.id, item])))

  /** 启用中的账户（记账下拉选项） */
  const activeAccounts = computed(() => accounts.value.filter((item) => item.status))
  /** 启用中的支出分类（type 2 = 支出） */
  const expenseCategories = computed(() =>
    categories.value.filter((item) => item.type === 2 && item.status),
  )
  /** 启用中的收入分类（type 1 = 收入） */
  const incomeCategories = computed(() =>
    categories.value.filter((item) => item.type === 1 && item.status),
  )

  /** 按账单类型构建两级分类树：一级分类为根，其子分类挂在 children 下，均按 sort、id 排序 */
  function categoryTree(type: CategoryType, onlyEnabled = true): Category[] {
    const list = categories.value.filter(
      (item) => item.type === type && (!onlyEnabled || item.status),
    )
    const roots = list
      .filter((item) => !item.parentId)
      .slice()
      .sort((a, b) => a.sort - b.sort || a.id - b.id)
    return roots.map((root) => ({
      ...root,
      children: list
        .filter((item) => item.parentId === root.id)
        .slice()
        .sort((a, b) => a.sort - b.sort || a.id - b.id),
    }))
  }

  /** 按 id 取分类名称，缺失时返回兜底文案 */
  function categoryName(id: Id | null | undefined): string {
    if (!id) return '未分类'
    return categoryMap.value.get(id)?.name ?? '未分类'
  }

  /** 按 id 取账户名称，缺失时返回兜底文案 */
  function accountName(id: Id | null | undefined): string {
    if (!id) return '未知账户'
    return accountMap.value.get(id)?.name ?? '未知账户'
  }

  /** 加载账户列表：加载中或已加载（非强制）时直接跳过，避免重复请求 */
  async function loadAccounts(force = false): Promise<void> {
    if (accountLoading.value) return
    if (loaded.value && !force) return
    accountLoading.value = true
    try {
      accounts.value = await listAccounts()
      loaded.value = true
    } finally {
      accountLoading.value = false
    }
  }

  /** 加载分类列表：加载中时跳过，避免重复请求 */
  async function loadCategories(force = false): Promise<void> {
    if (categoryLoading.value) return
    categoryLoading.value = true
    try {
      categories.value = await listCategories()
      loaded.value = true
    } finally {
      categoryLoading.value = false
    }
  }

  /** 并行加载账户与分类 */
  async function loadAll(force = false): Promise<void> {
    await Promise.all([loadAccounts(force), loadCategories(force)])
  }

  /** 清空字典缓存（退出登录时调用） */
  function reset(): void {
    accounts.value = []
    categories.value = []
    loaded.value = false
  }

  return {
    accounts,
    categories,
    activeAccounts,
    expenseCategories,
    incomeCategories,
    accountMap,
    categoryMap,
    accountLoading,
    categoryLoading,
    loaded,
    categoryTree,
    categoryName,
    accountName,
    loadAccounts,
    loadCategories,
    loadAll,
    reset,
  }
})

import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { listAccounts } from '@/api/account'
import { listCategories } from '@/api/category'
import type { Account, Category, CategoryType, Id } from '@/types'

/** 账户 / 分类等高频字典数据统一缓存 */
export const useDictStore = defineStore('dict', () => {
  const accounts = ref<Account[]>([])
  const categories = ref<Category[]>([])
  const accountLoading = ref(false)
  const categoryLoading = ref(false)
  const loaded = ref(false)

  const accountMap = computed(() => new Map(accounts.value.map((item) => [item.id, item])))
  const categoryMap = computed(() => new Map(categories.value.map((item) => [item.id, item])))

  const activeAccounts = computed(() => accounts.value.filter((item) => item.status))
  const expenseCategories = computed(() =>
    categories.value.filter((item) => item.type === 2 && item.status),
  )
  const incomeCategories = computed(() =>
    categories.value.filter((item) => item.type === 1 && item.status),
  )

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

  function categoryName(id: Id | null | undefined): string {
    if (!id) return '未分类'
    return categoryMap.value.get(id)?.name ?? '未分类'
  }

  function accountName(id: Id | null | undefined): string {
    if (!id) return '未知账户'
    return accountMap.value.get(id)?.name ?? '未知账户'
  }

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

  async function loadAll(force = false): Promise<void> {
    await Promise.all([loadAccounts(force), loadCategories(force)])
  }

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

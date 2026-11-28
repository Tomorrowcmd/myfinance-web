import type { AxiosAdapter, AxiosResponse, InternalAxiosRequestConfig } from 'axios'
import dayjs from 'dayjs'
import type {
  Account,
  AccountForm,
  AccountStatItem,
  BackupRecord,
  Bill,
  BillForm,
  Budget,
  BudgetForm,
  Category,
  CategoryForm,
  DataCounts,
  Id,
  PageResult,
  RecurringBill,
  RecurringBillForm,
  SystemConfig,
  Transfer,
  TransferForm,
  User,
} from '@/types'
import { formatDate } from '@/utils/format'
import {
  buildSeed,
  computeBalances,
  loadDb,
  nextId,
  resetDb,
  round2,
  saveDb,
  withBalance,
  type MockDB,
} from './db'
import {
  buildBudgetUsage,
  buildCustomReport,
  buildDashboard,
  buildMonthReport,
  buildYearReport,
  billsInRange,
} from './statistics'

export const isMockEnabled = import.meta.env.VITE_USE_MOCK === 'true'

class MockError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

type Handler = (ctx: {
  db: MockDB
  params: Record<string, unknown>
  query: Record<string, unknown>
  path: string[]
  body: Record<string, unknown>
}) => unknown

interface Route {
  method: string
  pattern: RegExp
  handler: Handler
}

const routes: Route[] = []

function route(method: string, pattern: string, handler: Handler): void {
  routes.push({ method, pattern: new RegExp(`^${pattern}$`), handler })
}

function publicUser(db: MockDB): User {
  const { password: _password, ...rest } = db.user
  return rest
}

function findAccount(db: MockDB, id: Id): Account {
  const account = db.accounts.find((a) => a.id === id)
  if (!account) throw new MockError('账户不存在', 404)
  return account
}

function findCategory(db: MockDB, id: Id): Category {
  const category = db.categories.find((c) => c.id === id)
  if (!category) throw new MockError('分类不存在', 404)
  return category
}

function enrichBill(db: MockDB, bill: Bill): Bill {
  const category = db.categories.find((c) => c.id === bill.categoryId)
  const account = db.accounts.find((a) => a.id === bill.accountId)
  return {
    ...bill,
    categoryName: category?.name ?? null,
    categoryIcon: category?.icon ?? null,
    categoryColor: category?.color ?? null,
    accountName: account?.name ?? null,
  }
}

function enrichRecurring(db: MockDB, item: RecurringBill): RecurringBill {
  const category = db.categories.find((c) => c.id === item.categoryId)
  const account = db.accounts.find((a) => a.id === item.accountId)
  return { ...item, categoryName: category?.name ?? null, accountName: account?.name ?? null }
}

function pageOf<T>(list: T[], page = 1, size = 20): PageResult<T> {
  const start = (page - 1) * size
  return { records: list.slice(start, start + size), total: list.length, page, size }
}

function toNumber(value: unknown, fallback = 0): number {
  const num = Number(value)
  return Number.isFinite(num) ? num : fallback
}

function toOptionalNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined
  const num = Number(value)
  return Number.isFinite(num) ? num : undefined
}

function asBool(value: unknown): boolean | undefined {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value === 'boolean') return value
  return value === 'true' || value === '1' || value === 1
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value)
}

function categoryIdsOf(db: MockDB, categoryId: Id): Id[] {
  const ids = [categoryId]
  db.categories.filter((c) => c.parentId === categoryId).forEach((c) => ids.push(c.id))
  return ids
}

function advanceDate(date: string, cycleType: number): string {
  const base = dayjs(date)
  if (cycleType === 1) return base.add(1, 'day').format('YYYY-MM-DD')
  if (cycleType === 2) return base.add(1, 'week').format('YYYY-MM-DD')
  if (cycleType === 3) return base.add(1, 'month').format('YYYY-MM-DD')
  return base.add(1, 'year').format('YYYY-MM-DD')
}

/* ------------------------------- 认证 ------------------------------- */

route('post', '/auth/login', ({ db, body }) => {
  const username = asString(body.username).trim()
  const password = asString(body.password)
  if (username !== db.user.username || password !== db.user.password) {
    throw new MockError('用户名或密码错误', 400)
  }
  const token = `mock-token-${Date.now()}`
  db.token = token
  saveDb()
  return { token, user: publicUser(db) }
})

route('post', '/auth/register', () => {
  throw new MockError('演示模式仅提供 admin 账号，关闭 Mock 后可使用真实注册接口', 400)
})

route('post', '/auth/logout', () => null)

route('get', '/auth/profile', ({ db }) => publicUser(db))

route('put', '/auth/profile', ({ db, body }) => {
  db.user.nickname = asString(body.nickname) || null
  db.user.avatar = asString(body.avatar) || null
  db.user.updateTime = dayjs().format('YYYY-MM-DD HH:mm:ss')
  saveDb()
  return publicUser(db)
})

route('put', '/auth/password', ({ db, body }) => {
  if (asString(body.oldPassword) !== db.user.password) {
    throw new MockError('原密码不正确')
  }
  const newPassword = asString(body.newPassword)
  if (newPassword.length < 6) throw new MockError('新密码长度不能少于 6 位')
  db.user.password = newPassword
  saveDb()
  return null
})

/* ------------------------------- 账户 ------------------------------- */

route('get', '/accounts/distribution', ({ db }) => {
  const balances = computeBalances(db)
  const total = [...balances.values()].reduce((sum, value) => sum + Math.max(value, 0), 0)
  return db.accounts
    .filter((a) => a.status)
    .map<AccountStatItem>((account) => {
      const amount = round2(balances.get(account.id) ?? 0)
      return {
        accountId: account.id,
        accountName: account.name,
        color: account.color,
        income: 0,
        expense: 0,
        amount,
        count: 0,
        percent: total > 0 ? Math.max(amount, 0) / total : 0,
      }
    })
})

route('get', '/accounts', ({ db, query }) => {
  const status = asBool(query.status)
  const type = toOptionalNumber(query.type)
  return db.accounts
    .filter((a) => (status === undefined ? true : a.status === status))
    .filter((a) => (type === undefined ? true : a.type === type))
    .map((a) => withBalance(a, db))
    .sort((a, b) => a.id - b.id)
})

route('get', '/accounts/(\\d+)/summary', ({ db, path, query }) => {
  const id = Number(path[0])
  const account = findAccount(db, id)
  const startDate = asString(query.startDate) || '0000-01-01'
  const endDate = asString(query.endDate) || '9999-12-31'
  const bills = billsInRange(db.bills, startDate, endDate)
    .filter((b) => b.accountId === id)
    .map((b) => enrichBill(db, b))
  const income = round2(bills.filter((b) => b.type === 1).reduce((s, b) => s + b.amount, 0))
  const expense = round2(bills.filter((b) => b.type === 2).reduce((s, b) => s + b.amount, 0))
  return {
    account: withBalance(account, db),
    income,
    expense,
    billCount: bills.length,
    bills,
  }
})

route('get', '/accounts/(\\d+)', ({ db, path }) => withBalance(findAccount(db, Number(path[0])), db))

route('post', '/accounts', ({ db, body }) => {
  const form = body as unknown as AccountForm
  if (!form.name?.trim()) throw new MockError('账户名称不能为空')
  if (db.accounts.some((a) => a.name === form.name.trim())) throw new MockError('账户名称已存在')
  const now = dayjs().format('YYYY-MM-DD HH:mm:ss')
  const account: Account = {
    id: nextId('account'),
    userId: db.user.id,
    name: form.name.trim(),
    type: form.type,
    initialBalance: round2(toNumber(form.initialBalance)),
    currentBalance: round2(toNumber(form.initialBalance)),
    currency: form.currency || 'CNY',
    icon: form.icon ?? 'Wallet',
    color: form.color ?? null,
    remark: form.remark ?? null,
    status: form.status ?? true,
    createTime: now,
    updateTime: now,
  }
  db.accounts.push(account)
  saveDb()
  return account
})

route('put', '/accounts/(\\d+)', ({ db, path, body }) => {
  const account = findAccount(db, Number(path[0]))
  const form = body as unknown as AccountForm
  if (form.name && db.accounts.some((a) => a.name === form.name?.trim() && a.id !== account.id)) {
    throw new MockError('账户名称已存在')
  }
  Object.assign(account, {
    name: form.name?.trim() ?? account.name,
    type: form.type ?? account.type,
    initialBalance: form.initialBalance !== undefined ? round2(toNumber(form.initialBalance)) : account.initialBalance,
    currency: form.currency ?? account.currency,
    icon: form.icon ?? account.icon,
    color: form.color ?? account.color,
    remark: form.remark ?? null,
    status: form.status ?? account.status,
    updateTime: dayjs().format('YYYY-MM-DD HH:mm:ss'),
  })
  saveDb()
  return withBalance(account, db)
})

route('delete', '/accounts/(\\d+)', ({ db, path }) => {
  const id = Number(path[0])
  findAccount(db, id)
  const usedByBill = db.bills.some((b) => b.accountId === id)
  const usedByTransfer = db.transfers.some((t) => t.fromAccountId === id || t.toAccountId === id)
  const usedByRecurring = db.recurring.some((r) => r.accountId === id)
  if (usedByBill || usedByTransfer || usedByRecurring) {
    throw new MockError('该账户已产生账单或转账，无法删除，可改为“停用”')
  }
  db.accounts = db.accounts.filter((a) => a.id !== id)
  saveDb()
  return null
})

/* ------------------------------- 分类 ------------------------------- */

route('get', '/categories', ({ db, query }) => {
  const type = toOptionalNumber(query.type)
  const status = asBool(query.status)
  return db.categories
    .filter((c) => (type === undefined ? true : c.type === type))
    .filter((c) => (status === undefined ? true : c.status === status))
    .slice()
    .sort((a, b) => a.sort - b.sort || a.id - b.id)
})

route('post', '/categories', ({ db, body }) => {
  const form = body as unknown as CategoryForm
  if (!form.name?.trim()) throw new MockError('分类名称不能为空')
  if (
    db.categories.some(
      (c) => c.name === form.name.trim() && c.type === form.type && c.parentId === (form.parentId ?? 0),
    )
  ) {
    throw new MockError('同级下已存在同名分类')
  }
  const now = dayjs().format('YYYY-MM-DD HH:mm:ss')
  const category: Category = {
    id: nextId('category'),
    userId: db.user.id,
    name: form.name.trim(),
    type: form.type,
    parentId: form.parentId ?? 0,
    icon: form.icon ?? 'MoreFilled',
    color: form.color ?? null,
    sort: form.sort ?? 0,
    status: form.status ?? true,
    createTime: now,
    updateTime: now,
  }
  db.categories.push(category)
  saveDb()
  return category
})

route('put', '/categories/sort', ({ db, body }) => {
  const items = (body as unknown as { items?: { id: Id; sort: number }[] }).items ?? (body as unknown as { id: Id; sort: number }[])
  const list = Array.isArray(items) ? items : []
  list.forEach((item) => {
    const category = db.categories.find((c) => c.id === item.id)
    if (category) category.sort = item.sort
  })
  saveDb()
  return null
})

route('put', '/categories/(\\d+)', ({ db, path, body }) => {
  const category = findCategory(db, Number(path[0]))
  const form = body as unknown as CategoryForm
  if (
    form.name &&
    db.categories.some(
      (c) => c.id !== category.id && c.name === form.name?.trim() && c.type === category.type && c.parentId === category.parentId,
    )
  ) {
    throw new MockError('同级下已存在同名分类')
  }
  Object.assign(category, {
    name: form.name?.trim() ?? category.name,
    icon: form.icon ?? category.icon,
    color: form.color ?? category.color,
    sort: form.sort ?? category.sort,
    status: form.status ?? category.status,
    updateTime: dayjs().format('YYYY-MM-DD HH:mm:ss'),
  })
  saveDb()
  return category
})

route('delete', '/categories/(\\d+)', ({ db, path }) => {
  const id = Number(path[0])
  findCategory(db, id)
  if (db.categories.some((c) => c.parentId === id)) {
    throw new MockError('该分类下还有子分类，请先删除子分类')
  }
  if (db.bills.some((b) => b.categoryId === id)) {
    throw new MockError('该分类已被账单使用，无法删除，可改为“禁用”')
  }
  if (db.budgets.some((b) => b.categoryId === id)) {
    throw new MockError('该分类已设置预算，无法删除')
  }
  if (db.recurring.some((r) => r.categoryId === id)) {
    throw new MockError('该分类已被定期账单使用，无法删除')
  }
  db.categories = db.categories.filter((c) => c.id !== id)
  saveDb()
  return null
})

/* ------------------------------- 账单 ------------------------------- */

function filterBills(db: MockDB, query: Record<string, unknown>): Bill[] {
  const startDate = asString(query.startDate)
  const endDate = asString(query.endDate)
  const type = toOptionalNumber(query.type)
  const categoryId = toOptionalNumber(query.categoryId)
  const accountId = toOptionalNumber(query.accountId)
  const minAmount = toOptionalNumber(query.minAmount)
  const maxAmount = toOptionalNumber(query.maxAmount)
  const keyword = asString(query.keyword).trim().toLowerCase()
  const sortBy = asString(query.sortBy) || 'billDate'
  const sortOrder = asString(query.sortOrder) === 'asc' ? 1 : -1

  let list = db.bills.slice()
  if (startDate) list = list.filter((b) => b.billDate >= startDate)
  if (endDate) list = list.filter((b) => b.billDate <= endDate)
  if (type !== undefined) list = list.filter((b) => b.type === type)
  if (categoryId !== undefined) {
    const ids = categoryIdsOf(db, categoryId)
    list = list.filter((b) => ids.includes(b.categoryId))
  }
  if (accountId !== undefined) list = list.filter((b) => b.accountId === accountId)
  if (minAmount !== undefined) list = list.filter((b) => b.amount >= minAmount)
  if (maxAmount !== undefined) list = list.filter((b) => b.amount <= maxAmount)
  if (keyword) {
    list = list.filter((b) => {
      const category = db.categories.find((c) => c.id === b.categoryId)
      const account = db.accounts.find((a) => a.id === b.accountId)
      return [b.remark, category?.name, account?.name, String(b.amount)]
        .filter(Boolean)
        .some((text) => String(text).toLowerCase().includes(keyword))
    })
  }

  list.sort((a, b) => {
    if (sortBy === 'amount') return (a.amount - b.amount) * sortOrder
    if (sortBy === 'createTime') return a.createTime < b.createTime ? sortOrder : -sortOrder
    if (a.billDate === b.billDate) return (a.id - b.id) * sortOrder
    return (a.billDate < b.billDate ? -1 : 1) * sortOrder
  })

  return list
}

route('get', '/bills', ({ db, query }) => {
  const page = Math.max(toNumber(query.page, 1), 1)
  const size = Math.max(toNumber(query.size, 20), 1)
  const list = filterBills(db, query).map((b) => enrichBill(db, b))
  return pageOf(list, page, size)
})

route('get', '/bills/summary', ({ db, query }) => {
  const list = filterBills(db, query)
  const income = round2(list.filter((b) => b.type === 1).reduce((sum, b) => sum + b.amount, 0))
  const expense = round2(list.filter((b) => b.type === 2).reduce((sum, b) => sum + b.amount, 0))
  return { income, expense, balance: round2(income - expense), count: list.length }
})

route('get', '/bills/(\\d+)', ({ db, path }) => {
  const bill = db.bills.find((b) => b.id === Number(path[0]))
  if (!bill) throw new MockError('账单不存在', 404)
  return enrichBill(db, bill)
})

route('post', '/bills', ({ db, body }) => {
  const form = body as unknown as BillForm
  validateBill(db, form)
  const now = dayjs().format('YYYY-MM-DD HH:mm:ss')
  const bill: Bill = {
    id: nextId('bill'),
    userId: db.user.id,
    type: form.type,
    amount: round2(toNumber(form.amount)),
    categoryId: form.categoryId,
    accountId: form.accountId,
    billDate: form.billDate,
    remark: form.remark ?? null,
    recurringBillId: form.recurringBillId ?? null,
    recurringDate: form.recurringDate ?? null,
    createTime: now,
    updateTime: now,
  }
  db.bills.push(bill)
  saveDb()
  return enrichBill(db, bill)
})

route('put', '/bills/(\\d+)', ({ db, path, body }) => {
  const bill = db.bills.find((b) => b.id === Number(path[0]))
  if (!bill) throw new MockError('账单不存在', 404)
  const form = body as unknown as BillForm
  validateBill(db, form)
  Object.assign(bill, {
    type: form.type,
    amount: round2(toNumber(form.amount)),
    categoryId: form.categoryId,
    accountId: form.accountId,
    billDate: form.billDate,
    remark: form.remark ?? null,
    updateTime: dayjs().format('YYYY-MM-DD HH:mm:ss'),
  })
  saveDb()
  return enrichBill(db, bill)
})

route('delete', '/bills/(\\d+)', ({ db, path }) => {
  const id = Number(path[0])
  if (!db.bills.some((b) => b.id === id)) throw new MockError('账单不存在', 404)
  db.bills = db.bills.filter((b) => b.id !== id)
  saveDb()
  return null
})

route('post', '/bills/batch-delete', ({ db, body }) => {
  const ids = (body.ids as Id[]) ?? []
  db.bills = db.bills.filter((b) => !ids.includes(b.id))
  saveDb()
  return null
})

route('post', '/bills/import', ({ db, body }) => {
  const records = (body.records as BillForm[]) ?? []
  let success = 0
  let failed = 0
  records.forEach((record) => {
    try {
      validateBill(db, record)
      const now = dayjs().format('YYYY-MM-DD HH:mm:ss')
      db.bills.push({
        id: nextId('bill'),
        userId: db.user.id,
        type: record.type,
        amount: round2(toNumber(record.amount)),
        categoryId: record.categoryId,
        accountId: record.accountId,
        billDate: record.billDate,
        remark: record.remark ?? null,
        recurringBillId: null,
        recurringDate: null,
        createTime: now,
        updateTime: now,
      })
      success++
    } catch {
      failed++
    }
  })
  saveDb()
  return { success, failed }
})

function validateBill(db: MockDB, form: BillForm): void {
  if (!form.billDate) throw new MockError('请选择账单日期')
  const amount = toNumber(form.amount)
  if (!(amount > 0)) throw new MockError('金额必须大于 0')
  const category = db.categories.find((c) => c.id === form.categoryId)
  if (!category) throw new MockError('请选择有效的分类')
  if (category.type !== form.type) throw new MockError('分类类型与账单类型不一致')
  if (!db.accounts.some((a) => a.id === form.accountId)) throw new MockError('请选择有效的账户')
}

/* ------------------------------- 转账 ------------------------------- */

route('get', '/transfers', ({ db, query }) => {
  const page = Math.max(toNumber(query.page, 1), 1)
  const size = Math.max(toNumber(query.size, 20), 1)
  const accountId = toOptionalNumber(query.accountId)
  let list = db.transfers.slice().sort((a, b) => (a.transferDate < b.transferDate ? 1 : -1))
  if (accountId !== undefined) {
    list = list.filter((t) => t.fromAccountId === accountId || t.toAccountId === accountId)
  }
  return pageOf(
    list.map((t) => ({
      ...t,
      fromAccountName: db.accounts.find((a) => a.id === t.fromAccountId)?.name ?? null,
      toAccountName: db.accounts.find((a) => a.id === t.toAccountId)?.name ?? null,
    })),
    page,
    size,
  )
})

route('post', '/transfers', ({ db, body }) => {
  const form = body as unknown as TransferForm
  const amount = toNumber(form.amount)
  if (!(amount > 0)) throw new MockError('转账金额必须大于 0')
  if (form.fromAccountId === form.toAccountId) throw new MockError('转出与转入账户不能相同')
  findAccount(db, form.fromAccountId)
  findAccount(db, form.toAccountId)
  const balances = computeBalances(db)
  if ((balances.get(form.fromAccountId) ?? 0) < amount) {
    throw new MockError('转出账户余额不足')
  }
  const now = dayjs().format('YYYY-MM-DD HH:mm:ss')
  const transfer: Transfer = {
    id: nextId('transfer'),
    userId: db.user.id,
    fromAccountId: form.fromAccountId,
    toAccountId: form.toAccountId,
    amount: round2(amount),
    transferDate: form.transferDate || formatDate(new Date()),
    remark: form.remark ?? null,
    createTime: now,
    updateTime: now,
  }
  db.transfers.push(transfer)
  saveDb()
  return transfer
})

route('delete', '/transfers/(\\d+)', ({ db, path }) => {
  db.transfers = db.transfers.filter((t) => t.id !== Number(path[0]))
  saveDb()
  return null
})

/* ------------------------------- 预算 ------------------------------- */

route('get', '/budgets', ({ db, query }) => {
  const year = toNumber(query.year, dayjs().year())
  const month = toNumber(query.month, dayjs().month() + 1)
  const start = dayjs(`${year}-${String(month).padStart(2, '0')}-01`)
  const bills = billsInRange(
    db.bills,
    start.startOf('month').format('YYYY-MM-DD'),
    start.endOf('month').format('YYYY-MM-DD'),
  )
  return buildBudgetUsage(db, year, month, bills)
})

route('post', '/budgets', ({ db, body }) => {
  const form = body as unknown as BudgetForm
  if (!(toNumber(form.amount) > 0)) throw new MockError('预算金额必须大于 0')
  const categoryId = form.categoryId ?? 0
  if (db.budgets.some((b) => b.year === form.year && b.month === form.month && b.categoryId === categoryId)) {
    throw new MockError('该分类本月已设置预算，请直接修改')
  }
  const now = dayjs().format('YYYY-MM-DD HH:mm:ss')
  const budget: Budget = {
    id: nextId('budget'),
    userId: db.user.id,
    categoryId,
    year: form.year,
    month: form.month,
    amount: round2(toNumber(form.amount)),
    createTime: now,
    updateTime: now,
  }
  db.budgets.push(budget)
  saveDb()
  return budget
})

route('put', '/budgets/(\\d+)', ({ db, path, body }) => {
  const budget = db.budgets.find((b) => b.id === Number(path[0]))
  if (!budget) throw new MockError('预算不存在', 404)
  const form = body as unknown as BudgetForm
  if (!(toNumber(form.amount) > 0)) throw new MockError('预算金额必须大于 0')
  budget.amount = round2(toNumber(form.amount))
  budget.updateTime = dayjs().format('YYYY-MM-DD HH:mm:ss')
  saveDb()
  return budget
})

route('delete', '/budgets/(\\d+)', ({ db, path }) => {
  db.budgets = db.budgets.filter((b) => b.id !== Number(path[0]))
  saveDb()
  return null
})

route('post', '/budgets/copy', ({ db, body }) => {
  const year = toNumber(body.year, dayjs().year())
  const month = toNumber(body.month, dayjs().month() + 1)
  const target = dayjs(`${year}-${String(month).padStart(2, '0')}-01`)
  const prev = target.subtract(1, 'month')
  const prevBudgets = db.budgets.filter(
    (b) => b.year === prev.year() && b.month === prev.month() + 1,
  )
  if (prevBudgets.length === 0) throw new MockError('上月没有可复制的预算')
  let success = 0
  prevBudgets.forEach((budget) => {
    const exists = db.budgets.some(
      (b) => b.year === year && b.month === month && b.categoryId === budget.categoryId,
    )
    if (exists) return
    db.budgets.push({
      id: nextId('budget'),
      userId: db.user.id,
      categoryId: budget.categoryId,
      year,
      month,
      amount: budget.amount,
      createTime: dayjs().format('YYYY-MM-DD HH:mm:ss'),
      updateTime: dayjs().format('YYYY-MM-DD HH:mm:ss'),
    })
    success++
  })
  saveDb()
  return { success }
})

route('get', '/budgets/history', ({ db, query }) => {
  const endYear = toNumber(query.year, dayjs().year())
  const endMonth = toNumber(query.month, 12)
  const end = dayjs(`${endYear}-${String(endMonth).padStart(2, '0')}-01`)
  return Array.from({ length: 12 }, (_, index) => {
    const date = end.subtract(11 - index, 'month')
    const year = date.year()
    const month = date.month() + 1
    const bills = billsInRange(
      db.bills,
      date.startOf('month').format('YYYY-MM-DD'),
      date.endOf('month').format('YYYY-MM-DD'),
    )
    const usage = buildBudgetUsage(db, year, month, bills)
    const total = usage.find((item) => item.categoryId === 0)
    const used = round2(usage.reduce((sum, item) => sum + (item.categoryId === 0 ? 0 : item.used), 0))
    return {
      year,
      month,
      amount: total?.amount ?? 0,
      used: total ? total.used : used,
      percent: total && total.amount > 0 ? total.used / total.amount : 0,
    }
  })
})

/* ------------------------------- 统计 ------------------------------- */

route('get', '/statistics/dashboard', ({ db, query }) => {
  const year = toNumber(query.year, dayjs().year())
  const month = toNumber(query.month, dayjs().month() + 1)
  return buildDashboard(db, year, month)
})

route('get', '/statistics/month', ({ db, query }) => {
  const year = toNumber(query.year, dayjs().year())
  const month = toNumber(query.month, dayjs().month() + 1)
  return buildMonthReport(db, year, month)
})

route('get', '/statistics/year', ({ db, query }) => {
  const year = toNumber(query.year, dayjs().year())
  return buildYearReport(db, year)
})

route('get', '/statistics/custom', ({ db, query }) => {
  const startDate = asString(query.startDate) || dayjs().startOf('year').format('YYYY-MM-DD')
  const endDate = asString(query.endDate) || dayjs().format('YYYY-MM-DD')
  return buildCustomReport(db, startDate, endDate)
})

route('post', '/statistics/refresh', () => null)

/* ------------------------------- 定期账单 ------------------------------- */

route('get', '/recurring-bills', ({ db, query }) => {
  const status = asBool(query.status)
  const keyword = asString(query.keyword).trim()
  return db.recurring
    .filter((r) => (status === undefined ? true : r.status === status))
    .filter((r) => (keyword ? r.name.includes(keyword) : true))
    .map((r) => enrichRecurring(db, r))
    .sort((a, b) => Number(b.status) - Number(a.status) || a.id - b.id)
})

route('post', '/recurring-bills', ({ db, body }) => {
  const form = body as unknown as RecurringBillForm
  if (!form.name?.trim()) throw new MockError('请输入规则名称')
  if (!(toNumber(form.amount) > 0)) throw new MockError('金额必须大于 0')
  findCategory(db, form.categoryId)
  findAccount(db, form.accountId)
  const now = dayjs().format('YYYY-MM-DD HH:mm:ss')
  const item: RecurringBill = {
    id: nextId('recurring'),
    userId: db.user.id,
    name: form.name.trim(),
    type: form.type,
    amount: round2(toNumber(form.amount)),
    categoryId: form.categoryId,
    accountId: form.accountId,
    cycleType: form.cycleType,
    startDate: form.startDate,
    endDate: form.endDate ?? null,
    nextDate: form.startDate,
    status: form.status ?? true,
    remark: form.remark ?? null,
    createTime: now,
    updateTime: now,
  }
  db.recurring.push(item)
  saveDb()
  return enrichRecurring(db, item)
})

route('put', '/recurring-bills/(\\d+)/status', ({ db, path, body }) => {
  const item = db.recurring.find((r) => r.id === Number(path[0]))
  if (!item) throw new MockError('规则不存在', 404)
  item.status = Boolean(body.status)
  item.updateTime = dayjs().format('YYYY-MM-DD HH:mm:ss')
  saveDb()
  return null
})

route('post', '/recurring-bills/(\\d+)/run', ({ db, path }) => {
  const item = db.recurring.find((r) => r.id === Number(path[0]))
  if (!item) throw new MockError('规则不存在', 404)
  const date = item.nextDate ?? item.startDate
  const now = dayjs().format('YYYY-MM-DD HH:mm:ss')
  const bill: Bill = {
    id: nextId('bill'),
    userId: db.user.id,
    type: item.type,
    amount: item.amount,
    categoryId: item.categoryId,
    accountId: item.accountId,
    billDate: date,
    remark: item.remark ?? item.name,
    recurringBillId: item.id,
    recurringDate: date,
    createTime: now,
    updateTime: now,
  }
  db.bills.push(bill)
  item.nextDate = advanceDate(date, item.cycleType)
  item.updateTime = now
  saveDb()
  return enrichBill(db, bill)
})

route('get', '/recurring-bills/(\\d+)/records', ({ db, path, query }) => {
  const id = Number(path[0])
  const page = Math.max(toNumber(query.page, 1), 1)
  const size = Math.max(toNumber(query.size, 10), 1)
  const list = db.bills
    .filter((b) => b.recurringBillId === id)
    .sort((a, b) => (a.billDate < b.billDate ? 1 : -1))
    .map((b) => enrichBill(db, b))
  return pageOf(list, page, size)
})

route('put', '/recurring-bills/(\\d+)', ({ db, path, body }) => {
  const item = db.recurring.find((r) => r.id === Number(path[0]))
  if (!item) throw new MockError('规则不存在', 404)
  const form = body as unknown as RecurringBillForm
  if (!(toNumber(form.amount) > 0)) throw new MockError('金额必须大于 0')
  findCategory(db, form.categoryId)
  findAccount(db, form.accountId)
  Object.assign(item, {
    name: form.name.trim(),
    type: form.type,
    amount: round2(toNumber(form.amount)),
    categoryId: form.categoryId,
    accountId: form.accountId,
    cycleType: form.cycleType,
    startDate: form.startDate,
    endDate: form.endDate ?? null,
    status: form.status ?? item.status,
    remark: form.remark ?? null,
    nextDate: item.nextDate ?? form.startDate,
    updateTime: dayjs().format('YYYY-MM-DD HH:mm:ss'),
  })
  saveDb()
  return enrichRecurring(db, item)
})

route('delete', '/recurring-bills/(\\d+)', ({ db, path }) => {
  db.recurring = db.recurring.filter((r) => r.id !== Number(path[0]))
  saveDb()
  return null
})

/* ------------------------------- 数据管理 ------------------------------- */

function countData(db: MockDB): DataCounts {
  return {
    bills: db.bills.length,
    categories: db.categories.length,
    accounts: db.accounts.length,
    budgets: db.budgets.length,
    recurringBills: db.recurring.length,
    transfers: db.transfers.length,
  }
}

route('get', '/data/overview', ({ db }) => ({
  counts: countData(db),
  lastBackupTime: db.lastBackupTime,
  backups: db.backups.slice().sort((a, b) => (a.createTime < b.createTime ? 1 : -1)),
  dbSize: new Blob([localStorage.getItem('myfinance_mock_db_v1') ?? '']).size,
}))

route('post', '/data/backup', ({ db, body }) => {
  const now = dayjs()
  const snapshot = {
    accounts: db.accounts,
    categories: db.categories,
    bills: db.bills,
    budgets: db.budgets,
    recurring: db.recurring,
    transfers: db.transfers,
    configs: db.configs,
  }
  const record: BackupRecord = {
    id: `backup-${now.format('YYYYMMDDHHmmss')}`,
    fileName: `myfinance-backup-${now.format('YYYYMMDDHHmmss')}.json`,
    size: new Blob([JSON.stringify(snapshot)]).size,
    createTime: now.format('YYYY-MM-DD HH:mm:ss'),
    remark: asString(body.remark) || null,
  }
  db.backups.unshift(record)
  db.lastBackupTime = record.createTime
  saveDb()
  return record
})

route('delete', '/data/backup/([\\w-]+)', ({ db, path }) => {
  db.backups = db.backups.filter((b) => b.id !== path[0])
  saveDb()
  return null
})

route('post', '/data/restore/([\\w-]+)', ({ db, path }) => {
  if (!db.backups.some((b) => b.id === path[0])) throw new MockError('备份记录不存在', 404)
  saveDb()
  return null
})

route('get', '/data/snapshot', ({ db }) => ({
  accounts: db.accounts,
  categories: db.categories,
  bills: db.bills,
  budgets: db.budgets,
  recurring: db.recurring,
  transfers: db.transfers,
  configs: db.configs,
}))

route('post', '/data/snapshot', ({ db, body }) => {
  db.accounts = (body.accounts as Account[]) ?? db.accounts
  db.categories = (body.categories as Category[]) ?? db.categories
  db.bills = (body.bills as Bill[]) ?? db.bills
  db.budgets = (body.budgets as Budget[]) ?? db.budgets
  db.recurring = (body.recurring as RecurringBill[]) ?? db.recurring
  db.transfers = (body.transfers as Transfer[]) ?? db.transfers
  db.configs = (body.configs as SystemConfig[]) ?? db.configs
  saveDb()
  return null
})

/* ------------------------------- 设置 ------------------------------- */

route('get', '/settings', ({ db }) => db.configs)

route('put', '/settings', ({ db, body }) => {
  const items = Array.isArray(body) ? (body as { configKey: string; configValue: string }[]) : []
  items.forEach((item) => {
    const existing = db.configs.find((c) => c.configKey === item.configKey)
    if (existing) {
      existing.configValue = item.configValue
      existing.updateTime = dayjs().format('YYYY-MM-DD HH:mm:ss')
    } else {
      db.configs.push({
        id: nextId('config'),
        userId: db.user.id,
        configKey: item.configKey,
        configValue: item.configValue,
        createTime: dayjs().format('YYYY-MM-DD HH:mm:ss'),
        updateTime: dayjs().format('YYYY-MM-DD HH:mm:ss'),
      })
    }
  })
  saveDb()
  return null
})

route('get', '/system/info', () => ({
  appName: 'MyFinance',
  version: '1.0.0',
  backend: 'Spring Boot 4 · Mock 数据模式',
  database: 'PostgreSQL 16',
  javaVersion: '21',
  serverPort: 9081,
  time: dayjs().format('YYYY-MM-DD HH:mm:ss'),
}))

/* ------------------------------- 适配器 ------------------------------- */

function parseBody(config: InternalAxiosRequestConfig): Record<string, unknown> {
  const data = config.data as unknown
  if (!data) return {}
  if (typeof data === 'string') {
    try {
      return JSON.parse(data) as Record<string, unknown>
    } catch {
      return {}
    }
  }
  if (typeof data === 'object') return data as Record<string, unknown>
  return {}
}

function result<T>(config: InternalAxiosRequestConfig, data: T, status = 200, code = 200, message = 'ok'): AxiosResponse {
  return {
    data: { code, message, data },
    status,
    statusText: status === 200 ? 'OK' : 'ERROR',
    headers: {},
    config,
  }
}

function normalizePath(url: string | undefined): string {
  const raw = (url ?? '').replace(/^https?:\/\/[^/]+/, '')
  const withoutBase = raw.replace(/^\/api/, '')
  const clean = withoutBase.split('?')[0] ?? ''
  return clean.startsWith('/') ? clean : `/${clean}`
}

export const mockAdapter: AxiosAdapter = async (config) => {
  const method = (config.method ?? 'get').toLowerCase()
  const path = normalizePath(config.url)
  const query = (config.params ?? {}) as Record<string, unknown>
  const body = parseBody(config)

  await new Promise((resolve) => setTimeout(resolve, 120 + Math.random() * 220))

  const db = loadDb()

  const isPublic = path === '/auth/login' || path === '/auth/register' || path === '/system/info'
  const authorization = String(config.headers?.Authorization ?? '')
  const token = authorization.replace(/^Bearer\s+/i, '')
  if (!isPublic && token !== db.token && !path.startsWith('/system')) {
    return result(config, null, 401, 401, '登录状态已失效，请重新登录')
  }

  for (const item of routes) {
    if (item.method !== method) continue
    const match = item.pattern.exec(path)
    if (!match) continue
    const segments = match.slice(1).map((value) => value ?? '')
    try {
      const data = item.handler({ db, params: query, query, path: segments, body })
      return result(config, data)
    } catch (error) {
      const err = error as MockError
      return result(config, null, 200, err.status ?? 400, err.message || '操作失败')
    }
  }

  return result(config, null, 200, 404, `Mock 未实现的接口：${method.toUpperCase()} ${path}`)
}

export { resetDb, buildSeed }
export type { MockDB }

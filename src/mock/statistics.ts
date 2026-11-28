import dayjs from 'dayjs'
import type {
  AccountStatItem,
  Bill,
  BudgetUsageItem,
  Category,
  CategoryStatItem,
  CustomReport,
  DailyTrendItem,
  DashboardData,
  MonthReport,
  MonthlyTrendItem,
  OverviewStat,
  YearReport,
} from '@/types'
import { round2, type MockDB } from './db'

function expenseBills(bills: Bill[]): Bill[] {
  return bills.filter((b) => b.type === 2)
}

export function billsInRange(bills: Bill[], startDate: string, endDate: string): Bill[] {
  return bills.filter((b) => b.billDate >= startDate && b.billDate <= endDate)
}

export function sumAmount(bills: Bill[], type: 1 | 2): number {
  return round2(
    bills.filter((b) => b.type === type).reduce((total, bill) => total + bill.amount, 0),
  )
}

/** 分类可能是二级分类，统计时归并到一级分类 */
export function topCategory(db: MockDB, categoryId: number): Category | undefined {
  const category = db.categories.find((c) => c.id === categoryId)
  if (!category) return undefined
  if (!category.parentId) return category
  return db.categories.find((c) => c.id === category.parentId) ?? category
}

export function categoryNames(db: MockDB): Map<number, Category> {
  return new Map(db.categories.map((c) => [c.id, c]))
}

export function buildCategoryStats(
  db: MockDB,
  bills: Bill[],
  type: 1 | 2,
): CategoryStatItem[] {
  const filtered = bills.filter((b) => b.type === type)
  const total = filtered.reduce((sum, b) => sum + b.amount, 0)
  const grouped = new Map<number, { amount: number; count: number; category: Category }>()

  filtered.forEach((bill) => {
    const category = topCategory(db, bill.categoryId)
    if (!category) return
    const current = grouped.get(category.id)
    if (current) {
      current.amount += bill.amount
      current.count += 1
    } else {
      grouped.set(category.id, { amount: bill.amount, count: 1, category })
    }
  })

  return [...grouped.values()]
    .map((item) => ({
      categoryId: item.category.id,
      categoryName: item.category.name,
      icon: item.category.icon,
      color: item.category.color,
      amount: round2(item.amount),
      count: item.count,
      percent: total > 0 ? item.amount / total : 0,
    }))
    .sort((a, b) => b.amount - a.amount)
}

export function buildAccountStats(db: MockDB, bills: Bill[]): AccountStatItem[] {
  const totalExpense = sumAmount(bills, 2)
  return db.accounts
    .map((account) => {
      const accountBills = bills.filter((b) => b.accountId === account.id)
      const expense = sumAmount(accountBills, 2)
      return {
        accountId: account.id,
        accountName: account.name,
        color: account.color,
        income: sumAmount(accountBills, 1),
        expense,
        amount: expense,
        count: accountBills.length,
        percent: totalExpense > 0 ? expense / totalExpense : 0,
      }
    })
    .filter((item) => item.count > 0)
    .sort((a, b) => b.amount - a.amount)
}

export function buildDailyTrend(startDate: string, endDate: string, bills: Bill[]): DailyTrendItem[] {
  const map = new Map<string, DailyTrendItem>()
  const start = dayjs(startDate)
  const end = dayjs(endDate)
  const days = Math.max(end.diff(start, 'day') + 1, 1)
  for (let i = 0; i < days; i++) {
    const date = start.add(i, 'day')
    const key = date.format('YYYY-MM-DD')
    map.set(key, { date: key, label: date.format('M/D'), income: 0, expense: 0 })
  }
  bills.forEach((bill) => {
    const item = map.get(bill.billDate)
    if (!item) return
    if (bill.type === 1) item.income += bill.amount
    else item.expense += bill.amount
  })
  return [...map.values()].map((item) => ({
    ...item,
    income: round2(item.income),
    expense: round2(item.expense),
  }))
}

export function buildMonthlyTrend(year: number, bills: Bill[]): MonthlyTrendItem[] {
  return Array.from({ length: 12 }, (_, index) => {
    const monthBills = bills.filter((b) => dayjs(b.billDate).year() === year && dayjs(b.billDate).month() === index)
    const income = sumAmount(monthBills, 1)
    const expense = sumAmount(monthBills, 2)
    return {
      month: index + 1,
      label: `${index + 1}月`,
      income,
      expense,
      balance: round2(income - expense),
    }
  })
}

export function buildBudgetUsage(db: MockDB, year: number, month: number, bills: Bill[]): BudgetUsageItem[] {
  const monthBills = expenseBills(bills)
  const categories = categoryNames(db)
  return db.budgets
    .filter((budget) => budget.year === year && budget.month === month)
    .map((budget) => {
      const isTotal = budget.categoryId === 0
      const relatedIds = isTotal
        ? null
        : collectCategoryIds(db, budget.categoryId)
      const used = round2(
        monthBills
          .filter((bill) => {
            if (!relatedIds) return true
            const top = topCategory(db, bill.categoryId)
            return relatedIds.includes(bill.categoryId) || (top ? relatedIds.includes(top.id) : false)
          })
          .reduce((sum, bill) => sum + bill.amount, 0),
      )
      const category = isTotal ? undefined : categories.get(budget.categoryId)
      return {
        id: budget.id,
        categoryId: budget.categoryId,
        categoryName: isTotal ? '总预算' : (category?.name ?? '未知分类'),
        icon: isTotal ? 'Wallet' : (category?.icon ?? null),
        color: isTotal ? '#5B8FF9' : (category?.color ?? null),
        year,
        month,
        amount: budget.amount,
        used,
        remaining: round2(budget.amount - used),
        percent: budget.amount > 0 ? used / budget.amount : 0,
        over: used > budget.amount,
      }
    })
    .sort((a, b) => (a.categoryId === 0 ? -1 : b.categoryId === 0 ? 1 : b.percent - a.percent))
}

function collectCategoryIds(db: MockDB, categoryId: number): number[] {
  const ids = [categoryId]
  db.categories.filter((c) => c.parentId === categoryId).forEach((child) => ids.push(child.id))
  return ids
}

export function buildOverview(db: MockDB, year: number, month: number, bills: Bill[]): OverviewStat {
  const monthStart = dayjs(`${year}-${String(month).padStart(2, '0')}-01`)
  const startDate = monthStart.startOf('month').format('YYYY-MM-DD')
  const endDate = monthStart.endOf('month').format('YYYY-MM-DD')
  const monthBills = billsInRange(bills, startDate, endDate)
  const income = sumAmount(monthBills, 1)
  const expense = sumAmount(monthBills, 2)
  const balance = round2(income - expense)

  const today = dayjs()
  const todayKey = today.format('YYYY-MM-DD')
  const todayBills = billsInRange(bills, todayKey, todayKey)

  const lastStart = monthStart.subtract(1, 'month')
  const lastMonthBills = billsInRange(
    bills,
    lastStart.startOf('month').format('YYYY-MM-DD'),
    lastStart.endOf('month').format('YYYY-MM-DD'),
  )
  const lastMonthIncome = sumAmount(lastMonthBills, 1)
  const lastMonthExpense = sumAmount(lastMonthBills, 2)

  const change = (current: number, last: number) =>
    last > 0 ? round2(((current - last) / last) * 100) : 0

  return {
    year,
    month,
    income,
    expense,
    balance,
    savingRate: income > 0 ? balance / income : 0,
    todayIncome: sumAmount(todayBills, 1),
    todayExpense: sumAmount(todayBills, 2),
    lastMonthIncome,
    lastMonthExpense,
    lastMonthBalance: round2(lastMonthIncome - lastMonthExpense),
    incomeChange: change(income, lastMonthIncome),
    expenseChange: change(expense, lastMonthExpense),
    billCount: monthBills.length,
  }
}

function recentBills(db: MockDB, bills: Bill[], size: number): Bill[] {
  return [...bills]
    .sort((a, b) => (a.billDate === b.billDate ? b.id - a.id : a.billDate < b.billDate ? 1 : -1))
    .slice(0, size)
    .map((bill) => enrichBill(db, bill))
}

function enrichBill(db: MockDB, bill: Bill): Bill {
  const category = db.categories.find((item) => item.id === bill.categoryId)
  const account = db.accounts.find((item) => item.id === bill.accountId)
  return {
    ...bill,
    categoryName: category?.name ?? null,
    categoryIcon: category?.icon ?? null,
    categoryColor: category?.color ?? null,
    accountName: account?.name ?? null,
  }
}

export function buildDashboard(db: MockDB, year: number, month: number): DashboardData {
  const monthStart = dayjs(`${year}-${String(month).padStart(2, '0')}-01`)
  const startDate = monthStart.startOf('month').format('YYYY-MM-DD')
  const endDate = monthStart.endOf('month').format('YYYY-MM-DD')
  const monthBills = billsInRange(db.bills, startDate, endDate)
  const today = dayjs()
  const trendEnd = dayjs(endDate).isAfter(today) ? today.format('YYYY-MM-DD') : endDate

  return {
    overview: buildOverview(db, year, month, db.bills),
    dailyTrend: buildDailyTrend(startDate, trendEnd, monthBills),
    monthlyTrend: buildMonthlyTrend(year, db.bills),
    expenseCategories: buildCategoryStats(db, monthBills, 2),
    incomeCategories: buildCategoryStats(db, monthBills, 1),
    recentBills: recentBills(db, db.bills, 10),
    expenseRanking: buildCategoryStats(db, monthBills, 2).slice(0, 8),
    budgetUsage: buildBudgetUsage(db, year, month, monthBills),
  }
}

export function buildMonthReport(db: MockDB, year: number, month: number): MonthReport {
  const monthStart = dayjs(`${year}-${String(month).padStart(2, '0')}-01`)
  const startDate = monthStart.startOf('month').format('YYYY-MM-DD')
  const endDate = monthStart.endOf('month').format('YYYY-MM-DD')
  const monthBills = billsInRange(db.bills, startDate, endDate)
  const overview = buildOverview(db, year, month, db.bills)

  const weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'].map((label) => ({
    label,
    amount: 0,
  }))
  expenseBills(monthBills).forEach((bill) => {
    const index = dayjs(bill.billDate).day()
    const item = weekday[index]
    if (item) item.amount = round2(item.amount + bill.amount)
  })

  return {
    year,
    month,
    income: overview.income,
    expense: overview.expense,
    balance: overview.balance,
    savingRate: overview.savingRate,
    billCount: overview.billCount,
    incomeChange: overview.incomeChange,
    expenseChange: overview.expenseChange,
    dailyTrend: buildDailyTrend(startDate, endDate, monthBills),
    expenseCategories: buildCategoryStats(db, monthBills, 2),
    incomeCategories: buildCategoryStats(db, monthBills, 1),
    weekdayExpense: weekday,
  }
}

export function buildYearReport(db: MockDB, year: number): YearReport {
  const startDate = `${year}-01-01`
  const endDate = `${year}-12-31`
  const yearBills = billsInRange(db.bills, startDate, endDate)
  const income = sumAmount(yearBills, 1)
  const expense = sumAmount(yearBills, 2)
  const balance = round2(income - expense)

  return {
    year,
    income,
    expense,
    balance,
    savingRate: income > 0 ? balance / income : 0,
    billCount: yearBills.length,
    months: buildMonthlyTrend(year, db.bills),
    expenseCategories: buildCategoryStats(db, yearBills, 2),
    incomeCategories: buildCategoryStats(db, yearBills, 1),
    expenseRanking: buildCategoryStats(db, yearBills, 2).slice(0, 10),
  }
}

export function buildCustomReport(db: MockDB, startDate: string, endDate: string): CustomReport {
  const bills = billsInRange(db.bills, startDate, endDate)
  const income = sumAmount(bills, 1)
  const expense = sumAmount(bills, 2)

  return {
    startDate,
    endDate,
    income,
    expense,
    balance: round2(income - expense),
    billCount: bills.length,
    byCategory: buildCategoryStats(db, bills, 2),
    byAccount: buildAccountStats(db, bills),
    dailyTrend: buildDailyTrend(startDate, endDate, bills),
  }
}

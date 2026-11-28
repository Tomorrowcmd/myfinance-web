import type { Id } from './common'
import type { Bill } from './entity'

/** 账单筛选结果合计 */
export interface BillSummary {
  income: number
  expense: number
  balance: number
  count: number
}

/** 首页总览统计 */export interface OverviewStat {
  year: number
  month: number
  income: number
  expense: number
  balance: number
  /** 储蓄率：0 ~ 1 */
  savingRate: number
  todayIncome: number
  todayExpense: number
  lastMonthIncome: number
  lastMonthExpense: number
  lastMonthBalance: number
  /** 环比变化，正负百分比，如 12.5 表示增长 12.5% */
  incomeChange: number
  expenseChange: number
  billCount: number
}

/** 每日收支趋势 */
export interface DailyTrendItem {
  date: string
  label: string
  income: number
  expense: number
}

/** 月度收支对比 */
export interface MonthlyTrendItem {
  month: number
  label: string
  income: number
  expense: number
  balance: number
}

/** 分类统计 */
export interface CategoryStatItem {
  categoryId: Id
  categoryName: string
  icon: string | null
  color: string | null
  amount: number
  count: number
  /** 占比：0 ~ 1 */
  percent: number
}

/** 账户统计 */
export interface AccountStatItem {
  accountId: Id
  accountName: string
  color: string | null
  income: number
  expense: number
  amount: number
  count: number
  percent: number
}

/** 预算使用情况 */
export interface BudgetUsageItem {
  id: Id | null
  categoryId: Id
  categoryName: string
  icon: string | null
  color: string | null
  year: number
  month: number
  amount: number
  used: number
  remaining: number
  /** 0 ~ 1 及以上，超出预算会大于 1 */
  percent: number
  over: boolean
}

/** 首页总览聚合数据 */
export interface DashboardData {
  overview: OverviewStat
  dailyTrend: DailyTrendItem[]
  monthlyTrend: MonthlyTrendItem[]
  expenseCategories: CategoryStatItem[]
  incomeCategories: CategoryStatItem[]
  recentBills: Bill[]
  expenseRanking: CategoryStatItem[]
  budgetUsage: BudgetUsageItem[]
}

/** 月度报表 */
export interface MonthReport {
  year: number
  month: number
  income: number
  expense: number
  balance: number
  savingRate: number
  billCount: number
  incomeChange: number
  expenseChange: number
  dailyTrend: DailyTrendItem[]
  expenseCategories: CategoryStatItem[]
  incomeCategories: CategoryStatItem[]
  weekdayExpense: { label: string; amount: number }[]
}

/** 年度报表 */
export interface YearReport {
  year: number
  income: number
  expense: number
  balance: number
  savingRate: number
  billCount: number
  months: MonthlyTrendItem[]
  expenseCategories: CategoryStatItem[]
  incomeCategories: CategoryStatItem[]
  expenseRanking: CategoryStatItem[]
}

/** 自定义区间报表 */
export interface CustomReport {
  startDate: string
  endDate: string
  income: number
  expense: number
  balance: number
  billCount: number
  byCategory: CategoryStatItem[]
  byAccount: AccountStatItem[]
  dailyTrend: DailyTrendItem[]
}

/** 预算月度历史 */
export interface BudgetHistoryItem {
  year: number
  month: number
  amount: number
  used: number
  percent: number
}

/** 数据管理：记录数量 */
export interface DataCounts {
  bills: number
  categories: number
  accounts: number
  budgets: number
  recurringBills: number
  transfers: number
}

/** 数据管理：备份记录 */
export interface BackupRecord {
  id: string
  fileName: string
  size: number
  createTime: string
  remark?: string | null
}

/** 数据管理：概览 */
export interface DataOverview {
  counts: DataCounts
  lastBackupTime: string | null
  backups: BackupRecord[]
  dbSize?: number
}

/**
 * 预算与统计报表相关接口
 * 对应后端前缀：/api/budgets（增删改查 / 复制上月 / 历史）、/api/statistics（总览 / 月度 / 年度报表）
 */
import { del, get, post, put } from './request'
import type {
  Budget,
  BudgetForm,
  BudgetHistoryItem,
  BudgetUsageItem,
  DashboardData,
  Id,
  MonthReport,
  YearReport,
} from '@/types'

/** 某月预算及使用情况 */
export function listBudgets(params: { year: number; month: number }) {
  return get<BudgetUsageItem[]>('/budgets', params)
}

/** 新增预算 */
export function createBudget(data: BudgetForm) {
  return post<Budget>('/budgets', data)
}

/** 修改预算 */
export function updateBudget(id: Id, data: BudgetForm) {
  return put<Budget>(`/budgets/${id}`, data)
}

/** 删除预算 */
export function deleteBudget(id: Id) {
  return del<void>(`/budgets/${id}`)
}

/** 复制上月预算 */
export function copyLastMonthBudget(params: { year: number; month: number }) {
  return post<{ success: number }>('/budgets/copy', params)
}

/** 预算历史（近 12 个月） */
export function getBudgetHistory(params: { year: number; month?: number }) {
  return get<BudgetHistoryItem[]>('/budgets/history', params)
}

/** 首页总览聚合数据 */
export function getDashboard(params: { year: number; month: number }) {
  return get<DashboardData>('/statistics/dashboard', params)
}

/** 月度报表 */
export function getMonthReport(params: { year: number; month: number }) {
  return get<MonthReport>('/statistics/month', params)
}

/** 年度报表 */
export function getYearReport(params: { year: number }) {
  return get<YearReport>('/statistics/year', params)
}

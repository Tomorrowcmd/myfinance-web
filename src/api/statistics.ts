/**
 * 统计相关接口（自定义区间）
 * 对应后端前缀：/api/statistics（自定义区间报表 / 统计缓存刷新）
 */
import { get, post } from './request'
import type { CustomReport, DateRangeQuery } from '@/types'

/** 自定义区间统计 */
export function getCustomReport(params: DateRangeQuery) {
  return get<CustomReport>('/statistics/custom', params)
}

/** 按分类 / 账户 / 类型统计（报表页快速切换） */
export function getStatisticsByCategory(params: {
  type?: 1 | 2
  startDate?: string
  endDate?: string
}) {
  return get<CustomReport>('/statistics/custom', params)
}

/** 前端触发一次统计缓存刷新（可选，后端实现） */
export function refreshStatistics() {
  return post<void>('/statistics/refresh')
}

/**
 * 通用契约类型
 */
export type Id = number

/** 后端统一响应结构 */
export interface ApiResult<T = unknown> {
  code: number
  message: string
  data: T
}

/** 分页请求参数 */
export interface PageQuery {
  page?: number
  size?: number
}

/** 分页响应结构 */
export interface PageResult<T> {
  records: T[]
  total: number
  page: number
  size: number
}

/** 日期范围（yyyy-MM-dd） */
export interface DateRangeQuery {
  startDate?: string
  endDate?: string
}

export type SortOrder = 'asc' | 'desc'

export type ThemeMode = 'light' | 'dark'

/** 下拉选项 */
export interface OptionItem<T = string | number> {
  label: string
  value: T
}

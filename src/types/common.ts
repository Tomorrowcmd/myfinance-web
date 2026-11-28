/**
 * 通用契约类型
 */
/** 主键ID */
export type Id = number

/** 后端统一响应结构 */
export interface ApiResult<T = unknown> {
  /** 业务状态码，0 或 200 视为成功 */
  code: number
  /** 提示信息（失败时为错误原因） */
  message: string
  /** 业务数据 */
  data: T
}

/** 分页请求参数 */
export interface PageQuery {
  /** 页码 */
  page?: number
  /** 每页条数 */
  size?: number
}

/** 分页响应结构 */
export interface PageResult<T> {
  /** 当前页数据列表 */
  records: T[]
  /** 总条数 */
  total: number
  /** 当前页码 */
  page: number
  /** 每页条数 */
  size: number
}

/** 日期范围（yyyy-MM-dd） */
export interface DateRangeQuery {
  startDate?: string
  endDate?: string
}

/** 排序方向：升序 / 降序 */
export type SortOrder = 'asc' | 'desc'

/** 主题模式：浅色 / 深色 */
export type ThemeMode = 'light' | 'dark'

/** 下拉选项 */
export interface OptionItem<T = string | number> {
  /** 显示文本 */
  label: string
  /** 选项值 */
  value: T
}

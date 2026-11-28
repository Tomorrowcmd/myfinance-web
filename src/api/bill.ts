/**
 * 收支账单相关接口
 * 对应后端前缀：/api/bills（分页查询 / 合计 / 增删改查 / 批量删除 / 批量导入）
 */
import { del, get, post, put } from './request'
import type { Bill, BillForm, BillQuery, BillSummary, Id, PageResult } from '@/types'

/** 分页查询账单 */
export function listBills(query: BillQuery) {
  return get<PageResult<Bill>>('/bills', query)
}

/** 账单筛选结果合计（收入 / 支出 / 结余 / 笔数） */
export function getBillSummary(query: BillQuery) {
  return get<BillSummary>('/bills/summary', query)
}

/** 账单详情 */
export function getBill(id: Id) {
  return get<Bill>(`/bills/${id}`)
}

/** 新增账单 */
export function createBill(data: BillForm) {
  return post<Bill>('/bills', data)
}

/** 编辑账单 */
export function updateBill(id: Id, data: BillForm) {
  return put<Bill>(`/bills/${id}`, data)
}

/** 删除账单 */
export function deleteBill(id: Id) {
  return del<void>(`/bills/${id}`)
}

/** 批量删除账单 */
export function batchDeleteBills(ids: Id[]) {
  return post<void>('/bills/batch-delete', { ids })
}

/** 批量导入账单 */
export function importBills(records: BillForm[]) {
  return post<{ success: number; failed: number }>('/bills/import', { records })
}

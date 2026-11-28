/**
 * 定期账单规则相关接口
 * 对应后端前缀：/api/recurring-bills（规则增删改查 / 暂停恢复 / 手动执行 / 生成记录）
 */
import { del, get, post, put } from './request'
import type {
  Bill,
  Id,
  PageQuery,
  PageResult,
  RecurringBill,
  RecurringBillForm,
} from '@/types'

/** 定期账单规则列表 */
export function listRecurringBills(params?: { status?: boolean; keyword?: string }) {
  return get<RecurringBill[]>('/recurring-bills', params)
}

/** 新增规则 */
export function createRecurringBill(data: RecurringBillForm) {
  return post<RecurringBill>('/recurring-bills', data)
}

/** 编辑规则 */
export function updateRecurringBill(id: Id, data: RecurringBillForm) {
  return put<RecurringBill>(`/recurring-bills/${id}`, data)
}

/** 删除规则 */
export function deleteRecurringBill(id: Id) {
  return del<void>(`/recurring-bills/${id}`)
}

/** 暂停 / 恢复规则 */
export function toggleRecurringBill(id: Id, status: boolean) {
  return put<void>(`/recurring-bills/${id}/status`, { status })
}

/** 规则生成的历史账单 */
export function listRecurringBillRecords(id: Id, params: PageQuery) {
  return get<PageResult<Bill>>(`/recurring-bills/${id}/records`, params)
}

/** 手动执行一次规则（生成账单） */
export function runRecurringBill(id: Id) {
  return post<Bill>(`/recurring-bills/${id}/run`)
}

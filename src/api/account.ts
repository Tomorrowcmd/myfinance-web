/**
 * 账户与转账相关接口
 * 对应后端前缀：/api/accounts（增删改查 / 资金分布 / 收支明细）、/api/transfers（转账记录）
 */
import { del, get, post, put } from './request'
import type {
  Account,
  AccountForm,
  AccountStatItem,
  Bill,
  DateRangeQuery,
  Id,
  PageQuery,
  PageResult,
  Transfer,
  TransferForm,
} from '@/types'

/** 账户列表（默认只返回启用账户） */
export function listAccounts(params?: { status?: boolean; type?: number }) {
  return get<Account[]>('/accounts', params)
}

/** 账户详情 */
export function getAccount(id: Id) {
  return get<Account>(`/accounts/${id}`)
}

/** 新增账户 */
export function createAccount(data: AccountForm) {
  return post<Account>('/accounts', data)
}

/** 编辑账户 */
export function updateAccount(id: Id, data: AccountForm) {
  return put<Account>(`/accounts/${id}`, data)
}

/** 删除 / 停用账户 */
export function deleteAccount(id: Id) {
  return del<void>(`/accounts/${id}`)
}

/** 账户资金分布 */
export function getAccountDistribution() {
  return get<AccountStatItem[]>('/accounts/distribution')
}

/** 账户收支明细 */
export function getAccountSummary(id: Id, params: DateRangeQuery) {
  return get<{
    account: Account
    income: number
    expense: number
    billCount: number
    bills: Bill[]
  }>(`/accounts/${id}/summary`, params)
}

/** 转账列表 */
export function listTransfers(params?: PageQuery & DateRangeQuery & { accountId?: Id }) {
  return get<PageResult<Transfer>>('/transfers', params)
}

/** 新增转账 */
export function createTransfer(data: TransferForm) {
  return post<Transfer>('/transfers', data)
}

/** 删除转账 */
export function deleteTransfer(id: Id) {
  return del<void>(`/transfers/${id}`)
}

/**
 * 实体类型：与后端数据库表一一对应，字段名与后端返回的 JSON 保持一致
 * 文件后半部分为新增 / 编辑用的表单类型与查询参数类型
 */
import type { Id } from './common'

/** 账单类型：1 收入，2 支出 */
export type BillType = 1 | 2

/** 账户类型：1 现金，2 银行卡，3 第三方支付，4 其他 */
export type AccountType = 1 | 2 | 3 | 4

/** 分类类型：1 收入，2 支出 */
export type CategoryType = 1 | 2

/** 定期账单周期：1 每天，2 每周，3 每月，4 每年 */
export type CycleType = 1 | 2 | 3 | 4

/** 用户 sys_user */
export interface User {
  id: Id
  username: string
  nickname: string | null
  avatar: string | null
  /** 账号是否启用 */
  status: boolean
  createTime: string
  updateTime: string
}

/** 账户 account */
export interface Account {
  id: Id
  userId: Id
  name: string
  type: AccountType
  /** 初始余额 */
  initialBalance: number
  /** 当前余额 */
  currentBalance: number
  /** 币种，如 CNY */
  currency: string
  icon: string | null
  color: string | null
  remark: string | null
  /** 是否启用 */
  status: boolean
  createTime: string
  updateTime: string
}

/** 分类 category */
export interface Category {
  id: Id
  userId: Id
  name: string
  type: CategoryType
  /** 父分类ID，0 表示顶级 */
  parentId: Id
  icon: string | null
  color: string | null
  /** 排序值 */
  sort: number
  /** 是否启用 */
  status: boolean
  createTime: string
  updateTime: string
  /** 子分类，前端组装，后端可不返回 */
  children?: Category[]
}

/** 月度预算 budget */
export interface Budget {
  id: Id
  userId: Id
  /** 分类ID，0 表示总预算 */
  categoryId: Id
  year: number
  month: number
  amount: number
  createTime: string
  updateTime: string
}

/** 收支账单 bill */
export interface Bill {
  id: Id
  userId: Id
  type: BillType
  amount: number
  categoryId: Id
  accountId: Id
  /** 账单发生日期 yyyy-MM-dd */
  billDate: string
  remark: string | null
  /** 关联的定期账单规则ID，手动记账为 null */
  recurringBillId: Id | null
  /** 账单归属的定期周期日期（由定期规则生成时） */
  recurringDate: string | null
  createTime: string
  updateTime: string
  /** 列表展示用的关联名称，后端可直接返回 */
  categoryName?: string | null
  categoryIcon?: string | null
  categoryColor?: string | null
  accountName?: string | null
}

/** 定期账单规则 recurring_bill */
export interface RecurringBill {
  id: Id
  userId: Id
  name: string
  type: BillType
  amount: number
  categoryId: Id
  accountId: Id
  cycleType: CycleType
  /** 规则生效开始日期 */
  startDate: string
  /** 规则结束日期，null 表示不限 */
  endDate: string | null
  /** 下次生成账单的日期 */
  nextDate: string | null
  /** 规则是否启用 */
  status: boolean
  remark: string | null
  createTime: string
  updateTime: string
  categoryName?: string | null
  accountName?: string | null
}

/** 账户转账 transfer */
export interface Transfer {
  id: Id
  userId: Id
  fromAccountId: Id
  toAccountId: Id
  amount: number
  /** 转账日期 yyyy-MM-dd */
  transferDate: string
  remark: string | null
  createTime: string
  updateTime: string
  fromAccountName?: string | null
  toAccountName?: string | null
}

/** 系统配置 system_config */
export interface SystemConfig {
  id: Id
  userId: Id
  /** 配置项键名 */
  configKey: string
  /** 配置项值 */
  configValue: string | null
  createTime: string
  updateTime: string
}

/* ------------------------- 表单与请求结构 ------------------------- */

/** 账户新增 / 编辑表单（携带 id 时为编辑） */
export type AccountForm = Omit<
  Account,
  'id' | 'userId' | 'initialBalance' | 'currentBalance' | 'createTime' | 'updateTime'
> & {
  id?: Id
  /** 初始余额（仅新增时可选，编辑时一般不带） */
  initialBalance?: number
  /** 当前余额（手动维护，记账不会自动改动） */
  currentBalance?: number
}

/** 分类新增 / 编辑表单（携带 id 时为编辑） */
export type CategoryForm = Omit<Category, 'id' | 'userId' | 'createTime' | 'updateTime' | 'children'> & {
  id?: Id
}

/** 预算新增 / 编辑表单（携带 id 时为编辑） */
export type BudgetForm = Omit<Budget, 'id' | 'userId' | 'createTime' | 'updateTime'> & { id?: Id }

/** 账单新增 / 编辑表单（携带 id 时为编辑） */
export type BillForm = Omit<
  Bill,
  | 'id'
  | 'userId'
  | 'createTime'
  | 'updateTime'
  | 'categoryName'
  | 'categoryIcon'
  | 'categoryColor'
  | 'accountName'
> & { id?: Id }

/** 定期账单规则新增 / 编辑表单（携带 id 时为编辑） */
export type RecurringBillForm = Omit<
  RecurringBill,
  | 'id'
  | 'userId'
  | 'createTime'
  | 'updateTime'
  | 'categoryName'
  | 'accountName'
  | 'nextDate'
> & { id?: Id }

/** 转账新增 / 编辑表单（携带 id 时为编辑） */
export type TransferForm = Omit<
  Transfer,
  'id' | 'userId' | 'createTime' | 'updateTime' | 'fromAccountName' | 'toAccountName'
> & { id?: Id }

/** 账单查询条件 */
export interface BillQuery {
  page?: number
  size?: number
  startDate?: string
  endDate?: string
  type?: BillType
  categoryId?: Id
  accountId?: Id
  minAmount?: number
  maxAmount?: number
  keyword?: string
  sortBy?: 'billDate' | 'amount' | 'createTime'
  sortOrder?: 'asc' | 'desc'
}

/** 登录参数 */
export interface LoginParams {
  username: string
  password: string
}

/** 登录结果 */
export interface LoginResult {
  token: string
  user: User
}

/** 注册参数 */
export interface RegisterParams extends LoginParams {
  nickname?: string
}

/** 个人资料表单 */
export interface ProfileForm {
  nickname: string | null
  avatar: string | null
}

/** 修改密码表单 */
export interface PasswordForm {
  oldPassword: string
  newPassword: string
}

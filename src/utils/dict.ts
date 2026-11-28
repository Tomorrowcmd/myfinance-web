/**
 * 字典与枚举映射：后端数值枚举的常量、中文标签、下拉选项，
 * 以及分类 / 账户 / 图标 / 颜色等预设种子数据
 */
import type { AccountType, BillType, CategoryType, CycleType, OptionItem } from '@/types'

/** 账单类型枚举值：1 收入，2 支出 */
export const BILL_TYPE = { INCOME: 1, EXPENSE: 2 } as const
/** 账户类型枚举值：1 现金，2 银行卡，3 第三方支付，4 其他 */
export const ACCOUNT_TYPE = { CASH: 1, BANK: 2, THIRD_PARTY: 3, OTHER: 4 } as const
/** 分类类型枚举值：1 收入，2 支出 */
export const CATEGORY_TYPE = { INCOME: 1, EXPENSE: 2 } as const
/** 定期账单周期枚举值：1 每天，2 每周，3 每月，4 每年 */
export const CYCLE_TYPE = { DAILY: 1, WEEKLY: 2, MONTHLY: 3, YEARLY: 4 } as const

/** 账单类型枚举值 -> 中文标签 */
export const BILL_TYPE_LABEL: Record<BillType, string> = {
  1: '收入',
  2: '支出',
}

/** 账户类型枚举值 -> 中文标签 */
export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  1: '现金',
  2: '银行卡',
  3: '第三方支付',
  4: '其他',
}

/** 分类类型枚举值 -> 中文标签 */
export const CATEGORY_TYPE_LABEL: Record<CategoryType, string> = {
  1: '收入',
  2: '支出',
}

/** 定期账单周期枚举值 -> 中文标签 */
export const CYCLE_TYPE_LABEL: Record<CycleType, string> = {
  1: '每天',
  2: '每周',
  3: '每月',
  4: '每年',
}

/** 账单类型下拉选项 */
export const billTypeOptions: OptionItem<BillType>[] = [
  { label: '收入', value: 1 },
  { label: '支出', value: 2 },
]

/** 账户类型下拉选项 */
export const accountTypeOptions: OptionItem<AccountType>[] = [
  { label: '现金', value: 1 },
  { label: '银行卡', value: 2 },
  { label: '第三方支付', value: 3 },
  { label: '其他', value: 4 },
]

/** 分类类型下拉选项 */
export const categoryTypeOptions: OptionItem<CategoryType>[] = [
  { label: '收入', value: 1 },
  { label: '支出', value: 2 },
]

/** 定期账单周期下拉选项 */
export const cycleTypeOptions: OptionItem<CycleType>[] = [
  { label: '每天', value: 1 },
  { label: '每周', value: 2 },
  { label: '每月', value: 3 },
  { label: '每年', value: 4 },
]

/** 周一至周日的中文标签（索引 0 为周一） */
export const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

/** 图表 / 分类取色板 */
export const CHART_COLORS = [
  '#5B8FF9',
  '#5AD8A6',
  '#F6BD16',
  '#E8684A',
  '#6DC8EC',
  '#9270CA',
  '#FF9D4D',
  '#269A99',
  '#FF99C3',
  '#5D7092',
]

/** 收入 / 支出语义色 */
export const MONEY_COLOR = {
  income: '#10B981',
  expense: '#EF4444',
  balance: '#3B82F6',
} as const

/** 预设分类图标（Element Plus 图标组件名，需确保图标库中存在） */
export const CATEGORY_ICON_OPTIONS = [
  'Dish',
  'Coffee',
  'Food',
  'IceCream',
  'Bowl',
  'KnifeFork',
  'Watermelon',
  'Apple',
  'ShoppingBag',
  'ShoppingCart',
  'ShoppingTrolley',
  'Handbag',
  'Present',
  'Ticket',
  'House',
  'OfficeBuilding',
  'Van',
  'Bicycle',
  'Ship',
  'Position',
  'MapLocation',
  'Wallet',
  'Money',
  'Coin',
  'CreditCard',
  'Phone',
  'Iphone',
  'Monitor',
  'Headset',
  'Document',
  'Notebook',
  'Reading',
  'School',
  'FirstAidKit',
  'Suitcase',
  'Trophy',
  'Star',
  'GoldMedal',
  'TrendCharts',
  'PieChart',
  'Film',
  'VideoCamera',
  'Camera',
  'Basketball',
  'Football',
  'Medal',
  'Flag',
  'Location',
  'Compass',
  'Briefcase',
  'Bell',
  'Sunny',
  'Moon',
  'Umbrella',
  'Lightning',
  'Promotion',
  'User',
  'Avatar',
  'Setting',
  'Tools',
] as const

/** 预设账户图标 */
export const ACCOUNT_ICON_OPTIONS = [
  'Wallet',
  'CreditCard',
  'Coin',
  'Money',
  'Postcard',
  'Phone',
  'Iphone',
  'ChatDotRound',
  'ChatRound',
  'OfficeBuilding',
  'House',
  'Suitcase',
  'Ticket',
  'Discount',
] as const

/** 预设颜色 */
export const COLOR_OPTIONS = [
  '#5B8FF9',
  '#10B981',
  '#F59E0B',
  '#EF4444',
  '#8B5CF6',
  '#EC4899',
  '#14B8A6',
  '#F97316',
  '#6366F1',
  '#64748B',
]

/** 默认分类种子（Mock 初始化 / 首次使用时参考） */
export interface CategorySeed {
  name: string
  type: CategoryType
  icon: string
  color: string
}

/** 预设支出分类种子（首次使用 / Mock 初始化用） */
export const DEFAULT_EXPENSE_CATEGORIES: CategorySeed[] = [
  { name: '餐饮', type: 2, icon: 'Dish', color: '#F59E0B' },
  { name: '交通', type: 2, icon: 'Van', color: '#3B82F6' },
  { name: '购物', type: 2, icon: 'ShoppingBag', color: '#EC4899' },
  { name: '住房', type: 2, icon: 'House', color: '#8B5CF6' },
  { name: '娱乐', type: 2, icon: 'Film', color: '#F97316' },
  { name: '医疗', type: 2, icon: 'FirstAidKit', color: '#EF4444' },
  { name: '教育', type: 2, icon: 'Reading', color: '#14B8A6' },
  { name: '通讯', type: 2, icon: 'Iphone', color: '#6366F1' },
  { name: '旅游', type: 2, icon: 'Position', color: '#0EA5E9' },
  { name: '人情往来', type: 2, icon: 'Present', color: '#D946EF' },
  { name: '其他', type: 2, icon: 'MoreFilled', color: '#64748B' },
]

/** 预设收入分类种子（首次使用 / Mock 初始化用） */
export const DEFAULT_INCOME_CATEGORIES: CategorySeed[] = [
  { name: '工资', type: 1, icon: 'Wallet', color: '#10B981' },
  { name: '奖金', type: 1, icon: 'Trophy', color: '#F59E0B' },
  { name: '兼职', type: 1, icon: 'Briefcase', color: '#3B82F6' },
  { name: '投资收益', type: 1, icon: 'TrendCharts', color: '#8B5CF6' },
  { name: '经营收入', type: 1, icon: 'OfficeBuilding', color: '#14B8A6' },
  { name: '其他', type: 1, icon: 'MoreFilled', color: '#64748B' },
]

/** 默认账户种子 */
export const DEFAULT_ACCOUNTS: {
  name: string
  type: AccountType
  initialBalance: number
  icon: string
  color: string
}[] = [
  { name: '现金', type: 1, initialBalance: 4000, icon: 'Wallet', color: '#10B981' },
  { name: '工商银行卡', type: 2, initialBalance: 26000, icon: 'CreditCard', color: '#3B82F6' },
  { name: '微信钱包', type: 3, initialBalance: 3000, icon: 'ChatDotRound', color: '#22C55E' },
  { name: '支付宝', type: 3, initialBalance: 5000, icon: 'Phone', color: '#0EA5E9' },
  { name: '招商信用卡', type: 2, initialBalance: 2000, icon: 'CreditCard', color: '#EF4444' },
]

/** 常见消费/收入备注模板，用于快捷记账 */
export const QUICK_REMARK_SUGGESTIONS = ['早餐', '午餐', '晚餐', '地铁', '打车', '咖啡', '房租', '工资']

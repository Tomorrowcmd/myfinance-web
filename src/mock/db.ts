/**
 * Mock 内存数据库。
 * 负责定义 MockDB 数据结构、生成各类演示种子数据（用户/账户/分类/账单/预算/定期账单/转账/系统设置），
 * 持久化到 localStorage（键：myfinance_mock_db_v1），
 * 并提供读写工具（loadDb/saveDb/resetDb/nextId）与账户余额计算。
 * mock 层的所有接口数据操作都基于本模块。
 */
import dayjs from 'dayjs'
import type {
  Account,
  BackupRecord,
  Bill,
  Budget,
  Category,
  RecurringBill,
  SystemConfig,
  Transfer,
  User,
} from '@/types'

// mock 数据在 localStorage 中的持久化键名
const DB_KEY = 'myfinance_mock_db_v1'

// mock 数据库结构：全部业务数据 + 登录 token + 各实体自增 id 计数器
export interface MockDB {
  version: number
  token: string
  user: User & { password: string }
  accounts: Account[]
  categories: Category[]
  bills: Bill[]
  budgets: Budget[]
  recurring: RecurringBill[]
  transfers: Transfer[]
  configs: SystemConfig[]
  backups: BackupRecord[]
  lastBackupTime: string | null
  nextId: {
    account: number
    category: number
    bill: number
    budget: number
    recurring: number
    transfer: number
    config: number
  }
}

/** 可复现的伪随机数，保证每次重置演示数据基本一致 */
function createRandom(seedValue: number) {
  let seed = seedValue
  return () => {
    seed = (seed * 9301 + 49297) % 233280
    return seed / 233280
  }
}

function pick<T>(list: readonly T[], random: () => number): T {
  return list[Math.floor(random() * list.length)] as T
}

function money(min: number, max: number, random: () => number): number {
  const value = min + random() * (max - min)
  return Math.round(value * 100) / 100
}

function timestamp(date: dayjs.ConfigType = undefined): string {
  return dayjs(date).format('YYYY-MM-DD HH:mm:ss')
}

// 支出分类种子数据（一级分类，部分附带二级子分类）
const EXPENSE_SEED: { name: string; icon: string; color: string; children?: string[] }[] = [
  { name: '餐饮', icon: 'Dish', color: '#F59E0B', children: ['早餐', '午餐', '晚餐'] },
  { name: '交通', icon: 'Van', color: '#3B82F6', children: ['公交地铁', '打车'] },
  { name: '购物', icon: 'ShoppingBag', color: '#EC4899', children: ['日用百货', '服饰鞋包'] },
  { name: '住房', icon: 'House', color: '#8B5CF6' },
  { name: '娱乐', icon: 'Film', color: '#F97316' },
  { name: '医疗', icon: 'FirstAidKit', color: '#EF4444' },
  { name: '教育', icon: 'Reading', color: '#14B8A6' },
  { name: '通讯', icon: 'Iphone', color: '#6366F1' },
  { name: '旅游', icon: 'Position', color: '#0EA5E9' },
  { name: '人情往来', icon: 'Present', color: '#D946EF' },
  { name: '其他', icon: 'MoreFilled', color: '#64748B' },
]

// 收入分类种子数据
const INCOME_SEED: { name: string; icon: string; color: string }[] = [
  { name: '工资', icon: 'Wallet', color: '#10B981' },
  { name: '奖金', icon: 'Trophy', color: '#F59E0B' },
  { name: '兼职', icon: 'Briefcase', color: '#3B82F6' },
  { name: '投资收益', icon: 'TrendCharts', color: '#8B5CF6' },
  { name: '经营收入', icon: 'OfficeBuilding', color: '#14B8A6' },
  { name: '其他', icon: 'MoreFilled', color: '#64748B' },
]

// 演示账户种子数据：覆盖现金、银行卡、电子钱包、信用卡等类型
const ACCOUNT_SEED: {
  name: string
  type: 1 | 2 | 3 | 4
  initialBalance: number
  icon: string
  color: string
  remark: string
}[] = [
  { name: '现金', type: 1, initialBalance: 4000, icon: 'Wallet', color: '#10B981', remark: '随身现金' },
  { name: '工商银行卡', type: 2, initialBalance: 26000, icon: 'CreditCard', color: '#3B82F6', remark: '工资卡' },
  { name: '微信钱包', type: 3, initialBalance: 3000, icon: 'ChatDotRound', color: '#22C55E', remark: '日常小额支付' },
  { name: '支付宝', type: 3, initialBalance: 5000, icon: 'Phone', color: '#0EA5E9', remark: '线上购物' },
  { name: '招商信用卡', type: 2, initialBalance: 2000, icon: 'CreditCard', color: '#EF4444', remark: '每月还款' },
]

// 按支出分类准备的账单备注词库，用于生成贴近真实的演示账单
const REMARK_SEED: Record<string, string[]> = {
  餐饮: ['公司楼下简餐', '和同事聚餐', '外卖', '早餐豆浆油条', '周末火锅'],
  交通: ['地铁通勤', '打车回家', '高铁票', '共享单车'],
  购物: ['超市采购', '换季衣服', '日用品补货', '耳机'],
  住房: ['房租', '物业费', '水电费'],
  娱乐: ['电影票', '视频会员', '周末桌游', '演出门票'],
  医疗: ['感冒药', '体检', '牙科复查'],
  教育: ['专业书籍', '线上课程', '考试报名费'],
  通讯: ['话费充值', '宽带续费'],
  旅游: ['民宿预订', '景区门票', '机票'],
  人情往来: ['朋友婚礼红包', '给爸妈买礼物', '同事生日礼物'],
  其他: ['临时支出', '忘记记的了'],
}

// 生成分类种子：一级支出/收入分类 + 二级支出子分类
function buildCategories(): Category[] {
  const categories: Category[] = []
  const now = timestamp()
  let id = 1
  EXPENSE_SEED.forEach((seed, index) => {
    categories.push({
      id,
      userId: 1,
      name: seed.name,
      type: 2,
      parentId: 0,
      icon: seed.icon,
      color: seed.color,
      sort: index + 1,
      status: true,
      createTime: now,
      updateTime: now,
    })
    id++
  })
  const expenseIdByName = new Map<string, number>()
  categories.forEach((item) => {
    if (item.type === 2) expenseIdByName.set(item.name, item.id)
  })

  INCOME_SEED.forEach((seed, index) => {
    categories.push({
      id,
      userId: 1,
      name: seed.name,
      type: 1,
      parentId: 0,
      icon: seed.icon,
      color: seed.color,
      sort: index + 1,
      status: true,
      createTime: now,
      updateTime: now,
    })
    id++
  })

  // 二级分类
  EXPENSE_SEED.forEach((seed) => {
    const parentId = expenseIdByName.get(seed.name)
    if (!parentId || !seed.children) return
    seed.children.forEach((childName, childIndex) => {
      categories.push({
        id,
        userId: 1,
        name: childName,
        type: 2,
        parentId,
        icon: seed.icon,
        color: seed.color,
        sort: childIndex + 1,
        status: true,
        createTime: now,
        updateTime: now,
      })
      id++
    })
  })

  return categories
}

// 根据 ACCOUNT_SEED 生成账户种子数据
function buildAccounts(): Account[] {
  const now = timestamp()
  return ACCOUNT_SEED.map((seed, index) => ({
    id: index + 1,
    userId: 1,
    name: seed.name,
    type: seed.type,
    initialBalance: seed.initialBalance,
    currentBalance: seed.initialBalance,
    currency: 'CNY',
    icon: seed.icon,
    color: seed.color,
    remark: seed.remark,
    status: true,
    createTime: now,
    updateTime: now,
  }))
}

// 生成近 8 个月的演示账单：每月固定收支（工资、房租、会员费等）+ 随机日常消费
function buildBills(categories: Category[]): Bill[] {
  const random = createRandom(20261122)
  const bills: Bill[] = []
  const now = dayjs()
  const startMonth = now.subtract(7, 'month').startOf('month')

  const idOf = (name: string, type: 1 | 2): number => {
    const found = categories.find((c) => c.name === name && c.type === type && c.parentId === 0)
    return found?.id ?? 1
  }
  const childOf = (parentName: string): number | null => {
    const parent = categories.find((c) => c.name === parentName && c.parentId === 0)
    if (!parent) return null
    const children = categories.filter((c) => c.parentId === parent.id)
    if (children.length === 0) return null
    return pick(children, random).id
  }

  let id = 1
  for (let offset = 0; offset < 8; offset++) {
    const monthStart = startMonth.add(offset, 'month')
    const isCurrentMonth = monthStart.isSame(now, 'month')
    const lastDay = isCurrentMonth ? now.date() : monthStart.daysInMonth()
    const monthTag = monthStart.format('YYYY-MM')

    const push = (
      day: number,
      bill: Omit<
        Bill,
        | 'id'
        | 'userId'
        | 'billDate'
        | 'createTime'
        | 'updateTime'
        | 'recurringBillId'
        | 'recurringDate'
      >,
    ) => {
      if (day > lastDay) return
      const date = `${monthTag}-${String(day).padStart(2, '0')}`
      bills.push({
        id,
        userId: 1,
        ...bill,
        billDate: date,
        recurringBillId: null,
        recurringDate: null,
        createTime: `${date} 21:00:00`,
        updateTime: `${date} 21:00:00`,
      })
      id++
    }

    // 固定收入与支出
    push(10, {
      type: 1,
      amount: 12800,
      categoryId: idOf('工资', 1),
      accountId: 2,
      remark: `${monthStart.format('M')}月工资`,
    })
    push(5, {
      type: 2,
      amount: 2600,
      categoryId: idOf('住房', 2),
      accountId: 2,
      remark: '房租',
    })
    push(12, {
      type: 2,
      amount: money(150, 260, random),
      categoryId: idOf('住房', 2),
      accountId: 2,
      remark: '水电燃气费',
    })
    push(18, {
      type: 2,
      amount: 25,
      categoryId: idOf('娱乐', 2),
      accountId: 4,
      remark: '视频会员',
    })
    push(20, {
      type: 2,
      amount: 59,
      categoryId: idOf('通讯', 2),
      accountId: 4,
      remark: '话费充值',
    })

    if (offset % 3 === 1) {
      push(15, {
        type: 1,
        amount: money(800, 2200, random),
        categoryId: idOf('兼职', 1),
        accountId: 4,
        remark: '周末兼职',
      })
    }
    if (offset === 5) {
      push(8, {
        type: 1,
        amount: 3000,
        categoryId: idOf('奖金', 1),
        accountId: 2,
        remark: '季度奖金',
      })
    }
    if (offset === 6) {
      push(16, {
        type: 1,
        amount: money(120, 480, random),
        categoryId: idOf('投资收益', 1),
        accountId: 4,
        remark: '基金分红',
      })
    }

    // 日常消费
    const dailyCount = 18 + Math.floor(random() * 8)
    for (let i = 0; i < dailyCount; i++) {
      const day = 1 + Math.floor(random() * lastDay)
      const expenseName = pick(
        ['餐饮', '交通', '购物', '娱乐', '医疗', '教育', '通讯', '旅游', '人情往来', '其他'],
        random,
      )
      let amount = 0
      if (expenseName === '餐饮') amount = money(12, 120, random)
      else if (expenseName === '交通') amount = money(3, 60, random)
      else if (expenseName === '购物') amount = money(30, 600, random)
      else if (expenseName === '娱乐') amount = money(30, 300, random)
      else if (expenseName === '医疗') amount = money(20, 500, random)
      else if (expenseName === '教育') amount = money(50, 800, random)
      else if (expenseName === '通讯') amount = money(30, 100, random)
      else if (expenseName === '旅游') amount = money(200, 1500, random)
      else if (expenseName === '人情往来') amount = money(100, 800, random)
      else amount = money(10, 200, random)

      const categoryId = childOf(expenseName) ?? idOf(expenseName, 2)
      const accountId = pick([1, 3, 4, 4, 5], random)
      const remarks = REMARK_SEED[expenseName] ?? ['日常支出']
      push(day, {
        type: 2,
        amount,
        categoryId,
        accountId,
        remark: pick(remarks, random),
      })
    }
  }

  return bills.sort((a, b) => (a.billDate < b.billDate ? 1 : a.billDate > b.billDate ? -1 : b.id - a.id))
}

// 生成近 8 个月的预算种子：总预算 + 餐饮/购物/交通/住房/娱乐分类预算
function buildBudgets(categories: Category[]): Budget[] {
  const now = dayjs()
  const budgets: Budget[] = []
  let id = 1
  const add = (year: number, month: number, categoryName: string, amount: number) => {
    const categoryId =
      categoryName === '总预算'
        ? 0
        : (categories.find((c) => c.name === categoryName && c.parentId === 0)?.id ?? 0)
    budgets.push({
      id,
      userId: 1,
      categoryId,
      year,
      month,
      amount,
      createTime: timestamp(),
      updateTime: timestamp(),
    })
    id++
  }

  for (let offset = 0; offset > -8; offset--) {
    const month = now.add(offset, 'month')
    add(month.year(), month.month() + 1, '总预算', 8000)
    add(month.year(), month.month() + 1, '餐饮', 2000)
    add(month.year(), month.month() + 1, '购物', 1500)
    add(month.year(), month.month() + 1, '交通', 800)
    add(month.year(), month.month() + 1, '住房', 3000)
    add(month.year(), month.month() + 1, '娱乐', 600)
  }
  return budgets
}

// 生成定期账单规则种子：月工资、房租、视频会员、年缴宽带等
function buildRecurring(categories: Category[], accounts: Account[]): RecurringBill[] {
  const now = dayjs()
  const categoryId = (name: string, type: 1 | 2) =>
    categories.find((c) => c.name === name && c.type === type && c.parentId === 0)?.id ?? 1
  const accountId = (name: string) => accounts.find((a) => a.name === name)?.id ?? 1

  return [
    {
      id: 1,
      userId: 1,
      name: '每月工资',
      type: 1,
      amount: 12800,
      categoryId: categoryId('工资', 1),
      accountId: accountId('工商银行卡'),
      cycleType: 3,
      startDate: now.subtract(1, 'year').startOf('month').format('YYYY-MM-DD'),
      endDate: null,
      nextDate: now.add(1, 'month').date(10).format('YYYY-MM-DD'),
      status: true,
      remark: '固定工资，每月 10 号到账',
      createTime: timestamp(),
      updateTime: timestamp(),
    },
    {
      id: 2,
      userId: 1,
      name: '房租',
      type: 2,
      amount: 2600,
      categoryId: categoryId('住房', 2),
      accountId: accountId('工商银行卡'),
      cycleType: 3,
      startDate: now.subtract(1, 'year').startOf('month').format('YYYY-MM-DD'),
      endDate: null,
      nextDate: now.add(1, 'month').date(5).format('YYYY-MM-DD'),
      status: true,
      remark: '每月 5 号交房租',
      createTime: timestamp(),
      updateTime: timestamp(),
    },
    {
      id: 3,
      userId: 1,
      name: '视频会员',
      type: 2,
      amount: 25,
      categoryId: categoryId('娱乐', 2),
      accountId: accountId('支付宝'),
      cycleType: 3,
      startDate: now.subtract(6, 'month').format('YYYY-MM-DD'),
      endDate: null,
      nextDate: now.add(1, 'month').date(18).format('YYYY-MM-DD'),
      status: true,
      remark: '视频网站连续包月',
      createTime: timestamp(),
      updateTime: timestamp(),
    },
    {
      id: 4,
      userId: 1,
      name: '宽带续费',
      type: 2,
      amount: 780,
      categoryId: categoryId('通讯', 2),
      accountId: accountId('支付宝'),
      cycleType: 4,
      startDate: now.subtract(2, 'year').format('YYYY-MM-DD'),
      endDate: null,
      nextDate: now.add(8, 'month').format('YYYY-MM-DD'),
      status: false,
      remark: '按年续费，暂停中',
      createTime: timestamp(),
      updateTime: timestamp(),
    },
  ]
}

// 生成转账记录种子：每月工资卡资金分配（转入支付宝/微信/取现）与信用卡还款
function buildTransfers(accounts: Account[]): Transfer[] {
  const now = dayjs()
  const today = now.format('YYYY-MM-DD')
  const idOf = (name: string) => accounts.find((a) => a.name === name)?.id ?? 1
  const bank = idOf('工商银行卡')
  const alipay = idOf('支付宝')
  const wechat = idOf('微信钱包')
  const cash = idOf('现金')
  const credit = idOf('招商信用卡')

  const transfers: Transfer[] = []
  let id = 1
  const push = (
    fromAccountId: number,
    toAccountId: number,
    amount: number,
    transferDate: string,
    remark: string,
  ) => {
    if (transferDate > today) return
    transfers.push({
      id,
      userId: 1,
      fromAccountId,
      toAccountId,
      amount,
      transferDate,
      remark,
      createTime: `${transferDate} 09:00:00`,
      updateTime: `${transferDate} 09:00:00`,
    })
    id++
  }

  // 每月固定资金分配：工资卡 → 支付宝 / 微信 / 现金，以及信用卡还款
  for (let offset = 7; offset >= 0; offset--) {
    const month = now.subtract(offset, 'month')
    const dateOf = (day: number) =>
      month.date(Math.min(day, month.daysInMonth())).format('YYYY-MM-DD')
    push(bank, alipay, 3500, dateOf(2), '每月转入支付宝日常开销')
    push(bank, wechat, 1500, dateOf(2), '每月转入微信零钱')
    push(bank, cash, 1500, dateOf(3), '每月取现')
    push(bank, credit, 1800, dateOf(20), '信用卡还款')
  }

  return transfers
}

// 生成默认系统设置（主题/币种/日期格式/默认账户分类/预算提醒）
function buildConfigs(): SystemConfig[] {
  const now = timestamp()
  const items: { configKey: string; configValue: string }[] = [
    { configKey: 'theme', configValue: 'light' },
    { configKey: 'currency', configValue: 'CNY' },
    { configKey: 'dateFormat', configValue: 'YYYY-MM-DD' },
    { configKey: 'defaultAccountId', configValue: '2' },
    { configKey: 'defaultCategoryId', configValue: '1' },
    { configKey: 'budgetAlert', configValue: 'true' },
  ]
  return items.map((item, index) => ({
    id: index + 1,
    userId: 1,
    configKey: item.configKey,
    configValue: item.configValue,
    createTime: now,
    updateTime: now,
  }))
}

/**
 * 组装完整的 mock 数据库。
 * 基于以上种子数据生成，包含演示账号（admin/admin123）与各实体的自增 id 计数器。
 */
export function buildSeed(): MockDB {
  const categories = buildCategories()
  const accounts = buildAccounts()
  const bills = buildBills(categories)
  const transfers = buildTransfers(accounts)
  return {
    version: 1,
    token: 'mock-token-myfinance',
    user: {
      id: 1,
      username: 'admin',
      password: 'admin123',
      nickname: '小明',
      avatar: null,
      status: true,
      createTime: timestamp(dayjs().subtract(1, 'year')),
      updateTime: timestamp(),
    },
    accounts,
    categories,
    bills,
    budgets: buildBudgets(categories),
    recurring: buildRecurring(categories, accounts),
    transfers,
    configs: buildConfigs(),
    backups: [],
    lastBackupTime: null,
    nextId: {
      account: accounts.length + 1,
      category: Math.max(...categories.map((c) => c.id)) + 1,
      bill: Math.max(...bills.map((b) => b.id)) + 1,
      budget: 100,
      recurring: 5,
      transfer: transfers.length + 1,
      config: 7,
    },
  }
}

// 数据库内存缓存，避免重复解析 localStorage
let cache: MockDB | null = null

// 加载数据库：优先内存缓存，其次 localStorage，均不可用时重新生成种子数据
export function loadDb(): MockDB {
  if (cache) return cache
  try {
    const raw = localStorage.getItem(DB_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as MockDB
      if (parsed?.version === 1) {
        cache = parsed
        return parsed
      }
    }
  } catch {
    // 忽略损坏的本地数据，重新生成
  }
  cache = buildSeed()
  saveDb()
  return cache
}

// 把当前内存数据持久化到 localStorage
export function saveDb(): void {
  if (!cache) return
  localStorage.setItem(DB_KEY, JSON.stringify(cache))
}

// 重置演示数据：重新生成种子数据并持久化
export function resetDb(): MockDB {
  cache = buildSeed()
  saveDb()
  return cache
}

// 获取指定实体的自增主键
export function nextId(key: keyof MockDB['nextId']): number {
  const db = loadDb()
  const id = db.nextId[key]
  db.nextId[key] = id + 1
  return id
}

/** 账户实时余额：初始余额 + 收入 - 支出 + 转入 - 转出 */
export function computeBalances(db: MockDB): Map<number, number> {
  const balances = new Map<number, number>()
  db.accounts.forEach((account) => balances.set(account.id, account.initialBalance))
  db.bills.forEach((bill) => {
    const current = balances.get(bill.accountId)
    if (current === undefined) return
    balances.set(bill.accountId, current + (bill.type === 1 ? bill.amount : -bill.amount))
  })
  db.transfers.forEach((transfer) => {
    const from = balances.get(transfer.fromAccountId)
    const to = balances.get(transfer.toAccountId)
    if (from !== undefined) balances.set(transfer.fromAccountId, from - transfer.amount)
    if (to !== undefined) balances.set(transfer.toAccountId, to + transfer.amount)
  })
  return balances
}

// 为账户填充实时计算的余额
export function withBalance(account: Account, db: MockDB): Account {
  const balances = computeBalances(db)
  return { ...account, currentBalance: round2(balances.get(account.id) ?? account.initialBalance) }
}

// 金额保留两位小数，避免浮点误差
export function round2(value: number): number {
  return Math.round(value * 100) / 100
}

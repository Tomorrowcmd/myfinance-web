<script setup lang="ts">
/**
 * 账户管理页
 *
 * 页面职责：
 * - 账户卡片列表：展示手动维护的当前余额/类型/状态，支持启用与停用切换
 * - 资产概览：资产总额、账户数量、本月收入/支出统计卡片
 * - 资金分布：按当前余额统计的环形图与余额排行（仅启用账户，负余额按 0 计入）
 * - 账户维护：新增 / 编辑 / 删除账户（已产生账单或转账的账户不可删除，可停用）
 * - 账户转账：账户间资金转移，转账不计入收入或支出
 * - 收支明细：按日期区间查看单个账户的收支汇总与账单列表
 *
 * 余额口径：手动维护。记账（收入/支出）不改余额，只有账户转账会调整转出、转入账户的余额。
 */
import { computed, onMounted, reactive, ref, watch } from 'vue'
import dayjs from 'dayjs'
import type { EChartsOption } from 'echarts'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import {
  createAccount,
  createTransfer,
  deleteAccount,
  deleteTransfer,
  getAccountDistribution,
  getAccountSummary,
  listAccounts,
  listTransfers,
  updateAccount,
} from '@/api/account'
import { getCustomReport } from '@/api/statistics'
import type {
  Account,
  AccountForm,
  AccountStatItem,
  AccountType,
  Bill,
  CustomReport,
  Id,
  Transfer,
  TransferForm,
} from '@/types'
import { useDictStore } from '@/stores/dict'
import {
  formatMoney,
  today,
} from '@/utils/format'
import { donutSeries, pieTooltip } from '@/utils/chart'
import {
  ACCOUNT_ICON_OPTIONS,
  ACCOUNT_TYPE_LABEL,
  COLOR_OPTIONS,
  accountTypeOptions,
} from '@/utils/dict'
import PageHeader from '@/components/PageHeader.vue'
import StatCard from '@/components/StatCard.vue'
import ChartPanel from '@/components/ChartPanel.vue'
import CategoryIcon from '@/components/CategoryIcon.vue'

const dict = useDictStore()

/** 账户图标兜底映射：兼容历史数据里项目图标库不存在的图标名 */
const ICON_ALIASES: Record<string, string> = { BankCard: 'CreditCard' }

/** 解析账户图标名：空值回退为 Wallet，历史图标名通过别名映射兜底 */
function resolveIcon(icon: string | null | undefined): string {
  if (!icon) return 'Wallet'
  return ICON_ALIASES[icon] ?? icon
}

const currencyOptions = [
  { label: '人民币 CNY', value: 'CNY' },
  { label: '美元 USD', value: 'USD' },
  { label: '欧元 EUR', value: 'EUR' },
  { label: '港币 HKD', value: 'HKD' },
  { label: '日元 JPY', value: 'JPY' },
]

/** 全部账户（启用在前、停用在后，见 loadAccounts） */
const accounts = ref<Account[]>([])
/** 账户资金分布：后端按账户聚合的余额占比数据，用于环形图与排行 */
const distribution = ref<AccountStatItem[]>([])
/** 本月收支报表（月初至今），用于统计卡片 */
const monthReport = ref<CustomReport | null>(null)
/** 页面整体加载状态 */
const loading = ref(true)

/** 转账记录列表及分页状态（默认每页 8 条） */
const transfers = ref<Transfer[]>([])
const transferTotal = ref(0)
const transferPage = ref(1)
const transferSize = ref(8)
const transferLoading = ref(false)

/** 启用中的账户（停用账户不计入资产，也不能用于记账和转账） */
const activeAccounts = computed(() => accounts.value.filter((item) => item.status))
/** 资产总额：所有启用账户当前余额之和 */
const totalAssets = computed(() =>
  activeAccounts.value.reduce((sum, item) => sum + Number(item.currentBalance || 0), 0),
)
/** 本月支出（月初至今） */
const monthExpense = computed(() => monthReport.value?.expense ?? 0)
/** 本月账单笔数（月初至今） */
const monthBillCount = computed(() => monthReport.value?.billCount ?? 0)
const monthStartLabel = dayjs().startOf('month').format('M月D日')
const todayLabel = dayjs().format('M月D日')

/** 余额为正的账户分布（环形图与排行只统计正余额账户） */
const positiveDistribution = computed(() => distribution.value.filter((item) => item.amount > 0))
/** 负余额账户数量，用于图表下方提示文案 */
const negativeCount = computed(() => distribution.value.filter((item) => item.amount < 0).length)
/** 余额排行：按金额降序取前 6 名 */
const assetRanking = computed(() =>
  positiveDistribution.value.slice().sort((a, b) => b.amount - a.amount).slice(0, 6),
)

/** 资金分布环形图配置：扇区颜色优先取账户主题色，缺省按调色板顺序取色 */
const pieOption = computed<EChartsOption>(() => ({
  tooltip: { trigger: 'item', formatter: (params: unknown) => pieTooltip(params as never) },
  legend: {
    type: 'scroll',
    bottom: 0,
    left: 'center',
    icon: 'circle',
    itemWidth: 8,
    itemHeight: 8,
    textStyle: { fontSize: 11 },
  },
  series: [
    donutSeries(
      '账户资金',
      positiveDistribution.value.map((item, index) => ({
        name: item.accountName,
        value: Math.max(item.amount, 0),
        itemStyle: {
          color: item.color ?? COLOR_OPTIONS[index % COLOR_OPTIONS.length] ?? '#5B8FF9',
        },
      })),
    ),
  ],
}))

/** 加载全部账户：启用与停用分开请求，拼接后启用账户排在前面 */
async function loadAccounts(): Promise<void> {
  const [enabled, disabled] = await Promise.all([
    listAccounts({ status: true }),
    listAccounts({ status: false }),
  ])
  accounts.value = [...enabled, ...disabled]
}

/** 加载账户资金分布 */
async function loadDistribution(): Promise<void> {
  distribution.value = await getAccountDistribution()
}

/** 加载本月收支报表（本月 1 日至今天） */
async function loadMonthReport(): Promise<void> {
  monthReport.value = await getCustomReport({
    startDate: dayjs().startOf('month').format('YYYY-MM-DD'),
    endDate: today(),
  })
}

/** 加载转账记录（分页） */
async function loadTransfers(): Promise<void> {
  transferLoading.value = true
  try {
    let result = await listTransfers({ page: transferPage.value, size: transferSize.value })
    const lastPage = Math.max(Math.ceil(result.total / transferSize.value), 1)
    // 删除记录后当前页可能超出最后一页：回退到最后一页重新请求
    if (result.records.length === 0 && transferPage.value > lastPage) {
      transferPage.value = lastPage
      result = await listTransfers({ page: transferPage.value, size: transferSize.value })
    }
    transfers.value = result.records
    transferTotal.value = result.total
  } finally {
    transferLoading.value = false
  }
}

/** 首次进入 / 手动刷新：并行加载页面全部数据 */
async function refreshAll(): Promise<void> {
  loading.value = true
  try {
    await Promise.all([loadAccounts(), loadDistribution(), loadMonthReport(), loadTransfers()])
  } catch {
    // 错误提示由请求层统一处理
  } finally {
    loading.value = false
  }
}

/** 账户增删改后的局部刷新：账户列表、资金分布，以及全局字典中的账户缓存 */
async function refreshAfterChange(): Promise<void> {
  try {
    await Promise.all([loadAccounts(), loadDistribution(), dict.loadAccounts(true)])
  } catch {
    // 忽略刷新异常，数据会在下次刷新时恢复
  }
}

/** 切换转账列表每页条数：回到第一页重新加载 */
function onTransferSizeChange(): void {
  transferPage.value = 1
  void loadTransfers()
}

/* ------------------------------ 账户表单 ------------------------------ */

/** 账户表单本地状态：id 为 null 表示新增，否则为编辑 */
interface AccountFormState {
  id: Id | null
  name: string
  type: AccountType
  /** 手动维护的当前余额 */
  currentBalance: number
  currency: string
  icon: string
  color: string
  remark: string
  status: boolean
}

/** 账户表单初始值（类型默认现金、币种默认 CNY） */
function emptyAccountForm(): AccountFormState {
  return {
    id: null,
    name: '',
    type: 1,
    currentBalance: 0,
    currency: 'CNY',
    icon: 'Wallet',
    color: COLOR_OPTIONS[0] ?? '#5B8FF9',
    remark: '',
    status: true,
  }
}

/** 账户弹窗显隐与保存状态 */
const accountDialog = ref(false)
const accountSaving = ref(false)
const accountFormRef = ref<FormInstance>()
/** 账户表单响应式状态（弹窗打开期间直接双向绑定） */
const form = reactive<AccountFormState>(emptyAccountForm())

/** 账户表单校验规则 */
const accountRules: FormRules = {
  name: [
    { required: true, message: '请输入账户名称', trigger: 'blur' },
    { max: 20, message: '账户名称不能超过 20 个字符', trigger: 'blur' },
  ],
  type: [{ required: true, message: '请选择账户类型', trigger: 'change' }],
  currency: [{ required: true, message: '请选择币种', trigger: 'change' }],
  currentBalance: [{ required: true, message: '请输入当前余额', trigger: 'blur' }],
}

/** 打开新增账户弹窗 */
function openCreate(): void {
  Object.assign(form, emptyAccountForm())
  accountDialog.value = true
}

/** 打开编辑账户弹窗：用账户现有数据回填表单 */
function openEdit(account: Account): void {
  Object.assign(form, {
    id: account.id,
    name: account.name,
    type: account.type,
    currentBalance: account.currentBalance,
    currency: account.currency || 'CNY',
    icon: account.icon ?? 'Wallet',
    color: account.color ?? COLOR_OPTIONS[0] ?? '#5B8FF9',
    remark: account.remark ?? '',
    status: account.status,
  })
  accountDialog.value = true
}

/** 弹窗关闭回调：重置表单并清除校验提示 */
function resetAccountForm(): void {
  Object.assign(form, emptyAccountForm())
  accountFormRef.value?.clearValidate()
}

/** 组装提交后端的账户数据：空字符串统一转为 null，status 可被显式覆盖 */
function buildAccountPayload(status?: boolean, withInitialBalance = false): AccountForm {
  const payload: AccountForm = {
    name: form.name.trim(),
    type: form.type,
    currentBalance: form.currentBalance,
    currency: form.currency,
    icon: form.icon || null,
    color: form.color || null,
    remark: form.remark.trim() || null,
    status: status ?? form.status,
  }
  // 新增账户时把当前余额同时记为初始余额，方便以后回看建账金额
  if (withInitialBalance) {
    payload.initialBalance = form.currentBalance
  }
  return payload
}

/** 提交账户表单：校验通过后按 id 区分新增 / 编辑，成功后刷新页面数据 */
async function submitAccount(): Promise<void> {
  const instance = accountFormRef.value
  if (!instance) return
  try {
    await instance.validate()
  } catch {
    return
  }
  accountSaving.value = true
  try {
    if (form.id) {
      await updateAccount(form.id, buildAccountPayload())
      ElMessage.success('账户信息已更新')
    } else {
      await createAccount(buildAccountPayload(undefined, true))
      ElMessage.success('账户创建成功')
    }
    accountDialog.value = false
    await refreshAfterChange()
  } catch {
    // 错误提示由请求层统一处理
  } finally {
    accountSaving.value = false
  }
}

/** 启用 / 停用账户：后端接口为全量更新，因此需携带完整账户字段 */
async function toggleStatus(account: Account, value: boolean): Promise<void> {
  const payload: AccountForm = {
    name: account.name,
    type: account.type,
    currentBalance: account.currentBalance,
    currency: account.currency,
    icon: account.icon,
    color: account.color,
    remark: account.remark,
    status: value,
  }
  try {
    const updated = await updateAccount(account.id, payload)
    accounts.value = accounts.value.map((item) => (item.id === account.id ? updated : item))
    ElMessage.success(value ? `已启用账户「${account.name}」` : `已停用账户「${account.name}」`)
    await Promise.all([loadDistribution(), dict.loadAccounts(true)])
  } catch {
    // 失败时保持原状态
  }
}

/** 卡片上启用/停用开关的 change 入口（el-switch 的值可能是 boolean | string | number） */
function onStatusChange(account: Account, value: boolean | string | number): void {
  void toggleStatus(account, Boolean(value))
}

/** 删除账户：先二次确认；已产生账单或转账的账户会被后端拒绝删除 */
async function removeAccount(account: Account): Promise<void> {
  try {
    await ElMessageBox.confirm(
      `确定删除账户「${account.name}」吗？已产生账单或转账的账户无法删除，可改为「停用」。`,
      '删除账户',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await deleteAccount(account.id)
    ElMessage.success('账户已删除')
    await refreshAfterChange()
  } catch {
    // 业务错误（如账户已有账单）由请求层提示
  }
}

/* ------------------------------ 转账 ------------------------------ */

/** 转账表单本地状态 */
interface TransferFormState {
  fromAccountId: Id | null
  toAccountId: Id | null
  amount: number
  transferDate: string
  remark: string
}

/** 转账表单初始值：默认金额 100、日期今天 */
function emptyTransferForm(): TransferFormState {
  return {
    fromAccountId: null,
    toAccountId: null,
    amount: 100,
    transferDate: today(),
    remark: '',
  }
}

/** 转账弹窗显隐与保存状态 */
const transferDialog = ref(false)
const transferSaving = ref(false)
const transferFormRef = ref<FormInstance>()
const transferForm = reactive<TransferFormState>(emptyTransferForm())

/** 转出账户当前余额：用于金额上限校验与表单提示 */
const fromBalance = computed(
  () => activeAccounts.value.find((item) => item.id === transferForm.fromAccountId)?.currentBalance ?? 0,
)

/** 转账校验规则：转入账户不能等于转出账户；金额须大于 0 且不超过转出账户余额 */
const transferRules: FormRules = {
  fromAccountId: [{ required: true, message: '请选择转出账户', trigger: 'change' }],
  toAccountId: [
    { required: true, message: '请选择转入账户', trigger: 'change' },
    {
      validator: (_rule: unknown, value: unknown, callback: (error?: string | Error) => void) => {
        if (value && value === transferForm.fromAccountId) {
          callback(new Error('转入账户不能与转出账户相同'))
          return
        }
        callback()
      },
      trigger: 'change',
    },
  ],
  amount: [
    { required: true, message: '请输入转账金额', trigger: 'blur' },
    {
      validator: (_rule: unknown, value: unknown, callback: (error?: string | Error) => void) => {
        const amount = Number(value ?? 0)
        if (!(amount > 0)) {
          callback(new Error('转账金额必须大于 0'))
          return
        }
        if (amount > fromBalance.value) {
          callback(new Error(`不能超过转出账户余额 ¥${formatMoney(fromBalance.value)}`))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
  transferDate: [{ required: true, message: '请选择转账日期', trigger: 'change' }],
}

/** 打开转账弹窗 */
function openTransfer(): void {
  Object.assign(transferForm, emptyTransferForm())
  transferDialog.value = true
}

/** 弹窗关闭回调：重置转账表单并清除校验提示 */
function resetTransferForm(): void {
  Object.assign(transferForm, emptyTransferForm())
  transferFormRef.value?.clearValidate()
}

/** 提交转账：成功后账户余额由后端更新，前端同步刷新账户、分布与转账列表 */
async function submitTransfer(): Promise<void> {
  const instance = transferFormRef.value
  if (!instance) return
  try {
    await instance.validate()
  } catch {
    return
  }
  if (!transferForm.fromAccountId || !transferForm.toAccountId) return
  const payload: TransferForm = {
    fromAccountId: transferForm.fromAccountId,
    toAccountId: transferForm.toAccountId,
    amount: transferForm.amount,
    transferDate: transferForm.transferDate,
    remark: transferForm.remark.trim() || null,
  }
  transferSaving.value = true
  try {
    await createTransfer(payload)
    ElMessage.success('转账成功，账户余额已更新')
    transferDialog.value = false
    transferPage.value = 1
    await Promise.all([loadAccounts(), loadDistribution(), loadTransfers(), dict.loadAccounts(true)])
  } catch {
    // 错误提示由请求层统一处理
  } finally {
    transferSaving.value = false
  }
}

/** 删除转账记录：二次确认，删除后两个账户的余额同步还原 */
async function removeTransfer(item: Transfer): Promise<void> {
  const route = `${item.fromAccountName || dict.accountName(item.fromAccountId)} → ${
    item.toAccountName || dict.accountName(item.toAccountId)
  }`
  try {
    await ElMessageBox.confirm(
      `确定删除 ${item.transferDate} 的转账「${route} ¥${formatMoney(item.amount)}」吗？删除后两个账户的余额会同步还原。`,
      '删除转账',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await deleteTransfer(item.id)
    ElMessage.success('转账记录已删除')
    await Promise.all([loadAccounts(), loadDistribution(), loadTransfers()])
  } catch {
    // 错误提示由请求层统一处理
  }
}

/* ------------------------------ 账户明细 ------------------------------ */

/** 账户明细聚合数据：区间收支汇总 + 账单列表 + 账户最新信息 */
interface AccountSummary {
  account: Account
  income: number
  expense: number
  billCount: number
  bills: Bill[]
}

/** 明细抽屉显隐与加载状态 */
const detailVisible = ref(false)
const detailLoading = ref(false)
/** 当前查看明细的账户 */
const detailAccount = ref<Account | null>(null)
/** 明细查询结果 */
const summary = ref<AccountSummary | null>(null)
/** 明细查询日期区间，默认本月月初至今 */
const detailRange = ref<[string, string] | null>([
  dayjs().startOf('month').format('YYYY-MM-DD'),
  today(),
])

/** 按当前日期区间加载账户收支明细 */
async function loadDetail(): Promise<void> {
  const account = detailAccount.value
  if (!account) return
  detailLoading.value = true
  try {
    summary.value = await getAccountSummary(account.id, {
      startDate: detailRange.value?.[0],
      endDate: detailRange.value?.[1],
    })
  } catch {
    summary.value = null
  } finally {
    detailLoading.value = false
  }
}

/** 打开账户明细抽屉并加载默认区间数据 */
function openDetail(account: Account): void {
  detailAccount.value = account
  summary.value = null
  detailVisible.value = true
  void loadDetail()
}

// 抽屉打开期间切换日期区间时重新查询明细
watch(detailRange, () => {
  if (detailVisible.value) void loadDetail()
})

// 初始化：先加载全局字典（分类、账户等），再加载页面数据
onMounted(async () => {
  await dict.loadAll()
  await refreshAll()
})
</script>

<template>
  <div class="accounts">
    <!-- 区块：页面头部（标题 + 刷新/账户转账/新增账户按钮） -->
    <PageHeader title="账户管理" desc="管理现金、银行卡与第三方钱包，余额由你手动维护，记账只做记录">
      <template #actions>
        <el-button :loading="loading" @click="refreshAll">
          <el-icon><Refresh /></el-icon>
          <span>刷新</span>
        </el-button>
        <el-button @click="openTransfer">
          <el-icon><Switch /></el-icon>
          <span>账户转账</span>
        </el-button>
        <el-button type="primary" @click="openCreate">
          <el-icon><Plus /></el-icon>
          <span>新增账户</span>
        </el-button>
      </template>
    </PageHeader>

    <!-- 区块：统计卡片（资产总额 / 账户数量 / 本月收入 / 本月支出） -->
    <div class="stat-grid">
      <StatCard
        title="资产总额"
        :value="totalAssets"
        icon="Wallet"
        color="#5B8FF9"
        :hint="`启用账户 ${activeAccounts.length} 个`"
        :loading="loading"
      />
      <StatCard
        title="账户数量"
        :value="String(accounts.length)"
        prefix=""
        icon="CreditCard"
        color="#8B5CF6"
        :hint="`已停用 ${accounts.length - activeAccounts.length} 个`"
        :loading="loading"
      />
      <StatCard
        title="本月支出"
        :value="monthExpense"
        icon="ShoppingCart"
        color="#ef4444"
        :hint="`${monthStartLabel} - ${todayLabel}`"
        :loading="loading"
      />
      <StatCard
        title="本月笔数"
        :value="String(monthBillCount)"
        prefix=""
        icon="Document"
        color="#f59e0b"
        :hint="`${monthStartLabel} - ${todayLabel}`"
        :loading="loading"
      />
    </div>

    <!-- 区块：账户卡片列表（启用/停用开关、明细/编辑/删除操作） -->
    <section class="account-section">
      <div class="section-head">
        <div>
          <h2 class="section-head__title">我的账户</h2>
          <p class="section-head__desc">
            共 {{ accounts.length }} 个账户，启用 {{ activeAccounts.length }} 个 ·
            账户之间的转账只是资金转移，<b>不计入收入或支出</b>
          </p>
        </div>
        <el-button type="primary" plain size="small" @click="openCreate">
          <el-icon><Plus /></el-icon>
          <span>新增账户</span>
        </el-button>
      </div>

      <div v-loading="loading" class="account-grid">
        <article
          v-for="account in accounts"
          :key="account.id"
          class="account-card"
          :class="{ 'is-disabled': !account.status }"
        >
          <header class="account-card__head">
            <CategoryIcon :icon="resolveIcon(account.icon)" :color="account.color" size="large" />
            <div class="account-card__title">
              <div class="account-card__name">
                <span class="account-card__name-text">{{ account.name }}</span>
                <el-tag size="small" effect="plain" round>{{ ACCOUNT_TYPE_LABEL[account.type] }}</el-tag>
              </div>
              <div class="account-card__meta">
                {{ account.currency }} · {{ account.status ? '启用中' : '已停用' }}
              </div>
            </div>
            <el-switch
              :model-value="account.status"
              size="small"
              @change="(value: boolean | string | number) => onStatusChange(account, value)"
            />
          </header>

          <div class="account-card__balance">
            <span class="account-card__label">当前余额</span>
            <b class="account-card__value money" :class="account.currentBalance < 0 ? 'text-expense' : ''">
              ¥{{ formatMoney(account.currentBalance) }}
            </b>
          </div>

          <div class="account-card__info">
            <span>余额手动维护</span>
            <span>{{ ACCOUNT_TYPE_LABEL[account.type] }}</span>
          </div>

          <p class="account-card__remark">{{ account.remark || '暂无备注' }}</p>

          <footer class="account-card__actions">
            <el-button link type="primary" size="small" @click="openDetail(account)">
              <el-icon><Tickets /></el-icon>
              <span>明细</span>
            </el-button>
            <el-button link type="primary" size="small" @click="openEdit(account)">
              <el-icon><Edit /></el-icon>
              <span>编辑</span>
            </el-button>
            <el-button link type="danger" size="small" @click="removeAccount(account)">
              <el-icon><Delete /></el-icon>
              <span>删除</span>
            </el-button>
          </footer>
        </article>

        <el-empty
          v-if="!loading && accounts.length === 0"
          class="account-empty"
          description="还没有账户，先创建第一个账户吧"
          :image-size="90"
        >
          <el-button type="primary" @click="openCreate">新增账户</el-button>
        </el-empty>
      </div>
    </section>

    <!-- 区块：转账记录（左）+ 资金分布与余额排行（右） -->
    <div class="accounts__grid">
      <!-- 转账记录卡片：列表 + 分页 -->
      <el-card class="transfer-card" shadow="never">
        <template #header>
          <div class="card-head">
            <div>
              <div class="card-head__title">转账记录</div>
              <div class="card-head__sub">账户之间资金往来的完整记录</div>
            </div>
            <el-button type="primary" size="small" @click="openTransfer">
              <el-icon><Switch /></el-icon>
              <span>账户转账</span>
            </el-button>
          </div>
        </template>

        <el-alert
          class="transfer-tip"
          type="warning"
          :closable="false"
          show-icon
          title="转账不计入收入或支出"
          description="资金只是从一个账户转移到另一个账户，不会影响本月收支统计、预算与报表。"
        />

        <el-table
          v-loading="transferLoading"
          :data="transfers"
          size="default"
          class="transfer-table"
          empty-text="暂无转账记录"
        >
          <el-table-column prop="transferDate" label="日期" width="116" />
          <el-table-column label="转出 → 转入" min-width="190">
            <template #default="{ row }">
              <span class="transfer-route">
                <span>{{ row.fromAccountName || dict.accountName(row.fromAccountId) }}</span>
                <el-icon class="transfer-route__arrow"><Right /></el-icon>
                <span>{{ row.toAccountName || dict.accountName(row.toAccountId) }}</span>
              </span>
            </template>
          </el-table-column>
          <el-table-column label="金额" width="130" align="right">
            <template #default="{ row }">
              <span class="money transfer-amount">¥{{ formatMoney(row.amount) }}</span>
            </template>
          </el-table-column>
          <el-table-column label="备注" min-width="150" show-overflow-tooltip>
            <template #default="{ row }">{{ row.remark || '无备注' }}</template>
          </el-table-column>
          <el-table-column label="操作" width="80" align="center">
            <template #default="{ row }">
              <el-button link type="danger" size="small" @click="removeTransfer(row)">删除</el-button>
            </template>
          </el-table-column>
          <template #empty>
            <el-empty description="还没有转账记录" :image-size="76" />
          </template>
        </el-table>

        <div v-if="transferTotal > 0" class="transfer-pager">
          <el-pagination
            v-model:current-page="transferPage"
            v-model:page-size="transferSize"
            :total="transferTotal"
            :page-sizes="[8, 15, 30]"
            layout="total, sizes, prev, pager, next"
            size="small"
            background
            @current-change="loadTransfers"
            @size-change="onTransferSizeChange"
          />
        </div>
      </el-card>

      <!-- 右侧栏：资金分布环形图 + 账户余额排行 -->
      <div class="accounts__aside">
        <div class="pie-wrap">
          <ChartPanel
            title="账户资金分布"
            subtitle="按当前余额统计，仅含启用账户"
            :option="pieOption"
            :loading="loading"
            height="280px"
          >
            <template #extra>
              <span class="pie-hint">共 {{ positiveDistribution.length }} 个账户</span>
            </template>
            <el-empty
              v-if="!loading && positiveDistribution.length === 0"
              description="暂无资产数据，先为账户设置余额吧"
              :image-size="72"
              class="pie-empty"
            />
          </ChartPanel>
          <div v-if="positiveDistribution.length" class="pie-center">
            <span>总资产</span>
            <b class="money">¥{{ formatMoney(totalAssets) }}</b>
          </div>
        </div>
        <p class="pie-note">
          负余额账户按 0 计入占比
          <template v-if="negativeCount"> · 当前有 {{ negativeCount }} 个负余额账户</template>
        </p>

        <el-card class="ranking-card" shadow="never">
          <template #header>
            <div class="card-head">
              <div class="card-head__title">账户余额排行</div>
              <span class="card-head__sub">TOP {{ assetRanking.length }}</span>
            </div>
          </template>
          <div v-if="assetRanking.length" class="ranking">
            <div v-for="(item, index) in assetRanking" :key="item.accountId" class="ranking__item">
              <span class="ranking__index" :class="`is-${index + 1}`">{{ index + 1 }}</span>
              <span
                class="ranking__dot"
                :style="{ background: item.color ?? COLOR_OPTIONS[index % COLOR_OPTIONS.length] ?? '#5B8FF9' }"
              ></span>
              <div class="ranking__main">
                <div class="ranking__top">
                  <span class="ranking__name">{{ item.accountName }}</span>
                  <span class="ranking__amount money">¥{{ formatMoney(item.amount) }}</span>
                </div>
                <el-progress
                  :percentage="Math.min(Math.round(item.percent * 100), 100)"
                  :stroke-width="5"
                  :show-text="false"
                  :color="item.color ?? '#5B8FF9'"
                />
              </div>
            </div>
          </div>
          <el-empty v-else description="暂无资产数据" :image-size="64" />
        </el-card>
      </div>
    </div>

    <!-- 新增 / 编辑账户 -->
    <el-dialog
      v-model="accountDialog"
      :title="form.id ? '编辑账户' : '新增账户'"
      width="min(560px, 94vw)"
      destroy-on-close
      @closed="resetAccountForm"
    >
      <el-form
        ref="accountFormRef"
        :model="form"
        :rules="accountRules"
        label-width="88px"
        label-position="left"
      >
        <el-form-item label="账户名称" prop="name">
          <el-input v-model="form.name" maxlength="20" show-word-limit placeholder="如：招商银行卡" />
        </el-form-item>

        <div class="form-row">
          <el-form-item label="账户类型" prop="type">
            <el-select v-model="form.type" placeholder="请选择类型" style="width: 100%">
              <el-option
                v-for="item in accountTypeOptions"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="币种" prop="currency">
            <el-select v-model="form.currency" placeholder="请选择币种" style="width: 100%">
              <el-option
                v-for="item in currencyOptions"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </div>

        <el-form-item label="当前余额" prop="currentBalance">
          <el-input-number
            v-model="form.currentBalance"
            :step="100"
            :precision="2"
            controls-position="right"
            style="width: 100%"
          />
          <div class="form-hint">余额由你手动维护，记账不会自动扣减；账户转账会自动调整</div>
        </el-form-item>

        <el-form-item label="账户图标">
          <div class="icon-picker">
            <button
              v-for="icon in ACCOUNT_ICON_OPTIONS"
              :key="icon"
              type="button"
              class="icon-picker__item"
              :class="{ 'is-active': resolveIcon(form.icon) === resolveIcon(icon) }"
              :title="icon"
              @click="form.icon = resolveIcon(icon)"
            >
              <el-icon :size="18"><component :is="resolveIcon(icon)" /></el-icon>
            </button>
          </div>
        </el-form-item>

        <el-form-item label="主题颜色">
          <div class="color-picker">
            <button
              v-for="color in COLOR_OPTIONS"
              :key="color"
              type="button"
              class="color-picker__item"
              :class="{ 'is-active': form.color === color }"
              :style="{ background: color }"
              :title="color"
              @click="form.color = color"
            ></button>
          </div>
        </el-form-item>

        <el-form-item label="账户状态">
          <el-switch v-model="form.status" active-text="启用" inactive-text="停用" />
          <span class="form-hint">停用后账户不计入资产统计，也不能用于记账</span>
        </el-form-item>

        <el-form-item label="备注">
          <el-input
            v-model="form.remark"
            type="textarea"
            :rows="2"
            maxlength="100"
            show-word-limit
            placeholder="选填，说明账户用途"
          />
        </el-form-item>

        <el-alert
          v-if="form.id"
          type="info"
          :closable="false"
          show-icon
          title="这里修改的是账户当前余额，只影响资产统计；历史账单与统计不会因此变化"
        />
      </el-form>
      <template #footer>
        <el-button @click="accountDialog = false">取消</el-button>
        <el-button type="primary" :loading="accountSaving" @click="submitAccount">保存</el-button>
      </template>
    </el-dialog>

    <!-- 账户转账 -->
    <el-dialog
      v-model="transferDialog"
      title="账户转账"
      width="min(520px, 94vw)"
      destroy-on-close
      @closed="resetTransferForm"
    >
      <el-alert
        class="transfer-dialog-tip"
        type="info"
        :closable="false"
        show-icon
        title="转账不计入收入或支出"
        description="转账只会在账户之间转移资金，不会影响本月收支统计与预算，也不会生成账单。"
      />
      <el-form
        ref="transferFormRef"
        :model="transferForm"
        :rules="transferRules"
        label-width="88px"
        label-position="left"
      >
        <el-form-item label="转出账户" prop="fromAccountId">
          <el-select v-model="transferForm.fromAccountId" placeholder="请选择转出账户" style="width: 100%">
            <el-option
              v-for="item in activeAccounts"
              :key="item.id"
              :label="`${item.name}（余额 ¥${formatMoney(item.currentBalance)}）`"
              :value="item.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="转入账户" prop="toAccountId">
          <el-select v-model="transferForm.toAccountId" placeholder="请选择转入账户" style="width: 100%">
            <el-option
              v-for="item in activeAccounts"
              :key="item.id"
              :label="item.name"
              :value="item.id"
              :disabled="item.id === transferForm.fromAccountId"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="转账金额" prop="amount">
          <el-input-number
            v-model="transferForm.amount"
            :min="0.01"
            :step="100"
            :precision="2"
            controls-position="right"
            style="width: 100%"
          />
          <div v-if="transferForm.fromAccountId" class="form-hint form-hint--block">
            转出账户可用余额 ¥{{ formatMoney(fromBalance) }}
          </div>
        </el-form-item>
        <el-form-item label="转账日期" prop="transferDate">
          <el-date-picker
            v-model="transferForm.transferDate"
            type="date"
            value-format="YYYY-MM-DD"
            :clearable="false"
            :editable="false"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item label="备注">
          <el-input
            v-model="transferForm.remark"
            maxlength="100"
            show-word-limit
            placeholder="选填，如：还信用卡"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="transferDialog = false">取消</el-button>
        <el-button type="primary" :loading="transferSaving" @click="submitTransfer">确认转账</el-button>
      </template>
    </el-dialog>

    <!-- 账户收支明细 -->
    <el-drawer
      v-model="detailVisible"
      :title="`${detailAccount?.name ?? '账户'} · 收支明细`"
      size="min(640px, 100%)"
      destroy-on-close
      @closed="summary = null"
    >
      <div v-loading="detailLoading" class="detail">
        <el-date-picker
          v-model="detailRange"
          type="daterange"
          value-format="YYYY-MM-DD"
          range-separator="至"
          start-placeholder="开始日期"
          end-placeholder="结束日期"
          :clearable="false"
          :editable="false"
          style="width: 100%"
        />

        <div class="detail__stats">
          <div class="detail-stat">
            <span>区间收入</span>
            <b class="money text-income">+¥{{ formatMoney(summary?.income ?? 0) }}</b>
          </div>
          <div class="detail-stat">
            <span>区间支出</span>
            <b class="money text-expense">-¥{{ formatMoney(summary?.expense ?? 0) }}</b>
          </div>
          <div class="detail-stat">
            <span>账单笔数</span>
            <b>{{ summary?.billCount ?? 0 }}</b>
          </div>
          <div class="detail-stat">
            <span>当前余额</span>
            <b class="money">
              ¥{{ formatMoney(summary?.account.currentBalance ?? detailAccount?.currentBalance ?? 0) }}
            </b>
          </div>
        </div>

        <el-table :data="summary?.bills ?? []" size="small">
          <el-table-column prop="billDate" label="日期" width="112" />
          <el-table-column label="分类" min-width="150">
            <template #default="{ row }">
              <div class="bill-category">
                <CategoryIcon
                  size="small"
                  :icon="row.categoryIcon"
                  :color="row.categoryColor"
                />
                <span>{{ row.categoryName || dict.categoryName(row.categoryId) }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="备注" min-width="130" show-overflow-tooltip>
            <template #default="{ row }">{{ row.remark || '无备注' }}</template>
          </el-table-column>
          <el-table-column label="金额" width="122" align="right">
            <template #default="{ row }">
              <span class="money" :class="row.type === 1 ? 'text-income' : 'text-expense'">
                {{ row.type === 1 ? '+' : '-' }}¥{{ formatMoney(row.amount) }}
              </span>
            </template>
          </el-table-column>
          <template #empty>
            <el-empty description="所选区间内没有账单" :image-size="76" />
          </template>
        </el-table>
      </div>
    </el-drawer>
  </div>
</template>

<style scoped lang="scss">
.accounts {
  max-width: 1560px;
  margin: 0 auto;
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;

  @include tablet {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @include mobile {
    grid-template-columns: minmax(0, 1fr);
  }
}

.section-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 12px;

  &__title {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
  }

  &__desc {
    margin: 5px 0 0;
    font-size: 12px;
    color: var(--mf-text-muted);
    line-height: 1.6;

    b {
      color: var(--mf-brand);
      font-weight: 600;
    }
  }
}

.account-section {
  margin-top: 20px;
}

.account-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
  min-height: 150px;

  @include tablet {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @include mobile {
    grid-template-columns: minmax(0, 1fr);
  }
}

.account-empty {
  grid-column: 1 / -1;
}

.account-card {
  @include card;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px 18px;
  transition: transform 0.2s ease, box-shadow 0.2s ease;

  &:hover {
    transform: translateY(-2px);
    box-shadow: 0 14px 34px rgba(15, 23, 42, 0.1);
  }

  &.is-disabled {
    background: var(--mf-panel-soft);
    opacity: 0.66;
    filter: grayscale(0.32);
  }

  &__head {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  &__title {
    flex: 1;
    min-width: 0;
  }

  &__name {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  &__name-text {
    font-size: 14px;
    font-weight: 600;
    @include ellipsis;
  }

  &__name .el-tag {
    flex-shrink: 0;
  }

  &__meta {
    margin-top: 4px;
    font-size: 11px;
    color: var(--mf-text-muted);
  }

  &__balance {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px 12px;
    border-radius: 12px;
    background: var(--mf-panel-soft);
  }

  &__label {
    font-size: 11px;
    color: var(--mf-text-secondary);
  }

  &__value {
    font-size: 22px;
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: -0.3px;
    @include ellipsis;
  }

  &__info {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    color: var(--mf-text-secondary);
  }

  &__remark {
    margin: 0;
    min-height: 18px;
    font-size: 12px;
    color: var(--mf-text-muted);
    @include ellipsis;
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: 2px;
    margin-top: auto;
    padding-top: 10px;
    border-top: 1px dashed var(--mf-border);
  }
}

.accounts__grid {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(320px, 1fr);
  gap: 16px;
  margin-top: 16px;
  align-items: start;

  @include tablet {
    grid-template-columns: minmax(0, 1fr);
  }
}

.accounts__aside {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;

  &__title {
    font-size: 15px;
    font-weight: 600;
  }

  &__sub {
    margin-top: 2px;
    font-size: 12px;
    color: var(--mf-text-muted);
  }
}

.transfer-card {
  :deep(.el-card__header) {
    padding: 16px 20px;
  }

  :deep(.el-card__body) {
    padding: 16px 20px 18px;
  }
}

.transfer-tip {
  margin-bottom: 14px;
}

.transfer-table {
  width: 100%;
}

.transfer-route {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;

  &__arrow {
    color: var(--mf-text-muted);
    font-size: 12px;
  }
}

.transfer-amount {
  font-weight: 600;
  color: var(--mf-text);
}

.transfer-pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 14px;
}

.pie-wrap {
  position: relative;
}

.pie-hint {
  font-size: 12px;
  color: var(--mf-text-muted);
}

/* 环形图中心的总资产浮层：绝对定位覆盖在图表中央，不拦截鼠标事件 */
.pie-center {
  position: absolute;
  top: 59%;
  left: 50%;
  transform: translate(-50%, -50%);
  text-align: center;
  pointer-events: none;

  span {
    display: block;
    font-size: 11px;
    color: var(--mf-text-muted);
  }

  b {
    display: block;
    margin-top: 3px;
    font-size: 17px;
    font-weight: 700;
  }
}

.pie-note {
  margin: 6px 0 0;
  font-size: 11px;
  color: var(--mf-text-muted);
  text-align: center;
}

.pie-empty {
  margin-top: -56px;
}

.ranking-card {
  :deep(.el-card__header) {
    padding: 16px 20px;
  }
}

.ranking {
  display: flex;
  flex-direction: column;
  gap: 14px;

  &__item {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  &__index {
    width: 16px;
    font-size: 13px;
    font-weight: 700;
    color: var(--mf-text-muted);
    text-align: center;

    &.is-1 {
      color: #f59e0b;
    }

    &.is-2 {
      color: #94a3b8;
    }

    &.is-3 {
      color: #d97706;
    }
  }

  &__dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  &__main {
    flex: 1;
    min-width: 0;
  }

  &__top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 5px;
    font-size: 13px;
  }

  &__name {
    flex: 1;
    min-width: 0;
    @include ellipsis;
  }

  &__amount {
    flex-shrink: 0;
    font-size: 12px;
    color: var(--mf-text-secondary);
  }
}

.form-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 12px;

  @include mobile {
    grid-template-columns: minmax(0, 1fr);
  }
}

.form-hint {
  margin-left: 10px;
  font-size: 12px;
  color: var(--mf-text-muted);

  &--block {
    margin: 6px 0 0;
    width: 100%;
  }
}

.icon-picker {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(34px, 1fr));
  gap: 8px;
  width: 100%;
  padding: 10px;
  border: 1px solid var(--mf-border);
  border-radius: 10px;
  background: var(--mf-panel-soft);

  &__item {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 32px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 8px;
    background: var(--mf-panel);
    color: var(--mf-text-secondary);
    cursor: pointer;
    transition: color 0.16s ease, border-color 0.16s ease, background 0.16s ease;

    &:hover {
      color: var(--mf-brand);
      border-color: var(--mf-brand);
    }

    &.is-active {
      color: #ffffff;
      border-color: var(--mf-brand);
      background: var(--mf-brand);
    }
  }
}

.color-picker {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;

  &__item {
    width: 26px;
    height: 26px;
    padding: 0;
    border: 2px solid transparent;
    border-radius: 50%;
    cursor: pointer;
    transition: transform 0.16s ease, box-shadow 0.16s ease;

    &:hover {
      transform: scale(1.08);
    }

    &.is-active {
      border-color: var(--mf-panel);
      box-shadow: 0 0 0 2px var(--mf-text);
    }
  }
}

.transfer-dialog-tip {
  margin-bottom: 16px;
}

.detail {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.detail__stats {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.detail-stat {
  @include card;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 14px;

  span {
    font-size: 11px;
    color: var(--mf-text-secondary);
  }

  b {
    font-size: 16px;
    font-weight: 700;
  }
}

.bill-category {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
</style>

<script setup lang="ts">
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

const accounts = ref<Account[]>([])
const distribution = ref<AccountStatItem[]>([])
const monthReport = ref<CustomReport | null>(null)
const loading = ref(true)

const transfers = ref<Transfer[]>([])
const transferTotal = ref(0)
const transferPage = ref(1)
const transferSize = ref(8)
const transferLoading = ref(false)

const activeAccounts = computed(() => accounts.value.filter((item) => item.status))
const totalAssets = computed(() =>
  activeAccounts.value.reduce((sum, item) => sum + Number(item.currentBalance || 0), 0),
)
const monthIncome = computed(() => monthReport.value?.income ?? 0)
const monthExpense = computed(() => monthReport.value?.expense ?? 0)
const monthStartLabel = dayjs().startOf('month').format('M月D日')
const todayLabel = dayjs().format('M月D日')

const positiveDistribution = computed(() => distribution.value.filter((item) => item.amount > 0))
const negativeCount = computed(() => distribution.value.filter((item) => item.amount < 0).length)
const assetRanking = computed(() =>
  positiveDistribution.value.slice().sort((a, b) => b.amount - a.amount).slice(0, 6),
)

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

async function loadAccounts(): Promise<void> {
  const [enabled, disabled] = await Promise.all([
    listAccounts({ status: true }),
    listAccounts({ status: false }),
  ])
  accounts.value = [...enabled, ...disabled]
}

async function loadDistribution(): Promise<void> {
  distribution.value = await getAccountDistribution()
}

async function loadMonthReport(): Promise<void> {
  monthReport.value = await getCustomReport({
    startDate: dayjs().startOf('month').format('YYYY-MM-DD'),
    endDate: today(),
  })
}

async function loadTransfers(): Promise<void> {
  transferLoading.value = true
  try {
    let result = await listTransfers({ page: transferPage.value, size: transferSize.value })
    const lastPage = Math.max(Math.ceil(result.total / transferSize.value), 1)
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

async function refreshAfterChange(): Promise<void> {
  try {
    await Promise.all([loadAccounts(), loadDistribution(), dict.loadAccounts(true)])
  } catch {
    // 忽略刷新异常，数据会在下次刷新时恢复
  }
}

function onTransferSizeChange(): void {
  transferPage.value = 1
  void loadTransfers()
}

/* ------------------------------ 账户表单 ------------------------------ */

interface AccountFormState {
  id: Id | null
  name: string
  type: AccountType
  initialBalance: number
  currency: string
  icon: string
  color: string
  remark: string
  status: boolean
}

function emptyAccountForm(): AccountFormState {
  return {
    id: null,
    name: '',
    type: 1,
    initialBalance: 0,
    currency: 'CNY',
    icon: 'Wallet',
    color: COLOR_OPTIONS[0] ?? '#5B8FF9',
    remark: '',
    status: true,
  }
}

const accountDialog = ref(false)
const accountSaving = ref(false)
const accountFormRef = ref<FormInstance>()
const form = reactive<AccountFormState>(emptyAccountForm())

const accountRules: FormRules = {
  name: [
    { required: true, message: '请输入账户名称', trigger: 'blur' },
    { max: 20, message: '账户名称不能超过 20 个字符', trigger: 'blur' },
  ],
  type: [{ required: true, message: '请选择账户类型', trigger: 'change' }],
  currency: [{ required: true, message: '请选择币种', trigger: 'change' }],
  initialBalance: [{ required: true, message: '请输入初始余额', trigger: 'blur' }],
}

function openCreate(): void {
  Object.assign(form, emptyAccountForm())
  accountDialog.value = true
}

function openEdit(account: Account): void {
  Object.assign(form, {
    id: account.id,
    name: account.name,
    type: account.type,
    initialBalance: account.initialBalance,
    currency: account.currency || 'CNY',
    icon: account.icon ?? 'Wallet',
    color: account.color ?? COLOR_OPTIONS[0] ?? '#5B8FF9',
    remark: account.remark ?? '',
    status: account.status,
  })
  accountDialog.value = true
}

function resetAccountForm(): void {
  Object.assign(form, emptyAccountForm())
  accountFormRef.value?.clearValidate()
}

function buildAccountPayload(status?: boolean): AccountForm {
  return {
    name: form.name.trim(),
    type: form.type,
    initialBalance: form.initialBalance,
    currency: form.currency,
    icon: form.icon || null,
    color: form.color || null,
    remark: form.remark.trim() || null,
    status: status ?? form.status,
  }
}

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
      await createAccount(buildAccountPayload())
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

async function toggleStatus(account: Account, value: boolean): Promise<void> {
  const payload: AccountForm = {
    name: account.name,
    type: account.type,
    initialBalance: account.initialBalance,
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

function onStatusChange(account: Account, value: boolean | string | number): void {
  void toggleStatus(account, Boolean(value))
}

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

interface TransferFormState {
  fromAccountId: Id | null
  toAccountId: Id | null
  amount: number
  transferDate: string
  remark: string
}

function emptyTransferForm(): TransferFormState {
  return {
    fromAccountId: null,
    toAccountId: null,
    amount: 100,
    transferDate: today(),
    remark: '',
  }
}

const transferDialog = ref(false)
const transferSaving = ref(false)
const transferFormRef = ref<FormInstance>()
const transferForm = reactive<TransferFormState>(emptyTransferForm())

const fromBalance = computed(
  () => activeAccounts.value.find((item) => item.id === transferForm.fromAccountId)?.currentBalance ?? 0,
)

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

function openTransfer(): void {
  Object.assign(transferForm, emptyTransferForm())
  transferDialog.value = true
}

function resetTransferForm(): void {
  Object.assign(transferForm, emptyTransferForm())
  transferFormRef.value?.clearValidate()
}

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

interface AccountSummary {
  account: Account
  income: number
  expense: number
  billCount: number
  bills: Bill[]
}

const detailVisible = ref(false)
const detailLoading = ref(false)
const detailAccount = ref<Account | null>(null)
const summary = ref<AccountSummary | null>(null)
const detailRange = ref<[string, string] | null>([
  dayjs().startOf('month').format('YYYY-MM-DD'),
  today(),
])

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

function openDetail(account: Account): void {
  detailAccount.value = account
  summary.value = null
  detailVisible.value = true
  void loadDetail()
}

watch(detailRange, () => {
  if (detailVisible.value) void loadDetail()
})

onMounted(async () => {
  await dict.loadAll()
  await refreshAll()
})
</script>

<template>
  <div class="accounts">
    <PageHeader title="账户管理" desc="管理现金、银行卡与第三方钱包，掌握每个账户的资金流向">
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
        title="本月收入"
        :value="monthIncome"
        icon="TrendCharts"
        color="#10b981"
        :hint="`${monthStartLabel} - ${todayLabel}`"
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
    </div>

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
            <span>初始余额 ¥{{ formatMoney(account.initialBalance) }}</span>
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

    <div class="accounts__grid">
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

        <el-form-item label="初始余额" prop="initialBalance">
          <el-input-number
            v-model="form.initialBalance"
            :min="0"
            :step="100"
            :precision="2"
            controls-position="right"
            style="width: 100%"
          />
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
          title="修改初始余额会同步调整该账户的当前余额与资产统计"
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

<script setup lang="ts">
/**
 * 账单页（收支记账）
 *
 * 职责：按多条件筛选分页展示账单列表，汇总当前筛选条件下的收入 / 支出 / 结余 / 笔数，
 *      并提供账单的新增 / 编辑 / 复制 / 删除、批量删除以及 CSV 导入导出能力。
 * 数据来源：/api/bill 相关接口（listBills / getBillSummary / deleteBill / batchDeleteBills / importBills），
 *      分类与账户字典来自 dict store；账单表单由 BillFormDialog 组件承担。
 * 关键交互：
 * - 筛选条件（日期区间 / 类型 / 分类 / 账户 / 金额区间 / 关键词）组装为 BillQuery 提交后端，列表与汇总并发请求；
 * - CSV 解析与校验全部在前端完成：解析后逐行校验并预览，确认后分批提交；
 * - 账单发生增删改后通过 appStore.bumpBills() 通知其他页面（如概览）刷新。
 */
import { computed, onMounted, reactive, ref, watch } from 'vue'
import dayjs from 'dayjs'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { UploadFile } from 'element-plus'
import {
  batchDeleteBills,
  deleteBill,
  getBillSummary,
  importBills,
  listBills,
} from '@/api/bill'
import type { Bill, BillForm, BillQuery, BillSummary, BillType } from '@/types'
import { useAppStore } from '@/stores/app'
import { useDictStore } from '@/stores/dict'
import { currentMonth, formatMoney, monthRange } from '@/utils/format'
import { downloadText, parseCsv, readFileAsText, toCsv, type CsvColumn } from '@/utils/csv'
import PageHeader from '@/components/PageHeader.vue'
import CategoryIcon from '@/components/CategoryIcon.vue'
import BillFormDialog from '@/components/BillFormDialog.vue'

/** CSV 导入预览行：原始文本 + 校验错误信息 + 待提交载荷（校验不通过时 payload 为 null） */
interface ImportRow {
  index: number
  date: string
  typeText: string
  amount: string
  categoryName: string
  accountName: string
  remark: string
  error: string
  payload: BillForm | null
}

const appStore = useAppStore()
const dict = useDictStore()

/** 默认筛选日期区间：当前自然月 */
const defaultRange = (): [string, string] => {
  const range = monthRange(currentMonth())
  return [range.startDate, range.endDate]
}

const initialRange = defaultRange()

/** 筛选表单：日期区间、类型、分类、账户、金额区间、关键词（空值提交时转为 undefined） */
const filters = reactive({
  startDate: initialRange[0] as string | null,
  endDate: initialRange[1] as string | null,
  type: '' as '' | BillType,
  categoryId: undefined as number | undefined,
  accountId: undefined as number | undefined,
  minAmount: undefined as number | undefined,
  maxAmount: undefined as number | undefined,
  keyword: '',
})

/** 列表数据与分页 / 排序状态 */
const loading = ref(false)
const exporting = ref(false)
const records = ref<Bill[]>([])
const total = ref(0)
const page = ref(1)
const size = ref(20)
const sortBy = ref<'billDate' | 'amount' | 'createTime'>('billDate')
const sortOrder = ref<'asc' | 'desc'>('desc')
const selectedRows = ref<Bill[]>([])
const summary = ref<BillSummary>({ income: 0, expense: 0, balance: 0, count: 0 })

/** 账单新增 / 编辑 / 复制弹窗状态 */
const dialogVisible = ref(false)
const dialogMode = ref<'create' | 'edit' | 'copy'>('create')
const editingBill = ref<Bill | null>(null)

/** CSV 导入弹窗状态 */
const importVisible = ref(false)
const importing = ref(false)
const importPreview = ref<ImportRow[]>([])
const importFileName = ref('')

/** 筛选栏分类下拉选项（字典平铺列表，模板中按类型分组展示） */
const categoryOptions = computed(() => dict.categories)
/** 筛选栏账户下拉选项 */
const accountOptions = computed(() => dict.accounts)

type QuickRangeKey = 'today' | 'week' | 'month' | 'lastMonth' | 'year'

/** 快捷日期区间按钮配置 */
const quickRangeOptions: { key: QuickRangeKey; label: string }[] = [
  { key: 'today', label: '今天' },
  { key: 'week', label: '本周' },
  { key: 'month', label: '本月' },
  { key: 'lastMonth', label: '上月' },
  { key: 'year', label: '今年' },
]

/** 快捷区间：统一生成 YYYY-MM-DD 字符串，日期选择器与快捷按钮共用 */
function quickRange(key: QuickRangeKey): [string, string] {
  const now = dayjs()
  switch (key) {
    case 'today':
      return [now.format('YYYY-MM-DD'), now.format('YYYY-MM-DD')]
    case 'week': {
      // 周一作为一周第一天
      const monday = now.subtract((now.day() + 6) % 7, 'day')
      return [monday.format('YYYY-MM-DD'), monday.add(6, 'day').format('YYYY-MM-DD')]
    }
    case 'month':
      return [now.startOf('month').format('YYYY-MM-DD'), now.endOf('month').format('YYYY-MM-DD')]
    case 'lastMonth': {
      const last = now.subtract(1, 'month')
      return [last.startOf('month').format('YYYY-MM-DD'), last.endOf('month').format('YYYY-MM-DD')]
    }
    default:
      return [now.startOf('year').format('YYYY-MM-DD'), now.endOf('year').format('YYYY-MM-DD')]
  }
}

/** 点快捷按钮：直接写回开始 / 结束日期并立刻查询 */
function applyQuickRange(key: QuickRangeKey): void {
  const [start, end] = quickRange(key)
  filters.startDate = start
  filters.endDate = end
  search()
}

/** 当前日期区间是否命中某个快捷选项（用于高亮对应按钮） */
function isQuickRange(key: QuickRangeKey): boolean {
  const [start, end] = quickRange(key)
  return filters.startDate === start && filters.endDate === end
}

/** 将筛选表单与排序状态组装为后端查询参数对象，空值统一转为 undefined */
function buildQuery(): BillQuery {
  const query: BillQuery = {
    type: filters.type === '' ? undefined : filters.type,
    categoryId: filters.categoryId || undefined,
    accountId: filters.accountId || undefined,
    minAmount: filters.minAmount ?? undefined,
    maxAmount: filters.maxAmount ?? undefined,
    keyword: filters.keyword.trim() || undefined,
    sortBy: sortBy.value,
    sortOrder: sortOrder.value,
  }
  // 日期区间可选：仅在填写时传给后端
  const range = [filters.startDate, filters.endDate] as const
  if (range[0]) query.startDate = range[0]
  if (range[1]) query.endDate = range[1]
  return query
}

/** 拉取数据：并发请求分页列表与当前筛选条件下的汇总 */
async function load(): Promise<void> {
  loading.value = true
  try {
    const query = buildQuery()
    const [pageData, summaryData] = await Promise.all([
      listBills({ ...query, page: page.value, size: size.value }),
      getBillSummary(query),
    ])
    records.value = pageData.records
    total.value = pageData.total
    summary.value = summaryData
  } finally {
    loading.value = false
  }
}

/** 开始日期晚于结束日期时自动交换，避免查询结果为空 */
function normalizeDateRange(): void {
  if (filters.startDate && filters.endDate && filters.startDate > filters.endDate) {
    const swap = filters.startDate
    filters.startDate = filters.endDate
    filters.endDate = swap
  }
}

/** 查询：先纠正日期区间，回到第 1 页后重新加载 */
function search(): void {
  normalizeDateRange()
  page.value = 1
  load()
}

/** 重置筛选与排序为默认值（本月、按账单日期倒序）并查询 */
function reset(): void {
  const range = defaultRange()
  filters.startDate = range[0]
  filters.endDate = range[1]
  filters.type = ''
  filters.categoryId = undefined
  filters.accountId = undefined
  filters.minAmount = undefined
  filters.maxAmount = undefined
  filters.keyword = ''
  sortBy.value = 'billDate'
  sortOrder.value = 'desc'
  page.value = 1
  load()
}

/** 表头排序回调：将 Element Plus 的排序方向映射为后端字段 */
function handleSortChange(payload: { prop: string; order: string | null }): void {
  if (!payload.order) {
    // 取消排序时回到默认：按账单日期倒序
    sortBy.value = 'billDate'
    sortOrder.value = 'desc'
  } else {
    const map: Record<string, 'billDate' | 'amount' | 'createTime'> = {
      billDate: 'billDate',
      amount: 'amount',
      createTime: 'createTime',
    }
    sortBy.value = map[payload.prop] ?? 'billDate'
    sortOrder.value = payload.order === 'ascending' ? 'asc' : 'desc'
  }
  load()
}

/** 根据日期返回中文星期文案 */
function weekday(date: string): string {
  const labels = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  return labels[dayjs(date).day()] ?? ''
}

/** 以新增模式打开账单弹窗 */
function openCreate(): void {
  editingBill.value = null
  dialogMode.value = 'create'
  dialogVisible.value = true
}

/** 以编辑模式打开账单弹窗 */
function openEdit(bill: Bill): void {
  editingBill.value = bill
  dialogMode.value = 'edit'
  dialogVisible.value = true
}

/** 以复制模式打开账单弹窗（基于已有账单预填） */
function openCopy(bill: Bill): void {
  editingBill.value = bill
  dialogMode.value = 'copy'
  dialogVisible.value = true
}

/** 删除单笔账单：确认后删除并重新加载 */
async function remove(bill: Bill): Promise<void> {
  try {
    await ElMessageBox.confirm(
      `确定删除这笔「${bill.categoryName ?? dict.categoryName(bill.categoryId)}」账单吗？`,
      '删除账单',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  await deleteBill(bill.id)
  ElMessage.success('账单已删除')
  appStore.bumpBills()
  // 当前页仅剩一条时回退一页，避免停留在空页
  if (records.value.length === 1 && page.value > 1) page.value -= 1
  await load()
}

/** 批量删除选中的账单 */
async function batchRemove(): Promise<void> {
  if (selectedRows.value.length === 0) return
  try {
    await ElMessageBox.confirm(
      `确定删除选中的 ${selectedRows.value.length} 笔账单吗？删除后不可恢复。`,
      '批量删除',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  await batchDeleteBills(selectedRows.value.map((item) => item.id))
  ElMessage.success(`已删除 ${selectedRows.value.length} 笔账单`)
  selectedRows.value = []
  appStore.bumpBills()
  await load()
}

/** CSV 导出列定义：表头与取值逻辑（类型转中文文案、金额保留两位小数） */
const exportColumns: CsvColumn<Bill>[] = [
  { title: '日期', value: (bill) => bill.billDate },
  { title: '类型', value: (bill) => (bill.type === 1 ? '收入' : '支出') },
  { title: '金额', value: (bill) => bill.amount.toFixed(2) },
  {
    title: '分类',
    value: (bill) => bill.categoryName ?? dict.categoryName(bill.categoryId),
  },
  {
    title: '账户',
    value: (bill) => bill.accountName ?? dict.accountName(bill.accountId),
  },
  { title: '备注', value: (bill) => bill.remark ?? '' },
]

/** 导出当前筛选条件下的账单为 CSV（一次最多取 10 万条）并触发下载 */
async function exportCsv(): Promise<void> {
  exporting.value = true
  try {
    const result = await listBills({ ...buildQuery(), page: 1, size: 100000 })
    if (result.records.length === 0) {
      ElMessage.warning('当前筛选条件下没有可导出的账单')
      return
    }
    const csv = toCsv(exportColumns, result.records)
    // 文件名后缀取日期区间，无区间时标记为「全部」
    const suffix = filters.startDate && filters.endDate
      ? `${filters.startDate}_${filters.endDate}`
      : (filters.startDate ?? filters.endDate ?? '全部')
    downloadText(csv, `账单-${suffix}.csv`)
    ElMessage.success(`已导出 ${result.records.length} 笔账单`)
  } finally {
    exporting.value = false
  }
}

/* ------------------------------ CSV 导入 ------------------------------ */

/** 打开导入弹窗并清空上一次的预览 */
function openImport(): void {
  importPreview.value = []
  importFileName.value = ''
  importVisible.value = true
}

/** 选择文件后：读取并解析 CSV，在前端逐行校验，生成导入预览 */
async function handleImportFile(file: UploadFile): Promise<void> {
  const raw = file.raw
  if (!raw) return
  if (!raw.name.toLowerCase().endsWith('.csv')) {
    ElMessage.error('请选择 .csv 格式的文件')
    return
  }
  const text = await readFileAsText(raw)
  const rows = parseCsv(text)
  if (rows.length < 2) {
    ElMessage.error('文件内容为空或格式不正确')
    return
  }
  // 按表头名称定位列下标，备注列可选
  const header = rows[0] ?? []
  const headerIndex = (name: string): number => header.findIndex((cell) => cell.trim() === name)
  const columns = {
    date: headerIndex('日期'),
    type: headerIndex('类型'),
    amount: headerIndex('金额'),
    category: headerIndex('分类'),
    account: headerIndex('账户'),
    remark: headerIndex('备注'),
  }
  if (
    columns.date < 0 ||
    columns.type < 0 ||
    columns.amount < 0 ||
    columns.category < 0 ||
    columns.account < 0
  ) {
    ElMessage.error('表头需包含：日期、类型、金额、分类、账户')
    return
  }

  // 构建分类 / 账户的「名称 -> 实体」查找表，便于逐行匹配
  const categoryMap = new Map(dict.categories.map((item) => [`${item.type}:${item.name}`, item]))
  const categoryNameMap = new Map(dict.categories.map((item) => [item.name, item]))
  const accountMap = new Map(dict.accounts.map((item) => [item.name, item]))

  // 逐行解析校验数据行（最多处理前 5000 行，避免超大文件卡死页面）
  const preview: ImportRow[] = rows.slice(1, 5001).map((row, index) => {
    const date = (row[columns.date] ?? '').trim()
    const typeText = (row[columns.type] ?? '').trim()
    const amountText = (row[columns.amount] ?? '').trim()
    const categoryName = (row[columns.category] ?? '').trim()
    const accountName = (row[columns.account] ?? '').trim()
    const remark = columns.remark >= 0 ? (row[columns.remark] ?? '').trim() : ''

    let error = ''
    let type: BillType | null = null
    if (typeText === '收入' || typeText === '1') type = 1
    else if (typeText === '支出' || typeText === '2') type = 2
    else error = '类型应为“收入”或“支出”'

    if (!error && !/^\d{4}-\d{2}-\d{2}$/.test(date)) error = '日期格式应为 YYYY-MM-DD'
    const amount = Number(amountText)
    if (!error && (!Number.isFinite(amount) || amount <= 0)) error = '金额必须大于 0'

    // 分类优先按「类型:名称」精确匹配，匹配不到再退回全局名称匹配
    const category =
      (type ? categoryMap.get(`${type}:${categoryName}`) : undefined) ?? categoryNameMap.get(categoryName)
    if (!error && !category) error = `分类「${categoryName}」不存在`
    const account = accountMap.get(accountName)
    if (!error && !account) error = `账户「${accountName}」不存在`
    if (!error && type && category && category.type !== type) error = '分类类型与账单类型不一致'

    return {
      index: index + 1,
      date,
      typeText,
      amount: amountText,
      categoryName,
      accountName,
      remark,
      error,
      payload:
        !error && type && category && account
          ? {
              type,
              amount,
              categoryId: category.id,
              accountId: account.id,
              billDate: date,
              remark: remark || null,
              recurringBillId: null,
              recurringDate: null,
            }
          : null,
    }
  })

  importPreview.value = preview
  importFileName.value = raw.name
}

/** 预览中校验通过（有 payload）的行，只有这些行会被提交 */
const validImportRows = computed(() => importPreview.value.filter((item) => item.payload))

/** 确认导入：有效行每 200 条分批提交，完成后刷新列表与字典 */
async function confirmImport(): Promise<void> {
  if (validImportRows.value.length === 0) {
    ElMessage.warning('没有可以导入的有效数据')
    return
  }
  importing.value = true
  try {
    let success = 0
    let failed = 0
    const payloads = validImportRows.value.map((item) => item.payload as BillForm)
    // 分批提交（每批 200 条），避免单次请求体过大
    for (let index = 0; index < payloads.length; index += 200) {
      const result = await importBills(payloads.slice(index, index + 200))
      success += result.success
      failed += result.failed
    }
    ElMessage.success(`导入完成：成功 ${success} 条，失败 ${failed} 条`)
    importVisible.value = false
    appStore.bumpBills()
    await Promise.all([load(), dict.loadAll(true)])
  } finally {
    importing.value = false
  }
}

/** 表格多选回调：缓存选中行供批量删除使用 */
function handleSelectionChange(rows: Bill[]): void {
  selectedRows.value = rows
}

/** 切换每页条数：回到第 1 页重新加载 */
function handleSizeChange(value: number): void {
  size.value = value
  page.value = 1
  load()
}

/** 翻页 */
function handleCurrentChange(value: number): void {
  page.value = value
  load()
}

/** 初始化：先加载分类 / 账户字典，再加载账单列表 */
onMounted(async () => {
  await dict.loadAll()
  await load()
})

/** 其他页面发生账单变更（billVersion 递增）时自动刷新列表 */
watch(
  () => appStore.billVersion,
  () => load(),
)
</script>

<template>
  <div class="bills">
    <!-- 区块：页头（标题描述 + 新增账单入口） -->
    <PageHeader title="收支记账" desc="每一笔收入与支出，都可以在这里被清晰记录">
      <template #actions>
        <el-button type="primary" @click="openCreate">
          <el-icon><Plus /></el-icon>
          <span>新增账单</span>
        </el-button>
      </template>
    </PageHeader>

    <!-- 区块：筛选栏（日期区间 + 快捷区间 / 类型 / 分类 / 账户 / 金额 / 关键词） -->
    <el-card class="filter-card" shadow="never">
      <div class="filter-grid">
        <div class="filter-item filter-item--range">
          <label>日期范围</label>
          <div class="date-range">
            <el-date-picker
              v-model="filters.startDate"
              type="date"
              value-format="YYYY-MM-DD"
              placeholder="开始日期"
              :clearable="true"
              @change="search"
            />
            <span class="date-range__sep">至</span>
            <el-date-picker
              v-model="filters.endDate"
              type="date"
              value-format="YYYY-MM-DD"
              placeholder="结束日期"
              :clearable="true"
              @change="search"
            />
          </div>
          <div class="range-quick">
            <el-button
              v-for="item in quickRangeOptions"
              :key="item.key"
              size="small"
              :type="isQuickRange(item.key) ? 'primary' : 'default'"
              @click="applyQuickRange(item.key)"
            >
              {{ item.label }}
            </el-button>
          </div>
        </div>

        <div class="filter-item">
          <label>账单类型</label>
          <el-radio-group v-model="filters.type" @change="search">
            <el-radio-button value="">全部</el-radio-button>
            <el-radio-button :value="1">收入</el-radio-button>
            <el-radio-button :value="2">支出</el-radio-button>
          </el-radio-group>
        </div>

        <div class="filter-item">
          <label>分类</label>
          <el-select v-model="filters.categoryId" clearable filterable placeholder="全部分类">
            <el-option-group label="支出分类">
              <el-option
                v-for="item in categoryOptions.filter((c) => c.type === 2)"
                :key="item.id"
                :label="item.parentId ? `　${item.name}` : item.name"
                :value="item.id"
              />
            </el-option-group>
            <el-option-group label="收入分类">
              <el-option
                v-for="item in categoryOptions.filter((c) => c.type === 1)"
                :key="item.id"
                :label="item.parentId ? `　${item.name}` : item.name"
                :value="item.id"
              />
            </el-option-group>
          </el-select>
        </div>

        <div class="filter-item">
          <label>账户</label>
          <el-select v-model="filters.accountId" clearable placeholder="全部账户">
            <el-option
              v-for="item in accountOptions"
              :key="item.id"
              :label="item.name"
              :value="item.id"
            />
          </el-select>
        </div>

        <div class="filter-item">
          <label>金额区间</label>
          <div class="amount-range">
            <el-input-number
              v-model="filters.minAmount"
              :min="0"
              :controls="false"
              placeholder="最低"
              class="amount-range__input"
            />
            <span class="amount-range__split">-</span>
            <el-input-number
              v-model="filters.maxAmount"
              :min="0"
              :controls="false"
              placeholder="最高"
              class="amount-range__input"
            />
          </div>
        </div>

        <div class="filter-item filter-item--keyword">
          <label>备注关键词</label>
          <el-input
            v-model="filters.keyword"
            clearable
            placeholder="搜索备注、分类、账户或金额"
            @keyup.enter="search"
          >
            <template #prefix><el-icon><Search /></el-icon></template>
          </el-input>
        </div>
      </div>

      <div class="filter-actions">
        <el-button type="primary" @click="search">
          <el-icon><Search /></el-icon>
          <span>查询</span>
        </el-button>
        <el-button @click="reset">重置</el-button>
        <span class="filter-actions__hint">共匹配到 {{ total }} 笔账单</span>
      </div>
    </el-card>

    <!-- 区块：汇总条（当前筛选条件下的收入 / 支出 / 结余 / 笔数） -->
    <div class="summary-strip">
      <div class="summary-item">
        <span class="summary-item__label">收入合计</span>
        <b class="summary-item__value text-income money">+¥{{ formatMoney(summary.income) }}</b>
      </div>
      <div class="summary-item">
        <span class="summary-item__label">支出合计</span>
        <b class="summary-item__value text-expense money">-¥{{ formatMoney(summary.expense) }}</b>
      </div>
      <div class="summary-item">
        <span class="summary-item__label">结余</span>
        <b class="summary-item__value money" :class="summary.balance >= 0 ? 'text-income' : 'text-expense'">
          ¥{{ formatMoney(summary.balance) }}
        </b>
      </div>
      <div class="summary-item">
        <span class="summary-item__label">账单笔数</span>
        <b class="summary-item__value money">{{ summary.count }} 笔</b>
      </div>
    </div>

    <!-- 区块：账单列表（工具栏 + 表格 + 分页） -->
    <el-card class="table-card" shadow="never">
      <div class="table-toolbar">
        <div class="table-toolbar__left">
          <el-button type="primary" plain @click="openCreate">
            <el-icon><Plus /></el-icon>
            <span>新增账单</span>
          </el-button>
          <el-button
            type="danger"
            plain
            :disabled="selectedRows.length === 0"
            @click="batchRemove"
          >
            <el-icon><Delete /></el-icon>
            <span>批量删除{{ selectedRows.length ? `（${selectedRows.length}）` : '' }}</span>
          </el-button>
          <el-button @click="openImport">
            <el-icon><Upload /></el-icon>
            <span>导入 CSV</span>
          </el-button>
          <el-button :loading="exporting" @click="exportCsv">
            <el-icon><Download /></el-icon>
            <span>导出 CSV</span>
          </el-button>
        </div>
        <div class="table-toolbar__right">
          <el-tooltip content="刷新列表" placement="top">
            <el-button circle :loading="loading" @click="load">
              <el-icon><Refresh /></el-icon>
            </el-button>
          </el-tooltip>
        </div>
      </div>

      <el-table
        v-loading="loading"
        :data="records"
        row-key="id"
        :default-sort="{ prop: 'billDate', order: 'descending' }"
        @selection-change="handleSelectionChange"
        @sort-change="handleSortChange"
      >
        <el-table-column type="selection" width="46" />

        <el-table-column prop="billDate" label="日期" width="126" sortable="custom">
          <template #default="{ row }">
            <div class="date-cell">
              <span class="date-cell__date">{{ row.billDate }}</span>
              <span class="date-cell__week">{{ weekday(row.billDate) }}</span>
            </div>
          </template>
        </el-table-column>

        <el-table-column label="类型" width="84">
          <template #default="{ row }">
            <el-tag :type="row.type === 1 ? 'success' : 'danger'" effect="light" size="small" round>
              {{ row.type === 1 ? '收入' : '支出' }}
            </el-tag>
          </template>
        </el-table-column>

        <el-table-column label="分类" min-width="150">
          <template #default="{ row }">
            <div class="category-cell">
              <CategoryIcon size="small" :icon="row.categoryIcon" :color="row.categoryColor" />
              <span>{{ row.categoryName || dict.categoryName(row.categoryId) }}</span>
            </div>
          </template>
        </el-table-column>

        <el-table-column label="账户" min-width="120">
          <template #default="{ row }">
            <span class="text-secondary">{{ row.accountName || dict.accountName(row.accountId) }}</span>
          </template>
        </el-table-column>

        <el-table-column prop="amount" label="金额" width="150" align="right" sortable="custom">
          <template #default="{ row }">
            <span class="amount" :class="row.type === 1 ? 'text-income' : 'text-expense'">
              {{ row.type === 1 ? '+' : '-' }}¥{{ formatMoney(row.amount) }}
            </span>
          </template>
        </el-table-column>

        <el-table-column prop="remark" label="备注" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">
            <span :class="row.remark ? '' : 'text-muted'">{{ row.remark || '—' }}</span>
          </template>
        </el-table-column>

        <el-table-column label="来源" width="92">
          <template #default="{ row }">
            <el-tag v-if="row.recurringBillId" type="info" effect="plain" size="small">定期</el-tag>
            <span v-else class="text-muted">手动</span>
          </template>
        </el-table-column>

        <el-table-column label="操作" width="158" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="openEdit(row)">编辑</el-button>
            <el-button link size="small" @click="openCopy(row)">复制</el-button>
            <el-button link type="danger" size="small" @click="remove(row)">删除</el-button>
          </template>
        </el-table-column>

        <template #empty>
          <el-empty description="没有找到符合条件的账单" :image-size="90">
            <el-button type="primary" @click="openCreate">记一笔</el-button>
          </el-empty>
        </template>
      </el-table>

      <div class="pagination">
        <el-pagination
          :current-page="page"
          :page-size="size"
          :page-sizes="[10, 20, 50, 100]"
          :total="total"
          background
          layout="total, sizes, prev, pager, next, jumper"
          @size-change="handleSizeChange"
          @current-change="handleCurrentChange"
        />
      </div>
    </el-card>

    <!-- 区块：账单新增 / 编辑 / 复制弹窗 -->
    <BillFormDialog
      v-model="dialogVisible"
      :bill="editingBill"
      :mode="dialogMode"
    />

    <!-- 区块：CSV 导入弹窗（拖拽上传 + 逐行校验预览 + 确认导入） -->
    <el-dialog
      v-model="importVisible"
      title="导入 CSV 账单"
      width="680px"
      align-center
      destroy-on-close
    >
      <el-upload
        drag
        accept=".csv"
        :auto-upload="false"
        :show-file-list="false"
        :on-change="handleImportFile"
      >
        <el-icon class="el-icon--upload"><UploadFilled /></el-icon>
        <div class="el-upload__text">将 CSV 文件拖到此处，或<em>点击选择文件</em></div>
        <template #tip>
          <div class="el-upload__tip">
            表头需包含：日期、类型、金额、分类、账户、备注；类型填写“收入”或“支出”，日期格式 YYYY-MM-DD。
          </div>
        </template>
      </el-upload>

      <div v-if="importPreview.length" class="import-preview">
        <div class="import-preview__head">
          <span>文件：{{ importFileName }}</span>
          <span>
            共 {{ importPreview.length }} 行，可导入
            <b class="text-income">{{ validImportRows.length }}</b> 行，异常
            <b class="text-expense">{{ importPreview.length - validImportRows.length }}</b> 行
          </span>
        </div>
        <el-table :data="importPreview.slice(0, 8)" size="small" max-height="260">
          <el-table-column prop="index" label="#" width="50" />
          <el-table-column prop="date" label="日期" width="110" />
          <el-table-column prop="typeText" label="类型" width="70" />
          <el-table-column prop="amount" label="金额" width="90" align="right" />
          <el-table-column prop="categoryName" label="分类" width="100" />
          <el-table-column prop="accountName" label="账户" width="110" show-overflow-tooltip />
          <el-table-column label="状态" min-width="150">
            <template #default="{ row }">
              <el-tag v-if="!row.error" type="success" size="small" effect="plain">可导入</el-tag>
              <el-tag v-else type="danger" size="small" effect="plain">{{ row.error }}</el-tag>
            </template>
          </el-table-column>
        </el-table>
        <div v-if="importPreview.length > 8" class="import-preview__more">
          仅预览前 8 行，导入时将处理全部有效数据
        </div>
      </div>

      <template #footer>
        <el-button @click="importVisible = false">取消</el-button>
        <el-button
          type="primary"
          :loading="importing"
          :disabled="validImportRows.length === 0"
          @click="confirmImport"
        >
          导入 {{ validImportRows.length }} 条
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped lang="scss">
.bills {
  max-width: 1560px;
  margin: 0 auto;
}

.filter-card {
  margin-bottom: 14px;

  :deep(.el-card__body) {
    padding: 18px 20px 12px;
  }
}

.filter-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px 16px;

  @include tablet {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @include mobile {
    grid-template-columns: minmax(0, 1fr);
  }
}

.filter-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;

  label {
    font-size: 12px;
    color: var(--mf-text-secondary);
  }

  &--range {
    grid-column: span 2;

    @include mobile {
      grid-column: span 1;
    }
  }
}

.amount-range {
  display: flex;
  align-items: center;
  gap: 8px;

  &__input {
    flex: 1;
    min-width: 0;

    :deep(.el-input__inner) {
      text-align: left;
    }
  }

  &__split {
    color: var(--mf-text-muted);
  }
}

.filter-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px dashed var(--mf-border);

  &__hint {
    margin-left: auto;
    font-size: 12px;
    color: var(--mf-text-muted);
  }
}

.summary-strip {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 14px;

  @include mobile {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.summary-item {
  @include card;
  padding: 12px 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;

  &__label {
    font-size: 12px;
    color: var(--mf-text-muted);
  }

  &__value {
    font-size: 17px;
    font-weight: 600;
  }
}

.table-card {
  :deep(.el-card__body) {
    padding: 12px 16px 16px;
  }
}

.table-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
  flex-wrap: wrap;

  &__left,
  &__right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
}

.date-cell {
  display: flex;
  flex-direction: column;
  line-height: 1.35;

  &__date {
    font-weight: 500;
  }

  &__week {
    font-size: 11px;
    color: var(--mf-text-muted);
  }
}

.category-cell {
  display: flex;
  align-items: center;
  gap: 8px;
}

.amount {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.pagination {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}

.import-preview {
  margin-top: 18px;

  &__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 8px;
    font-size: 13px;
    color: var(--mf-text-secondary);
    flex-wrap: wrap;
  }

  &__more {
    margin-top: 8px;
    font-size: 12px;
    color: var(--mf-text-muted);
  }
}

.date-range {
  display: flex;
  align-items: center;
  gap: 8px;

  :deep(.el-date-editor) {
    flex: 1;
    width: auto;
  }
}

.date-range__sep {
  font-size: 13px;
  color: var(--mf-text-muted);
}

.range-quick {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;

  :deep(.el-button + .el-button) {
    margin-left: 0;
  }
}
</style>

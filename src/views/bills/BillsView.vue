<script setup lang="ts">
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

const defaultRange = (): [string, string] => {
  const range = monthRange(currentMonth())
  return [range.startDate, range.endDate]
}

const initialRange = defaultRange()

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

const dialogVisible = ref(false)
const dialogMode = ref<'create' | 'edit' | 'copy'>('create')
const editingBill = ref<Bill | null>(null)

const importVisible = ref(false)
const importing = ref(false)
const importPreview = ref<ImportRow[]>([])
const importFileName = ref('')

const categoryOptions = computed(() => dict.categories)
const accountOptions = computed(() => dict.accounts)

type QuickRangeKey = 'today' | 'week' | 'month' | 'lastMonth' | 'year'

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

function isQuickRange(key: QuickRangeKey): boolean {
  const [start, end] = quickRange(key)
  return filters.startDate === start && filters.endDate === end
}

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
  const range = [filters.startDate, filters.endDate] as const
  if (range[0]) query.startDate = range[0]
  if (range[1]) query.endDate = range[1]
  return query
}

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

function search(): void {
  normalizeDateRange()
  page.value = 1
  load()
}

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

function handleSortChange(payload: { prop: string; order: string | null }): void {
  if (!payload.order) {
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

function weekday(date: string): string {
  const labels = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  return labels[dayjs(date).day()] ?? ''
}

function openCreate(): void {
  editingBill.value = null
  dialogMode.value = 'create'
  dialogVisible.value = true
}

function openEdit(bill: Bill): void {
  editingBill.value = bill
  dialogMode.value = 'edit'
  dialogVisible.value = true
}

function openCopy(bill: Bill): void {
  editingBill.value = bill
  dialogMode.value = 'copy'
  dialogVisible.value = true
}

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
  if (records.value.length === 1 && page.value > 1) page.value -= 1
  await load()
}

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

async function exportCsv(): Promise<void> {
  exporting.value = true
  try {
    const result = await listBills({ ...buildQuery(), page: 1, size: 100000 })
    if (result.records.length === 0) {
      ElMessage.warning('当前筛选条件下没有可导出的账单')
      return
    }
    const csv = toCsv(exportColumns, result.records)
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

function openImport(): void {
  importPreview.value = []
  importFileName.value = ''
  importVisible.value = true
}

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

  const categoryMap = new Map(dict.categories.map((item) => [`${item.type}:${item.name}`, item]))
  const categoryNameMap = new Map(dict.categories.map((item) => [item.name, item]))
  const accountMap = new Map(dict.accounts.map((item) => [item.name, item]))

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

const validImportRows = computed(() => importPreview.value.filter((item) => item.payload))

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

function handleSelectionChange(rows: Bill[]): void {
  selectedRows.value = rows
}

function handleSizeChange(value: number): void {
  size.value = value
  page.value = 1
  load()
}

function handleCurrentChange(value: number): void {
  page.value = value
  load()
}

onMounted(async () => {
  await dict.loadAll()
  await load()
})

watch(
  () => appStore.billVersion,
  () => load(),
)
</script>

<template>
  <div class="bills">
    <PageHeader title="收支记账" desc="每一笔收入与支出，都可以在这里被清晰记录">
      <template #actions>
        <el-button type="primary" @click="openCreate">
          <el-icon><Plus /></el-icon>
          <span>新增账单</span>
        </el-button>
      </template>
    </PageHeader>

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

    <BillFormDialog
      v-model="dialogVisible"
      :bill="editingBill"
      :mode="dialogMode"
    />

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

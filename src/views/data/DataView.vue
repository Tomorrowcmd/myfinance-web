<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import dayjs from 'dayjs'
import { importBills, listBills } from '@/api/bill'
import {
  createBackup,
  deleteBackup,
  exportSnapshot,
  getDataOverview,
  importSnapshot,
  restoreBackup,
} from '@/api/data'
import type { BackupRecord, Bill, BillForm, DataCounts, DataOverview, Id } from '@/types'
import { useAppStore } from '@/stores/app'
import { useDictStore } from '@/stores/dict'
import { hexToRgba } from '@/utils/color'
import { currentMonth, formatDateTime, formatMoney, monthRange } from '@/utils/format'
import { downloadJson, downloadText, parseCsv, readFileAsText, toCsv } from '@/utils/csv'
import PageHeader from '@/components/PageHeader.vue'

interface CsvPreviewRow {
  line: number
  date: string
  typeLabel: string
  amount: string
  category: string
  account: string
  remark: string
  error: string | null
}

const IMPORT_BATCH_SIZE = 200
const EXPORT_PAGE_SIZE = 10000
const REQUIRED_HEADERS = ['日期', '类型', '金额', '分类', '账户'] as const
const SNAPSHOT_KEYS = [
  'accounts',
  'categories',
  'bills',
  'budgets',
  'recurring',
  'transfers',
  'configs',
] as const

const EMPTY_COUNTS: DataCounts = {
  bills: 0,
  categories: 0,
  accounts: 0,
  budgets: 0,
  recurringBills: 0,
  transfers: 0,
}

const appStore = useAppStore()
const dict = useDictStore()

const loading = ref(false)
const overview = ref<DataOverview | null>(null)

const exportMonth = ref(currentMonth())
const exportingAll = ref(false)
const exportingMonth = ref(false)
const exportingJson = ref(false)

const backupRemark = ref('')
const creatingBackup = ref(false)
const restoringId = ref<string | null>(null)
const deletingId = ref<string | null>(null)

const csvInput = ref<HTMLInputElement | null>(null)
const jsonInput = ref<HTMLInputElement | null>(null)

const parsingCsv = ref(false)
const restoringJson = ref(false)
const importDialogVisible = ref(false)
const importFileName = ref('')
const importRows = ref<CsvPreviewRow[]>([])
const importRecords = ref<BillForm[]>([])
const importing = ref(false)

const counts = computed<DataCounts>(() => overview.value?.counts ?? EMPTY_COUNTS)
const backups = computed<BackupRecord[]>(() => overview.value?.backups ?? [])

const countCards = computed(() => [
  { label: '账单', value: counts.value.bills, icon: 'Tickets', color: '#3b82f6' },
  { label: '分类', value: counts.value.categories, icon: 'CollectionTag', color: '#8b5cf6' },
  { label: '账户', value: counts.value.accounts, icon: 'Wallet', color: '#10b981' },
  { label: '预算', value: counts.value.budgets, icon: 'Aim', color: '#f59e0b' },
  { label: '定期规则', value: counts.value.recurringBills, icon: 'Refresh', color: '#0ea5e9' },
  { label: '转账', value: counts.value.transfers, icon: 'Switch', color: '#ec4899' },
])

const lastBackupText = computed(() => formatDateTime(overview.value?.lastBackupTime) || '暂无备份')

const dbSizeText = computed(() => {
  const size = overview.value?.dbSize
  return typeof size === 'number' ? formatSize(size) : '—'
})

const importOkCount = computed(() => importRecords.value.length)
const importFailCount = computed(() => importRows.value.filter((row) => row.error).length)
const importPreview = computed(() => importRows.value.slice(0, 10))

function formatSize(bytes: number | null | undefined): string {
  const size = Number(bytes ?? 0)
  if (!Number.isFinite(size) || size <= 0) return '0 B'
  if (size < 1024) return `${Math.round(size)} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / (1024 * 1024)).toFixed(2)} MB`
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function normalizeDate(text: string): string | null {
  const normalized = text.trim().replace(/[./]/g, '-')
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(normalized)
  if (!match) return null
  const year = Number(match[1])
  const monthValue = Number(match[2])
  const day = Number(match[3])
  if (!Number.isInteger(year) || !Number.isInteger(monthValue) || !Number.isInteger(day)) return null
  const parsed = dayjs(`${year}-${pad2(monthValue)}-${pad2(day)}`)
  if (!parsed.isValid()) return null
  if (parsed.year() !== year || parsed.month() + 1 !== monthValue || parsed.date() !== day) return null
  return parsed.format('YYYY-MM-DD')
}

function parseBillType(text: string): 1 | 2 | null {
  const value = text.trim()
  if (value === '收入' || value === '1') return 1
  if (value === '支出' || value === '2') return 2
  return null
}

function nameKey(name: string): string {
  return name.trim().toLowerCase()
}

function buildCategoryIndex(): Map<string, Id> {
  const map = new Map<string, Id>()
  dict.categories.forEach((item) => {
    const key = `${item.type}:${nameKey(item.name)}`
    if (!map.has(key)) map.set(key, item.id)
  })
  return map
}

function buildAccountIndex(): Map<string, Id> {
  const map = new Map<string, Id>()
  dict.accounts.forEach((item) => {
    const key = nameKey(item.name)
    if (!map.has(key)) map.set(key, item.id)
  })
  return map
}

function buildBillsCsv(bills: Bill[]): string {
  return toCsv<Bill>(
    [
      { title: '日期', value: (bill) => bill.billDate },
      { title: '类型', value: (bill) => (bill.type === 1 ? '收入' : '支出') },
      { title: '金额', value: (bill) => bill.amount },
      { title: '分类', value: (bill) => bill.categoryName || dict.categoryName(bill.categoryId) },
      { title: '账户', value: (bill) => bill.accountName || dict.accountName(bill.accountId) },
      { title: '备注', value: (bill) => bill.remark ?? '' },
    ],
    bills,
  )
}

function parseCsvForImport(text: string): { rows: CsvPreviewRow[]; records: BillForm[] } {
  const table = parseCsv(text)
  const headerRow = table[0]
  if (!headerRow) throw new Error('CSV 文件内容为空')

  const header = headerRow.map((cell) => cell.trim())
  const missing = REQUIRED_HEADERS.filter((name) => !header.includes(name))
  if (missing.length > 0) {
    throw new Error(`CSV 表头缺少：${missing.join('、')}（需包含 日期、类型、金额、分类、账户）`)
  }

  const columnIndex = (name: string): number => header.indexOf(name)
  const dateCol = columnIndex('日期')
  const typeCol = columnIndex('类型')
  const amountCol = columnIndex('金额')
  const categoryCol = columnIndex('分类')
  const accountCol = columnIndex('账户')
  const remarkCol = columnIndex('备注')

  const categoryIndex = buildCategoryIndex()
  const accountIndex = buildAccountIndex()
  const rows: CsvPreviewRow[] = []
  const records: BillForm[] = []

  for (let index = 1; index < table.length; index++) {
    const row = table[index]
    if (!row) continue
    const cell = (col: number): string => (col >= 0 ? (row[col] ?? '').trim() : '')
    const dateText = cell(dateCol)
    const typeText = cell(typeCol)
    const amountText = cell(amountCol)
    const categoryText = cell(categoryCol)
    const accountText = cell(accountCol)
    const remark = cell(remarkCol)

    const billDate = normalizeDate(dateText)
    const type = parseBillType(typeText)
    const amount = Number(amountText.replace(/[¥￥,\s]/g, ''))
    const categoryId = type ? categoryIndex.get(`${type}:${nameKey(categoryText)}`) : undefined
    const accountId = accountIndex.get(nameKey(accountText))

    let error: string | null = null
    if (!billDate) error = '日期格式应为 YYYY-MM-DD'
    else if (!type) error = '类型只能为“收入”或“支出”'
    else if (!Number.isFinite(amount) || amount <= 0) error = '金额需为大于 0 的数字'
    else if (categoryId === undefined) error = `分类“${categoryText || '空'}”不存在`
    else if (accountId === undefined) error = `账户“${accountText || '空'}”不存在`

    const amountValid = Number.isFinite(amount) && amount > 0
    rows.push({
      line: index + 1,
      date: dateText || '—',
      typeLabel: type === 1 ? '收入' : type === 2 ? '支出' : typeText || '—',
      amount: amountValid ? formatMoney(amount) : amountText || '—',
      category: categoryText || '—',
      account: accountText || '—',
      remark: remark || '—',
      error,
    })

    if (!error && billDate && type && categoryId !== undefined && accountId !== undefined) {
      records.push({
        type,
        amount: Math.round(amount * 100) / 100,
        categoryId,
        accountId,
        billDate,
        remark: remark || null,
        recurringBillId: null,
        recurringDate: null,
      })
    }
  }

  return { rows, records }
}

function summarizeSnapshot(snapshot: Record<string, unknown>): string {
  const labels: [string, string][] = [
    ['bills', '账单'],
    ['categories', '分类'],
    ['accounts', '账户'],
    ['budgets', '预算'],
    ['recurring', '定期规则'],
    ['transfers', '转账'],
    ['configs', '配置'],
  ]
  const parts = labels
    .map(([key, label]) => {
      const value = snapshot[key]
      return Array.isArray(value) ? `${label} ${value.length} 条` : null
    })
    .filter((text): text is string => Boolean(text))
  return parts.join('、') || '未知数据'
}

function extractSnapshot(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('JSON 内容不是有效的备份对象')
  }
  const root = input as Record<string, unknown>
  const nested = root.data
  const snapshot =
    nested && typeof nested === 'object' && !Array.isArray(nested)
      ? (nested as Record<string, unknown>)
      : root

  SNAPSHOT_KEYS.forEach((key) => {
    const value = snapshot[key]
    if (value !== undefined && value !== null && !Array.isArray(value)) {
      throw new Error(`备份字段 ${key} 格式不正确，应为数组`)
    }
  })

  const hasData = SNAPSHOT_KEYS.some((key) => Array.isArray(snapshot[key]))
  if (!hasData) throw new Error('JSON 中未找到账单、分类、账户等备份数据')
  return snapshot
}

async function load(): Promise<void> {
  loading.value = true
  try {
    overview.value = await getDataOverview()
  } catch {
    // 请求层已提示错误
  } finally {
    loading.value = false
  }
}

async function refreshAll(): Promise<void> {
  await Promise.all([load(), dict.loadAll(true).catch(() => undefined)])
}

async function afterDataChanged(): Promise<void> {
  appStore.bumpBills()
  await dict.loadAll(true).catch(() => undefined)
  await load()
}

async function exportAllBills(): Promise<void> {
  if (exportingAll.value) return
  exportingAll.value = true
  try {
    const result = await listBills({ page: 1, size: EXPORT_PAGE_SIZE, sortBy: 'billDate', sortOrder: 'asc' })
    if (result.records.length === 0) {
      ElMessage.warning('还没有账单数据可以导出')
      return
    }
    downloadText(
      buildBillsCsv(result.records),
      `myfinance-bills-全部-${dayjs().format('YYYYMMDD')}.csv`,
    )
    ElMessage.success(`已导出 ${result.records.length} 笔账单`)
  } catch {
    // 请求层已提示错误
  } finally {
    exportingAll.value = false
  }
}

async function exportMonthBills(): Promise<void> {
  if (exportingMonth.value) return
  const month = exportMonth.value
  if (!month) {
    ElMessage.warning('请先选择要导出的月份')
    return
  }
  exportingMonth.value = true
  try {
    const { startDate, endDate } = monthRange(month)
    const result = await listBills({ page: 1, size: EXPORT_PAGE_SIZE, startDate, endDate, sortBy: 'billDate', sortOrder: 'asc' })
    if (result.records.length === 0) {
      ElMessage.warning(`${month} 没有账单数据`)
      return
    }
    downloadText(
      buildBillsCsv(result.records),
      `myfinance-bills-${month}-${dayjs().format('YYYYMMDD')}.csv`,
    )
    ElMessage.success(`已导出 ${month} 的 ${result.records.length} 笔账单`)
  } catch {
    // 请求层已提示错误
  } finally {
    exportingMonth.value = false
  }
}

async function exportJson(): Promise<void> {
  if (exportingJson.value) return
  try {
    await ElMessageBox.confirm(
      '完整备份将包含账户、分类、账单、预算、定期规则、转账与系统配置，文件可用于之后的完整恢复。是否继续导出？',
      '导出完整 JSON 备份',
      { type: 'info', confirmButtonText: '开始导出', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  exportingJson.value = true
  try {
    const snapshot = await exportSnapshot()
    downloadJson(snapshot, `myfinance-backup-${dayjs().format('YYYYMMDDHHmmss')}.json`)
    ElMessage.success('完整备份已导出')
  } catch {
    // 请求层已提示错误
  } finally {
    exportingJson.value = false
  }
}

function pickCsvFile(): void {
  csvInput.value?.click()
}

function pickJsonFile(): void {
  jsonInput.value?.click()
}

async function handleCsvFile(file: File): Promise<void> {
  if (!/\.csv$/i.test(file.name)) {
    ElMessage.error('请选择扩展名为 .csv 的文件')
    return
  }
  parsingCsv.value = true
  try {
    if (dict.categories.length === 0 || dict.accounts.length === 0) {
      await dict.loadAll(true)
    }
    const text = await readFileAsText(file)
    const result = parseCsvForImport(text)
    if (result.rows.length === 0) {
      ElMessage.warning('CSV 中没有可导入的数据行')
      return
    }
    importFileName.value = file.name
    importRows.value = result.rows
    importRecords.value = result.records
    importDialogVisible.value = true
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : 'CSV 解析失败，请检查文件格式')
  } finally {
    parsingCsv.value = false
  }
}

async function handleJsonFile(file: File): Promise<void> {
  if (!/\.json$/i.test(file.name)) {
    ElMessage.error('请选择扩展名为 .json 的备份文件')
    return
  }
  let snapshot: Record<string, unknown>
  try {
    const text = await readFileAsText(file)
    snapshot = extractSnapshot(JSON.parse(text))
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : 'JSON 文件解析失败')
    return
  }

  const summary = summarizeSnapshot(snapshot)
  try {
    await ElMessageBox.confirm(
      `即将使用备份文件「${file.name}」覆盖当前全部数据（${summary}）。此操作会清空并重建现有记录，且无法撤销，建议先创建一次备份。`,
      '确认恢复数据',
      {
        type: 'warning',
        confirmButtonText: '覆盖并恢复',
        cancelButtonText: '取消',
        confirmButtonClass: 'el-button--danger',
      },
    )
  } catch {
    return
  }

  restoringJson.value = true
  try {
    await importSnapshot(snapshot)
    ElMessage.success('数据恢复完成')
    await afterDataChanged()
  } catch {
    // 请求层已提示错误
  } finally {
    restoringJson.value = false
  }
}

async function onCsvChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  await handleCsvFile(file)
}

async function onJsonChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  await handleJsonFile(file)
}

async function confirmImport(): Promise<void> {
  if (importing.value) return
  if (importRecords.value.length === 0) {
    ElMessage.warning('当前没有可导入的有效数据')
    return
  }
  importing.value = true
  let success = 0
  let failed = importFailCount.value
  try {
    for (let start = 0; start < importRecords.value.length; start += IMPORT_BATCH_SIZE) {
      const batch = importRecords.value.slice(start, start + IMPORT_BATCH_SIZE)
      const result = await importBills(batch)
      success += result.success
      failed += result.failed
    }
    importDialogVisible.value = false
    importRows.value = []
    importRecords.value = []
    ElMessage.success(`导入完成：成功 ${success} 笔${failed > 0 ? `，失败 ${failed} 笔` : ''}`)
    await afterDataChanged()
  } catch {
    ElMessage.error('导入中断，请检查数据后重试')
    await afterDataChanged()
  } finally {
    importing.value = false
  }
}

async function handleCreateBackup(): Promise<void> {
  if (creatingBackup.value) return
  creatingBackup.value = true
  try {
    const record = await createBackup(backupRemark.value.trim() || undefined)
    backupRemark.value = ''
    ElMessage.success(`备份已创建：${record.fileName}`)
    await load()
  } catch {
    // 请求层已提示错误
  } finally {
    creatingBackup.value = false
  }
}

async function handleRestoreBackup(record: BackupRecord): Promise<void> {
  try {
    await ElMessageBox.confirm(
      `恢复备份「${record.fileName}」会覆盖当前全部数据，且无法撤销。是否继续？`,
      '恢复备份',
      { type: 'warning', confirmButtonText: '覆盖并恢复', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  restoringId.value = record.id
  try {
    await restoreBackup(record.id)
    ElMessage.success('备份已恢复')
    await afterDataChanged()
  } catch {
    // 请求层已提示错误
  } finally {
    restoringId.value = null
  }
}

async function handleDeleteBackup(record: BackupRecord): Promise<void> {
  try {
    await ElMessageBox.confirm(
      `确定删除备份「${record.fileName}」吗？删除后不可找回。`,
      '删除备份',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  deletingId.value = record.id
  try {
    await deleteBackup(record.id)
    ElMessage.success('备份已删除')
    await load()
  } catch {
    // 请求层已提示错误
  } finally {
    deletingId.value = null
  }
}

onMounted(() => {
  void load()
  void dict.loadAll().catch(() => undefined)
})
</script>

<template>
  <div class="data-page">
    <PageHeader title="数据管理" desc="导出账单、备份与恢复数据，让每一份记录都安全可控">
      <template #actions>
        <el-button :loading="loading" @click="refreshAll">
          <el-icon><Refresh /></el-icon>
          <span>刷新</span>
        </el-button>
      </template>
    </PageHeader>

    <el-alert
      class="safety-alert"
      type="warning"
      show-icon
      :closable="false"
      title="导入与恢复前请先备份，操作不可撤销"
      description="JSON 恢复与备份恢复会覆盖当前全部数据，CSV 导入会追加账单记录，执行前请确认文件内容。"
    />

    <el-card class="overview-card" shadow="never">
      <template #header>
        <div class="card-head">
          <div>
            <div class="card-head__title">数据概览</div>
            <div class="card-head__sub">当前数据库中的记录数量与存储情况</div>
          </div>
        </div>
      </template>

      <div v-loading="loading" class="count-grid">
        <div v-for="item in countCards" :key="item.label" class="count-tile">
          <span
            class="count-tile__icon"
            :style="{ color: item.color, background: hexToRgba(item.color) }"
          >
            <el-icon :size="17"><component :is="item.icon" /></el-icon>
          </span>
          <div class="count-tile__body">
            <div class="count-tile__value money">{{ item.value }}</div>
            <div class="count-tile__label">{{ item.label }}</div>
          </div>
        </div>
      </div>

      <div class="overview-meta">
        <div class="overview-meta__item">
          <span class="overview-meta__label">最近备份时间</span>
          <span class="overview-meta__value">{{ lastBackupText }}</span>
        </div>
        <span class="overview-meta__divider" />
        <div class="overview-meta__item">
          <span class="overview-meta__label">数据库大小</span>
          <span class="overview-meta__value">{{ dbSizeText }}</span>
        </div>
        <span class="overview-meta__divider" />
        <div class="overview-meta__item">
          <span class="overview-meta__label">备份数量</span>
          <span class="overview-meta__value">{{ backups.length }} 份</span>
        </div>
      </div>
    </el-card>

    <div class="action-grid">
      <el-card class="action-card" shadow="never">
        <template #header>
          <div class="card-head">
            <div>
              <div class="card-head__title">导出数据</div>
              <div class="card-head__sub">导出账单表格，或生成可完整恢复的 JSON 备份</div>
            </div>
          </div>
        </template>

        <div class="action-list">
          <div class="action-item">
            <span class="action-item__icon is-blue"><el-icon><Download /></el-icon></span>
            <div class="action-item__main">
              <div class="action-item__title">导出全部账单</div>
              <div class="action-item__desc">
                CSV 格式，包含日期、类型、金额、分类、账户与备注，可直接用 Excel 打开
              </div>
            </div>
            <el-button type="primary" plain :loading="exportingAll" @click="exportAllBills">
              导出 CSV
            </el-button>
          </div>

          <div class="action-item">
            <span class="action-item__icon is-violet"><el-icon><Calendar /></el-icon></span>
            <div class="action-item__main">
              <div class="action-item__title">按月份导出账单</div>
              <div class="action-item__desc">选择月份，只导出该月产生的账单记录</div>
            </div>
            <div class="action-item__control">
              <el-date-picker
                v-model="exportMonth"
                type="month"
                value-format="YYYY-MM"
                :clearable="false"
                :editable="false"
                style="width: 132px"
              />
              <el-button type="primary" plain :loading="exportingMonth" @click="exportMonthBills">
                导出
              </el-button>
            </div>
          </div>

          <div class="action-item">
            <span class="action-item__icon is-green"><el-icon><Files /></el-icon></span>
            <div class="action-item__main">
              <div class="action-item__title">导出完整 JSON 备份</div>
              <div class="action-item__desc">
                包含账户、分类、账单、预算、定期规则、转账与系统配置，可用于完整恢复
              </div>
            </div>
            <el-button type="primary" plain :loading="exportingJson" @click="exportJson">
              导出 JSON
            </el-button>
          </div>
        </div>
      </el-card>

      <el-card class="action-card" shadow="never">
        <template #header>
          <div class="card-head">
            <div>
              <div class="card-head__title">导入数据</div>
              <div class="card-head__sub">从 CSV 批量记账，或用 JSON 备份恢复全部数据</div>
            </div>
          </div>
        </template>

        <div class="action-list">
          <div class="action-item">
            <span class="action-item__icon is-blue"><el-icon><Upload /></el-icon></span>
            <div class="action-item__main">
              <div class="action-item__title">CSV 导入账单</div>
              <div class="action-item__desc">
                导入前可预览数据，分类与账户按名称自动匹配，解析失败的行会被跳过
              </div>
            </div>
            <el-button type="primary" :loading="parsingCsv" @click="pickCsvFile">
              选择 CSV
            </el-button>
          </div>

          <div class="action-item">
            <span class="action-item__icon is-orange"><el-icon><FolderOpened /></el-icon></span>
            <div class="action-item__main">
              <div class="action-item__title">JSON 恢复数据</div>
              <div class="action-item__desc">
                使用完整备份文件覆盖当前数据，恢复前会再次确认，请谨慎操作
              </div>
            </div>
            <el-button type="danger" plain :loading="restoringJson" @click="pickJsonFile">
              选择 JSON
            </el-button>
          </div>

          <div class="action-item action-item--tip">
            <el-icon><InfoFilled /></el-icon>
            <span>CSV 表头需包含「日期、类型、金额、分类、账户」，备注列可选；日期格式为 YYYY-MM-DD。</span>
          </div>
        </div>
      </el-card>
    </div>

    <el-card class="backup-card" shadow="never">
      <template #header>
        <div class="card-head">
          <div>
            <div class="card-head__title">数据备份</div>
            <div class="card-head__sub">备份保存在服务端，恢复时会覆盖当前全部数据</div>
          </div>
          <div class="backup-create">
            <el-input
              v-model="backupRemark"
              placeholder="备份备注（可选）"
              maxlength="50"
              clearable
              class="backup-create__input"
              @keyup.enter="handleCreateBackup"
            />
            <el-button type="primary" :loading="creatingBackup" @click="handleCreateBackup">
              <el-icon><FolderAdd /></el-icon>
              <span>创建备份</span>
            </el-button>
          </div>
        </div>
      </template>

      <el-table v-loading="loading" :data="backups" class="backup-table">
        <el-table-column prop="fileName" label="文件名" min-width="250" show-overflow-tooltip />
        <el-table-column label="大小" width="110">
          <template #default="{ row }">
            <span class="money">{{ formatSize(row.size) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="创建时间" width="180">
          <template #default="{ row }">{{ formatDateTime(row.createTime) }}</template>
        </el-table-column>
        <el-table-column label="备注" min-width="150" show-overflow-tooltip>
          <template #default="{ row }">
            <span v-if="row.remark">{{ row.remark }}</span>
            <span v-else class="text-muted">无备注</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="150" fixed="right">
          <template #default="{ row }">
            <el-button
              link
              type="primary"
              :loading="restoringId === row.id"
              @click="handleRestoreBackup(row)"
            >
              恢复
            </el-button>
            <el-button
              link
              type="danger"
              :loading="deletingId === row.id"
              @click="handleDeleteBackup(row)"
            >
              删除
            </el-button>
          </template>
        </el-table-column>
        <template #empty>
          <el-empty description="暂无备份记录，建议先创建一次备份" :image-size="72" />
        </template>
      </el-table>
    </el-card>

    <input
      ref="csvInput"
      class="file-input"
      type="file"
      accept=".csv,text/csv"
      @change="onCsvChange"
    />
    <input
      ref="jsonInput"
      class="file-input"
      type="file"
      accept=".json,application/json"
      @change="onJsonChange"
    />

    <el-dialog
      v-model="importDialogVisible"
      title="CSV 导入预览"
      width="900px"
      :close-on-click-modal="false"
    >
      <div class="import-summary">
        <div class="import-summary__file">
          <el-icon><Document /></el-icon>
          <span>{{ importFileName }}</span>
        </div>
        <div class="import-summary__stats">
          <el-tag type="success" effect="light">可导入 {{ importOkCount }} 行</el-tag>
          <el-tag v-if="importFailCount > 0" type="danger" effect="light">
            失败 {{ importFailCount }} 行
          </el-tag>
        </div>
      </div>

      <el-alert
        v-if="importFailCount > 0"
        class="import-alert"
        type="warning"
        show-icon
        :closable="false"
        title="存在无法解析的行，确认导入时只写入有效的行"
      />

      <el-table :data="importPreview" size="small" max-height="360" class="preview-table">
        <el-table-column prop="line" label="行号" width="56" />
        <el-table-column prop="date" label="日期" width="100" />
        <el-table-column prop="typeLabel" label="类型" width="64" />
        <el-table-column prop="amount" label="金额" width="96" align="right" />
        <el-table-column prop="category" label="分类" width="96" show-overflow-tooltip />
        <el-table-column prop="account" label="账户" width="108" show-overflow-tooltip />
        <el-table-column prop="remark" label="备注" min-width="100" show-overflow-tooltip />
        <el-table-column label="状态" width="180">
          <template #default="{ row }">
            <span v-if="row.error" class="preview-error">
              <el-icon><CircleClose /></el-icon>
              <span>{{ row.error }}</span>
            </span>
            <span v-else class="preview-ok">
              <el-icon><CircleCheck /></el-icon>
              <span>可导入</span>
            </span>
          </template>
        </el-table-column>
      </el-table>

      <div v-if="importRows.length > 10" class="preview-more">
        仅预览前 10 行，本次共解析 {{ importRows.length }} 行
      </div>

      <template #footer>
        <el-button @click="importDialogVisible = false">取消</el-button>
        <el-button
          type="primary"
          :loading="importing"
          :disabled="importOkCount === 0"
          @click="confirmImport"
        >
          确认导入 {{ importOkCount }} 笔
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped lang="scss">
.data-page {
  max-width: 1440px;
  margin: 0 auto;
}

.safety-alert {
  margin-bottom: 16px;
  border-radius: 12px;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;

  &__title {
    font-size: 15px;
    font-weight: 600;
  }

  &__sub {
    margin-top: 3px;
    font-size: 12px;
    color: var(--mf-text-muted);
  }
}

.overview-card {
  margin-bottom: 16px;

  :deep(.el-card__header) {
    padding: 16px 20px;
  }

  :deep(.el-card__body) {
    padding: 18px 20px;
  }
}

.count-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 12px;
  min-height: 64px;

  @media (max-width: 1200px) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  @include mobile {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.count-tile {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid var(--mf-border);
  background: var(--mf-panel-soft);
  min-width: 0;

  &__icon {
    width: 32px;
    height: 32px;
    border-radius: 9px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  &__body {
    min-width: 0;
  }

  &__value {
    font-size: 20px;
    font-weight: 700;
    line-height: 1.1;
  }

  &__label {
    margin-top: 3px;
    font-size: 12px;
    color: var(--mf-text-secondary);
  }
}

.overview-meta {
  display: flex;
  align-items: center;
  gap: 18px;
  flex-wrap: wrap;
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px dashed var(--mf-border);
  font-size: 13px;

  &__item {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }

  &__label {
    font-size: 12px;
    color: var(--mf-text-muted);
  }

  &__value {
    font-weight: 500;
  }

  &__divider {
    width: 1px;
    height: 14px;
    background: var(--mf-border);
  }

  @include mobile {
    gap: 10px 14px;

    &__divider {
      display: none;
    }
  }
}

.action-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.12fr) minmax(0, 1fr);
  gap: 16px;
  margin-bottom: 16px;
  align-items: start;

  @include tablet {
    grid-template-columns: minmax(0, 1fr);
  }
}

.action-card {
  height: 100%;

  :deep(.el-card__header) {
    padding: 16px 20px;
  }

  :deep(.el-card__body) {
    padding: 4px 20px 16px;
  }
}

.action-list {
  display: flex;
  flex-direction: column;
}

.action-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 15px 0;
  border-bottom: 1px dashed var(--mf-border);

  &:last-child {
    border-bottom: none;
    padding-bottom: 4px;
  }

  &__icon {
    width: 36px;
    height: 36px;
    border-radius: 10px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;

    &.is-blue {
      color: #3b82f6;
      background: rgba(59, 130, 246, 0.12);
    }

    &.is-violet {
      color: #8b5cf6;
      background: rgba(139, 92, 246, 0.12);
    }

    &.is-green {
      color: #10b981;
      background: rgba(16, 185, 129, 0.12);
    }

    &.is-orange {
      color: #f59e0b;
      background: rgba(245, 158, 11, 0.12);
    }
  }

  &__main {
    flex: 1;
    min-width: 0;
  }

  &__title {
    font-size: 14px;
    font-weight: 600;
  }

  &__desc {
    margin-top: 4px;
    font-size: 12px;
    line-height: 1.55;
    color: var(--mf-text-muted);
  }

  &__control {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  &--tip {
    gap: 8px;
    font-size: 12px;
    line-height: 1.6;
    color: var(--mf-text-muted);
    padding-bottom: 8px;
    align-items: flex-start;

    .el-icon {
      margin-top: 2px;
      color: var(--mf-brand);
      flex-shrink: 0;
    }
  }

  @include mobile {
    flex-wrap: wrap;

    &__main {
      flex: 1 1 auto;
    }

    &__control {
      width: 100%;
      justify-content: flex-end;
    }

    > .el-button {
      margin-left: auto;
    }
  }
}

.backup-card {
  :deep(.el-card__header) {
    padding: 16px 20px;
  }

  :deep(.el-card__body) {
    padding: 0 20px 12px;
  }
}

.backup-create {
  display: flex;
  align-items: center;
  gap: 8px;

  &__input {
    width: 200px;
  }

  @include mobile {
    width: 100%;

    &__input {
      width: auto;
      flex: 1;
    }
  }
}

.backup-table {
  :deep(.el-table__empty-block) {
    min-height: 160px;
  }
}

.file-input {
  display: none;
}

.import-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
  font-size: 13px;

  &__file {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    color: var(--mf-text-secondary);

    span {
      @include ellipsis;
    }
  }

  &__stats {
    display: flex;
    align-items: center;
    gap: 8px;
  }
}

.import-alert {
  margin-bottom: 12px;
  border-radius: 10px;
}

.preview-table {
  border-radius: 10px;
  overflow: hidden;
}

.preview-error,
.preview-ok {
  display: inline-flex;
  align-items: flex-start;
  gap: 4px;
  font-size: 12px;
  line-height: 1.4;

  .el-icon {
    margin-top: 1px;
    flex-shrink: 0;
  }
}

.preview-error {
  color: var(--mf-expense);
}

.preview-ok {
  color: var(--mf-income);
}

.preview-more {
  margin-top: 10px;
  font-size: 12px;
  color: var(--mf-text-muted);
  text-align: right;
}
</style>

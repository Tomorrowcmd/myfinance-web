<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import dayjs from 'dayjs'
import { ElMessage } from 'element-plus'
import type { EChartsOption } from 'echarts'
import type { TitleComponentOption } from 'echarts/components'
import { getMonthReport, getYearReport } from '@/api/budget'
import { getCustomReport } from '@/api/statistics'
import type {
  CategoryStatItem,
  CustomReport,
  DailyTrendItem,
  MonthReport,
  YearReport,
} from '@/types'
import {
  currentMonth,
  formatMoney,
  formatMonthLabel,
  formatPercent,
  parseMonth,
} from '@/utils/format'
import { areaGradient, donutSeries, moneyAxisLabel, moneyTooltip, pieTooltip } from '@/utils/chart'
import PageHeader from '@/components/PageHeader.vue'
import StatCard from '@/components/StatCard.vue'
import ChartPanel from '@/components/ChartPanel.vue'
import CategoryIcon from '@/components/CategoryIcon.vue'

interface ReportStatCard {
  title: string
  value: number | string
  icon: string
  color: string
  prefix?: string
  trend?: number | null
  trendGoodWhenUp?: boolean
  hint?: string
}

type QuickKey = 'last7' | 'last30' | 'month' | 'year'

const INCOME_COLOR = '#10b981'
const EXPENSE_COLOR = '#ef4444'
const BALANCE_COLOR = '#3b82f6'

const activeTab = ref('month')
const month = ref(currentMonth())
const year = ref(String(dayjs().year()))
const customRange = ref<string[]>([
  dayjs().subtract(29, 'day').format('YYYY-MM-DD'),
  dayjs().format('YYYY-MM-DD'),
])

const quickPresets: { key: QuickKey; label: string }[] = [
  { key: 'last7', label: '最近 7 天' },
  { key: 'last30', label: '最近 30 天' },
  { key: 'month', label: '本月' },
  { key: 'year', label: '今年' },
]

const monthReport = ref<MonthReport | null>(null)
const monthLoading = ref(false)
const monthError = ref(false)
const monthLoaded = ref(false)

const yearReport = ref<YearReport | null>(null)
const yearLoading = ref(false)
const yearError = ref(false)
const yearLoaded = ref(false)

const customReport = ref<CustomReport | null>(null)
const customLoading = ref(false)
const customError = ref(false)
const customLoaded = ref(false)

const emptyMonthReport: MonthReport = {
  year: 0,
  month: 0,
  income: 0,
  expense: 0,
  balance: 0,
  savingRate: 0,
  billCount: 0,
  incomeChange: 0,
  expenseChange: 0,
  dailyTrend: [],
  expenseCategories: [],
  incomeCategories: [],
  weekdayExpense: [],
}

const emptyYearReport: YearReport = {
  year: 0,
  income: 0,
  expense: 0,
  balance: 0,
  savingRate: 0,
  billCount: 0,
  months: [],
  expenseCategories: [],
  incomeCategories: [],
  expenseRanking: [],
}

const emptyCustomReport: CustomReport = {
  startDate: '',
  endDate: '',
  income: 0,
  expense: 0,
  balance: 0,
  billCount: 0,
  byCategory: [],
  byAccount: [],
  dailyTrend: [],
}

const monthSummary = computed<MonthReport>(() => monthReport.value ?? emptyMonthReport)
const yearSummary = computed<YearReport>(() => yearReport.value ?? emptyYearReport)
const customSummary = computed<CustomReport>(() => customReport.value ?? emptyCustomReport)
const monthLabel = computed(() => formatMonthLabel(month.value))

const customDays = computed(() => {
  const startDate = customSummary.value.startDate || customRange.value[0]
  const endDate = customSummary.value.endDate || customRange.value[1]
  if (!startDate || !endDate) return 0
  return Math.max(dayjs(endDate).diff(dayjs(startDate), 'day') + 1, 1)
})

const customRangeLabel = computed(() => {
  const report = customReport.value
  if (report?.startDate && report.endDate) return `${report.startDate} 至 ${report.endDate}`
  const startDate = customRange.value[0]
  const endDate = customRange.value[1]
  return startDate && endDate ? `${startDate} 至 ${endDate}` : '请选择统计区间'
})

const pageDesc = computed(() => {
  if (activeTab.value === 'year') return `${year.value} 年度收支复盘，看清全年消费结构`
  if (activeTab.value === 'custom') return '自定义起止日期，查询任意时间段内的收支情况'
  return `${monthLabel.value}收支结构分析，按月复盘消费`
})

const monthStatCards = computed<ReportStatCard[]>(() => [
  {
    title: '本月收入',
    value: monthSummary.value.income,
    icon: 'TrendCharts',
    color: INCOME_COLOR,
    trend: monthSummary.value.incomeChange,
    trendGoodWhenUp: true,
    hint: `共 ${monthSummary.value.billCount} 笔账单`,
  },
  {
    title: '本月支出',
    value: monthSummary.value.expense,
    icon: 'ShoppingCart',
    color: EXPENSE_COLOR,
    trend: monthSummary.value.expenseChange,
    trendGoodWhenUp: false,
    hint: `共 ${monthSummary.value.billCount} 笔账单`,
  },
  {
    title: '本月结余',
    value: monthSummary.value.balance,
    icon: 'Money',
    color: BALANCE_COLOR,
    hint: '收入 - 支出',
  },
  {
    title: '本月储蓄率',
    value: formatPercent(monthSummary.value.savingRate),
    icon: 'PieChart',
    color: '#8b5cf6',
    prefix: '',
    hint: `结余 ¥${formatMoney(monthSummary.value.balance)}`,
  },
])

const yearStatCards = computed<ReportStatCard[]>(() => [
  {
    title: '全年收入',
    value: yearSummary.value.income,
    icon: 'TrendCharts',
    color: INCOME_COLOR,
    hint: `共 ${yearSummary.value.billCount} 笔账单`,
  },
  {
    title: '全年支出',
    value: yearSummary.value.expense,
    icon: 'ShoppingCart',
    color: EXPENSE_COLOR,
    hint: `月均 ¥${formatMoney(yearSummary.value.expense / 12)}`,
  },
  {
    title: '全年结余',
    value: yearSummary.value.balance,
    icon: 'Money',
    color: BALANCE_COLOR,
    hint: `月均 ¥${formatMoney(yearSummary.value.balance / 12)}`,
  },
  {
    title: '全年储蓄率',
    value: formatPercent(yearSummary.value.savingRate),
    icon: 'PieChart',
    color: '#8b5cf6',
    prefix: '',
    hint: `结余 ¥${formatMoney(yearSummary.value.balance)}`,
  },
])

const customStatCards = computed<ReportStatCard[]>(() => [
  {
    title: '区间收入',
    value: customSummary.value.income,
    icon: 'TrendCharts',
    color: INCOME_COLOR,
    hint: `共 ${customSummary.value.billCount} 笔账单`,
  },
  {
    title: '区间支出',
    value: customSummary.value.expense,
    icon: 'ShoppingCart',
    color: EXPENSE_COLOR,
    hint: `日均 ¥${formatMoney(customSummary.value.expense / Math.max(customDays.value, 1))}`,
  },
  {
    title: '区间结余',
    value: customSummary.value.balance,
    icon: 'Money',
    color: BALANCE_COLOR,
    hint: `日均 ¥${formatMoney(customSummary.value.balance / Math.max(customDays.value, 1))}`,
  },
  {
    title: '账单笔数',
    value: String(customSummary.value.billCount),
    icon: 'Tickets',
    color: '#8b5cf6',
    prefix: '',
    hint: `统计 ${customDays.value} 天`,
  },
])

const monthRanking = computed(() =>
  [...monthSummary.value.expenseCategories].sort((a, b) => b.amount - a.amount),
)
const yearRanking = computed(() =>
  [...yearSummary.value.expenseRanking].sort((a, b) => b.amount - a.amount),
)

async function loadMonth(): Promise<void> {
  const parsed = parseMonth(month.value)
  monthLoading.value = true
  monthError.value = false
  try {
    monthReport.value = await getMonthReport({ year: parsed.year, month: parsed.month })
    monthLoaded.value = true
  } catch {
    monthReport.value = null
    monthLoaded.value = false
    monthError.value = true
  } finally {
    monthLoading.value = false
  }
}

async function loadYear(): Promise<void> {
  const yearValue = Number(year.value) || dayjs().year()
  yearLoading.value = true
  yearError.value = false
  try {
    yearReport.value = await getYearReport({ year: yearValue })
    yearLoaded.value = true
  } catch {
    yearReport.value = null
    yearLoaded.value = false
    yearError.value = true
  } finally {
    yearLoading.value = false
  }
}

async function loadCustom(): Promise<void> {
  const startDate = customRange.value[0]
  const endDate = customRange.value[1]
  if (!startDate || !endDate) {
    ElMessage.warning('请选择统计的起止日期')
    return
  }
  customLoading.value = true
  customError.value = false
  try {
    customReport.value = await getCustomReport({ startDate, endDate })
    customLoaded.value = true
  } catch {
    customReport.value = null
    customLoaded.value = false
    customError.value = true
  } finally {
    customLoading.value = false
  }
}

function ensureLoaded(tab: string): void {
  if (tab === 'month' && !monthLoaded.value && !monthLoading.value) void loadMonth()
  else if (tab === 'year' && !yearLoaded.value && !yearLoading.value) void loadYear()
  else if (tab === 'custom' && !customLoaded.value && !customLoading.value) void loadCustom()
}

function rangeOf(key: QuickKey): [string, string] {
  const now = dayjs()
  if (key === 'last7') {
    return [now.subtract(6, 'day').format('YYYY-MM-DD'), now.format('YYYY-MM-DD')]
  }
  if (key === 'last30') {
    return [now.subtract(29, 'day').format('YYYY-MM-DD'), now.format('YYYY-MM-DD')]
  }
  if (key === 'month') {
    return [now.startOf('month').format('YYYY-MM-DD'), now.format('YYYY-MM-DD')]
  }
  return [now.startOf('year').format('YYYY-MM-DD'), now.format('YYYY-MM-DD')]
}

const activeQuick = computed<QuickKey | ''>(() => {
  const startDate = customRange.value[0]
  const endDate = customRange.value[1]
  if (!startDate || !endDate) return ''
  const matched = quickPresets.find((preset) => {
    const [start, end] = rangeOf(preset.key)
    return start === startDate && end === endDate
  })
  return matched?.key ?? ''
})

function applyPreset(key: QuickKey): void {
  customRange.value = [...rangeOf(key)]
  void loadCustom()
}

function emptyTitle(text: string): TitleComponentOption {
  return {
    text,
    left: 'center',
    top: 'middle',
    textStyle: { color: '#9ca3af', fontSize: 13, fontWeight: 'normal' },
  }
}

function donutTitle(total: number, label: string): TitleComponentOption {
  return {
    text: `¥${formatMoney(total)}`,
    subtext: label,
    left: 'center',
    top: '45%',
    itemGap: 2,
    textStyle: { fontSize: 16, fontWeight: 600 },
    subtextStyle: { color: '#9ca3af', fontSize: 11 },
  }
}

function buildDailyOption(
  trend: DailyTrendItem[],
  hasData: boolean,
  emptyText: string,
): EChartsOption {
  const option: EChartsOption = {
    tooltip: { trigger: 'axis', formatter: (params: unknown) => moneyTooltip(params as never) },
    legend: { top: 0, right: 0, itemWidth: 10, itemHeight: 10, icon: 'circle' },
    grid: { left: 4, right: 10, top: 36, bottom: 0, containLabel: true },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: trend.map((item) => item.label),
      axisLabel: { interval: 'auto' },
    },
    yAxis: { type: 'value', axisLabel: { formatter: moneyAxisLabel } },
    series: [
      {
        name: '收入',
        type: 'line',
        smooth: true,
        showSymbol: false,
        data: trend.map((item) => item.income),
        lineStyle: { width: 2.4, color: INCOME_COLOR },
        itemStyle: { color: INCOME_COLOR },
        areaStyle: { color: areaGradient(INCOME_COLOR) },
      },
      {
        name: '支出',
        type: 'line',
        smooth: true,
        showSymbol: false,
        data: trend.map((item) => item.expense),
        lineStyle: { width: 2.4, color: EXPENSE_COLOR },
        itemStyle: { color: EXPENSE_COLOR },
        areaStyle: { color: areaGradient(EXPENSE_COLOR) },
      },
    ],
  }
  if (!hasData) option.title = emptyTitle(emptyText)
  return option
}

function buildCategoryDonut(
  items: CategoryStatItem[],
  total: number,
  name: string,
  totalLabel: string,
  emptyText: string,
): EChartsOption {
  const option: EChartsOption = {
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
        name,
        items.map((item) => ({
          name: item.categoryName,
          value: item.amount,
          itemStyle: { color: item.color || '#5B8FF9' },
        })),
      ),
    ],
  }
  option.title = items.length ? donutTitle(total, totalLabel) : emptyTitle(emptyText)
  return option
}

function buildMonthlyOption(months: YearReport['months'], hasData: boolean): EChartsOption {
  const option: EChartsOption = {
    tooltip: { trigger: 'axis', formatter: (params: unknown) => moneyTooltip(params as never) },
    legend: { top: 0, right: 0, itemWidth: 10, itemHeight: 10, icon: 'circle' },
    grid: { left: 4, right: 10, top: 36, bottom: 0, containLabel: true },
    xAxis: { type: 'category', data: months.map((item) => item.label) },
    yAxis: { type: 'value', axisLabel: { formatter: moneyAxisLabel } },
    series: [
      {
        name: '收入',
        type: 'bar',
        barMaxWidth: 14,
        itemStyle: { color: INCOME_COLOR, borderRadius: [4, 4, 0, 0] },
        data: months.map((item) => item.income),
      },
      {
        name: '支出',
        type: 'bar',
        barMaxWidth: 14,
        itemStyle: { color: EXPENSE_COLOR, borderRadius: [4, 4, 0, 0] },
        data: months.map((item) => item.expense),
      },
      {
        name: '结余',
        type: 'line',
        smooth: true,
        showSymbol: false,
        lineStyle: { width: 2, color: BALANCE_COLOR },
        itemStyle: { color: BALANCE_COLOR },
        data: months.map((item) => item.balance),
      },
    ],
  }
  if (!hasData) option.title = emptyTitle('该年度暂无收支数据')
  return option
}

const monthDailyOption = computed<EChartsOption>(() =>
  buildDailyOption(monthSummary.value.dailyTrend, monthSummary.value.billCount > 0, '本月暂无收支数据'),
)

const monthExpenseOption = computed<EChartsOption>(() =>
  buildCategoryDonut(
    monthSummary.value.expenseCategories,
    monthSummary.value.expense,
    '支出分类',
    '支出合计',
    '本月暂无支出',
  ),
)

const monthIncomeOption = computed<EChartsOption>(() =>
  buildCategoryDonut(
    monthSummary.value.incomeCategories,
    monthSummary.value.income,
    '收入分类',
    '收入合计',
    '本月暂无收入',
  ),
)

const weekdayOption = computed<EChartsOption>(() => {
  const items = monthSummary.value.weekdayExpense
  const option: EChartsOption = {
    tooltip: { trigger: 'axis', formatter: (params: unknown) => moneyTooltip(params as never) },
    grid: { left: 4, right: 10, top: 24, bottom: 0, containLabel: true },
    xAxis: { type: 'category', data: items.map((item) => item.label) },
    yAxis: { type: 'value', axisLabel: { formatter: moneyAxisLabel } },
    series: [
      {
        name: '支出',
        type: 'bar',
        barMaxWidth: 26,
        itemStyle: { color: EXPENSE_COLOR, borderRadius: [6, 6, 0, 0] },
        data: items.map((item) => item.amount),
      },
    ],
  }
  if (monthSummary.value.expense <= 0) option.title = emptyTitle('本月暂无支出数据')
  return option
})

const yearMonthlyOption = computed<EChartsOption>(() =>
  buildMonthlyOption(yearSummary.value.months, yearSummary.value.billCount > 0),
)

const yearExpenseOption = computed<EChartsOption>(() =>
  buildCategoryDonut(
    yearSummary.value.expenseCategories,
    yearSummary.value.expense,
    '支出分类',
    '支出合计',
    '该年度暂无支出',
  ),
)

const yearIncomeOption = computed<EChartsOption>(() =>
  buildCategoryDonut(
    yearSummary.value.incomeCategories,
    yearSummary.value.income,
    '收入分类',
    '收入合计',
    '该年度暂无收入',
  ),
)

const customDailyOption = computed<EChartsOption>(() =>
  buildDailyOption(
    customSummary.value.dailyTrend,
    customSummary.value.billCount > 0,
    '所选区间内暂无收支数据',
  ),
)

onMounted(() => {
  void loadMonth()
})

watch(activeTab, (tab) => {
  ensureLoaded(tab)
})

watch(month, () => {
  if (activeTab.value === 'month') void loadMonth()
})

watch(year, () => {
  if (activeTab.value === 'year') void loadYear()
})
</script>

<template>
  <div class="reports">
    <PageHeader title="财务统计" :desc="pageDesc">
      <template #actions>
        <template v-if="activeTab === 'month'">
          <el-date-picker
            v-model="month"
            type="month"
            value-format="YYYY-MM"
            :clearable="false"
            :editable="false"
            style="width: 140px"
          />
          <el-button :loading="monthLoading" @click="loadMonth">
            <el-icon><Refresh /></el-icon>
            <span>刷新</span>
          </el-button>
        </template>

        <template v-else-if="activeTab === 'year'">
          <el-date-picker
            v-model="year"
            type="year"
            value-format="YYYY"
            :clearable="false"
            :editable="false"
            style="width: 120px"
          />
          <el-button :loading="yearLoading" @click="loadYear">
            <el-icon><Refresh /></el-icon>
            <span>刷新</span>
          </el-button>
        </template>

        <template v-else>
          <el-date-picker
            v-model="customRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            range-separator="至"
            start-placeholder="开始日期"
            end-placeholder="结束日期"
            :clearable="false"
            :editable="false"
            unlink-panels
            style="width: 280px"
          />
          <el-button type="primary" :loading="customLoading" @click="loadCustom">
            <el-icon><Search /></el-icon>
            <span>查询</span>
          </el-button>
        </template>
      </template>
    </PageHeader>

    <el-tabs v-model="activeTab" class="report-tabs">
      <el-tab-pane label="月度报表" name="month" />
      <el-tab-pane label="年度报表" name="year" />
      <el-tab-pane label="自定义统计" name="custom" />
    </el-tabs>

    <section v-if="activeTab === 'month'" class="report-tab">
      <el-card v-if="monthError" shadow="never" class="error-card">
        <el-empty description="月度报表加载失败，请稍后重试" :image-size="76">
          <el-button type="primary" @click="loadMonth">重新加载</el-button>
        </el-empty>
      </el-card>

      <template v-else>
        <div class="stat-grid">
          <StatCard
            v-for="card in monthStatCards"
            :key="card.title"
            :title="card.title"
            :value="card.value"
            :icon="card.icon"
            :color="card.color"
            :prefix="card.prefix ?? '¥'"
            :trend="card.trend ?? null"
            :trend-good-when-up="card.trendGoodWhenUp ?? true"
            :hint="card.hint ?? ''"
            :loading="monthLoading"
          />
        </div>

        <div class="report-sections">
          <ChartPanel
            title="每日收支趋势"
            :subtitle="`${monthLabel} · 共 ${monthSummary.billCount} 笔账单`"
            :option="monthDailyOption"
            :loading="monthLoading"
            height="300px"
          />

          <div class="chart-grid">
            <ChartPanel
              title="支出分类占比"
              subtitle="看清钱都花在了哪些分类"
              :option="monthExpenseOption"
              :loading="monthLoading"
              height="300px"
            />
            <ChartPanel
              title="收入分类占比"
              subtitle="收入来源结构"
              :option="monthIncomeOption"
              :loading="monthLoading"
              height="300px"
            />
          </div>

          <div class="chart-grid">
            <ChartPanel
              title="星期消费分布"
              subtitle="一周中哪一天最容易花钱"
              :option="weekdayOption"
              :loading="monthLoading"
              height="300px"
            />

            <el-card class="ranking-card" shadow="never">
              <template #header>
                <div class="card-head">
                  <div>
                    <div class="card-head__title">月度消费排行榜</div>
                    <div class="card-head__sub">按支出金额降序排列</div>
                  </div>
                  <el-tag v-if="monthRanking.length" size="small" type="info" effect="plain">
                    TOP {{ monthRanking.length }}
                  </el-tag>
                </div>
              </template>

              <el-table
                v-loading="monthLoading"
                :data="monthRanking"
                size="small"
                max-height="300"
                :show-overflow-tooltip="true"
              >
                <el-table-column label="排名" width="58" align="center">
                  <template #default="{ $index }">
                    <span class="rank-index" :class="`is-${$index + 1}`">{{ $index + 1 }}</span>
                  </template>
                </el-table-column>
                <el-table-column label="分类" min-width="130">
                  <template #default="{ row }">
                    <div class="rank-category">
                      <CategoryIcon size="small" :icon="row.icon" :color="row.color" />
                      <span>{{ row.categoryName }}</span>
                    </div>
                  </template>
                </el-table-column>
                <el-table-column label="笔数" width="70" align="right">
                  <template #default="{ row }">
                    <span class="text-secondary">{{ row.count }} 笔</span>
                  </template>
                </el-table-column>
                <el-table-column label="金额" width="112" align="right">
                  <template #default="{ row }">
                    <span class="money">¥{{ formatMoney(row.amount) }}</span>
                  </template>
                </el-table-column>
                <el-table-column label="占比" min-width="128">
                  <template #default="{ row }">
                    <div class="percent-cell">
                      <el-progress
                        :percentage="Math.min(Math.round(row.percent * 100), 100)"
                        :stroke-width="6"
                        :show-text="false"
                        :color="row.color || '#5B8FF9'"
                      />
                      <span class="percent-cell__text">{{ formatPercent(row.percent) }}</span>
                    </div>
                  </template>
                </el-table-column>
                <template #empty>
                  <el-empty description="本月暂无支出记录" :image-size="60" />
                </template>
              </el-table>
            </el-card>
          </div>
        </div>
      </template>
    </section>

    <section v-else-if="activeTab === 'year'" class="report-tab">
      <el-card v-if="yearError" shadow="never" class="error-card">
        <el-empty description="年度报表加载失败，请稍后重试" :image-size="76">
          <el-button type="primary" @click="loadYear">重新加载</el-button>
        </el-empty>
      </el-card>

      <template v-else>
        <div class="stat-grid">
          <StatCard
            v-for="card in yearStatCards"
            :key="card.title"
            :title="card.title"
            :value="card.value"
            :icon="card.icon"
            :color="card.color"
            :prefix="card.prefix ?? '¥'"
            :trend="card.trend ?? null"
            :trend-good-when-up="card.trendGoodWhenUp ?? true"
            :hint="card.hint ?? ''"
            :loading="yearLoading"
          />
        </div>

        <div class="report-sections">
          <ChartPanel
            title="12 个月收支对比"
            :subtitle="`${year} 年各月收入、支出与结余变化`"
            :option="yearMonthlyOption"
            :loading="yearLoading"
            height="320px"
          />

          <div class="chart-grid">
            <ChartPanel
              title="年度支出分类"
              subtitle="全年支出结构"
              :option="yearExpenseOption"
              :loading="yearLoading"
              height="300px"
            />
            <ChartPanel
              title="年度收入分类"
              subtitle="全年收入来源"
              :option="yearIncomeOption"
              :loading="yearLoading"
              height="300px"
            />
          </div>

          <el-card class="ranking-card" shadow="never">
            <template #header>
              <div class="card-head">
                <div>
                  <div class="card-head__title">年度消费排行榜</div>
                  <div class="card-head__sub">全年支出金额 TOP {{ Math.min(yearRanking.length, 10) }}</div>
                </div>
                <el-tag v-if="yearSummary.billCount" size="small" type="info" effect="plain">
                  共 {{ yearSummary.billCount }} 笔账单
                </el-tag>
              </div>
            </template>

            <el-table
              v-loading="yearLoading"
              :data="yearRanking"
              size="small"
              :show-overflow-tooltip="true"
            >
              <el-table-column label="排名" width="64" align="center">
                <template #default="{ $index }">
                  <span class="rank-index" :class="`is-${$index + 1}`">{{ $index + 1 }}</span>
                </template>
              </el-table-column>
              <el-table-column label="分类" min-width="180">
                <template #default="{ row }">
                  <div class="rank-category">
                    <CategoryIcon size="small" :icon="row.icon" :color="row.color" />
                    <span>{{ row.categoryName }}</span>
                  </div>
                </template>
              </el-table-column>
              <el-table-column label="金额" width="140" align="right">
                <template #default="{ row }">
                  <span class="money">¥{{ formatMoney(row.amount) }}</span>
                </template>
              </el-table-column>
              <el-table-column label="占比" min-width="220">
                <template #default="{ row }">
                  <div class="percent-cell">
                    <el-progress
                      :percentage="Math.min(Math.round(row.percent * 100), 100)"
                      :stroke-width="7"
                      :show-text="false"
                      :color="row.color || '#5B8FF9'"
                    />
                    <span class="percent-cell__text">{{ formatPercent(row.percent) }}</span>
                  </div>
                </template>
              </el-table-column>
              <template #empty>
                <el-empty description="该年度暂无支出记录" :image-size="60" />
              </template>
            </el-table>
          </el-card>
        </div>
      </template>
    </section>

    <section v-else class="report-tab">
      <el-card v-if="customError" shadow="never" class="error-card">
        <el-empty description="区间统计加载失败，请稍后重试" :image-size="76">
          <el-button type="primary" @click="loadCustom">重新加载</el-button>
        </el-empty>
      </el-card>

      <template v-else>
        <div class="stat-grid">
          <StatCard
            v-for="card in customStatCards"
            :key="card.title"
            :title="card.title"
            :value="card.value"
            :icon="card.icon"
            :color="card.color"
            :prefix="card.prefix ?? '¥'"
            :trend="card.trend ?? null"
            :trend-good-when-up="card.trendGoodWhenUp ?? true"
            :hint="card.hint ?? ''"
            :loading="customLoading"
          />
        </div>

        <div class="quick-bar">
          <span class="quick-bar__label">快捷区间</span>
          <el-button
            v-for="preset in quickPresets"
            :key="preset.key"
            size="small"
            :type="activeQuick === preset.key ? 'primary' : 'default'"
            :plain="activeQuick !== preset.key"
            @click="applyPreset(preset.key)"
          >
            {{ preset.label }}
          </el-button>
          <span class="quick-bar__hint">{{ customRangeLabel }} · 共 {{ customDays }} 天</span>
        </div>

        <div class="report-sections">
          <ChartPanel
            title="每日收支趋势"
            :subtitle="customRangeLabel"
            :option="customDailyOption"
            :loading="customLoading"
            height="300px"
          />

          <div class="chart-grid">
            <el-card class="table-card" shadow="never">
              <template #header>
                <div class="card-head">
                  <div>
                    <div class="card-head__title">按分类统计</div>
                    <div class="card-head__sub">区间内各支出分类的金额与占比</div>
                  </div>
                  <el-tag v-if="customSummary.byCategory.length" size="small" type="info" effect="plain">
                    {{ customSummary.byCategory.length }} 个分类
                  </el-tag>
                </div>
              </template>

              <el-table
                v-loading="customLoading"
                :data="customSummary.byCategory"
                size="small"
                :show-overflow-tooltip="true"
              >
                <el-table-column label="分类" min-width="130">
                  <template #default="{ row }">
                    <div class="rank-category">
                      <CategoryIcon size="small" :icon="row.icon" :color="row.color" />
                      <span>{{ row.categoryName }}</span>
                    </div>
                  </template>
                </el-table-column>
                <el-table-column label="金额" width="110" align="right">
                  <template #default="{ row }">
                    <span class="money">¥{{ formatMoney(row.amount) }}</span>
                  </template>
                </el-table-column>
                <el-table-column label="笔数" width="70" align="right">
                  <template #default="{ row }">
                    <span class="text-secondary">{{ row.count }} 笔</span>
                  </template>
                </el-table-column>
                <el-table-column label="占比" min-width="140">
                  <template #default="{ row }">
                    <div class="percent-cell">
                      <el-progress
                        :percentage="Math.min(Math.round(row.percent * 100), 100)"
                        :stroke-width="6"
                        :show-text="false"
                        :color="row.color || '#5B8FF9'"
                      />
                      <span class="percent-cell__text">{{ formatPercent(row.percent) }}</span>
                    </div>
                  </template>
                </el-table-column>
                <template #empty>
                  <el-empty description="区间内暂无支出记录" :image-size="60" />
                </template>
              </el-table>
            </el-card>

            <el-card class="table-card" shadow="never">
              <template #header>
                <div class="card-head">
                  <div>
                    <div class="card-head__title">按账户统计</div>
                    <div class="card-head__sub">区间内各账户的收入、支出与占比</div>
                  </div>
                  <el-tag v-if="customSummary.byAccount.length" size="small" type="info" effect="plain">
                    {{ customSummary.byAccount.length }} 个账户
                  </el-tag>
                </div>
              </template>

              <el-table
                v-loading="customLoading"
                :data="customSummary.byAccount"
                size="small"
                :show-overflow-tooltip="true"
              >
                <el-table-column label="账户" min-width="120">
                  <template #default="{ row }">
                    <div class="account-cell">
                      <span class="account-dot" :style="{ background: row.color || '#5B8FF9' }"></span>
                      <span>{{ row.accountName }}</span>
                    </div>
                  </template>
                </el-table-column>
                <el-table-column label="收入" width="98" align="right">
                  <template #default="{ row }">
                    <span class="money text-income">
                      {{ row.income > 0 ? '+' : '' }}{{ formatMoney(row.income) }}
                    </span>
                  </template>
                </el-table-column>
                <el-table-column label="支出" width="98" align="right">
                  <template #default="{ row }">
                    <span class="money text-expense">
                      {{ row.expense > 0 ? '-' : '' }}{{ formatMoney(row.expense) }}
                    </span>
                  </template>
                </el-table-column>
                <el-table-column label="笔数" width="68" align="right">
                  <template #default="{ row }">
                    <span class="text-secondary">{{ row.count }} 笔</span>
                  </template>
                </el-table-column>
                <el-table-column label="占比" min-width="120">
                  <template #default="{ row }">
                    <div class="percent-cell">
                      <el-progress
                        :percentage="Math.min(Math.round(row.percent * 100), 100)"
                        :stroke-width="6"
                        :show-text="false"
                        :color="row.color || '#5B8FF9'"
                      />
                      <span class="percent-cell__text">{{ formatPercent(row.percent) }}</span>
                    </div>
                  </template>
                </el-table-column>
                <template #empty>
                  <el-empty description="区间内暂无账户收支记录" :image-size="60" />
                </template>
              </el-table>
            </el-card>
          </div>
        </div>
      </template>
    </section>
  </div>
</template>

<style scoped lang="scss">
.reports {
  max-width: 1560px;
  margin: 0 auto;
}

.report-tabs {
  :deep(.el-tabs__header) {
    margin-bottom: 16px;
  }
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;

  @include tablet {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @media (max-width: 520px) {
    grid-template-columns: minmax(0, 1fr);
  }
}

.report-sections {
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin-top: 16px;
}

.chart-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;

  @include tablet {
    grid-template-columns: minmax(0, 1fr);
  }
}

.error-card {
  min-height: 280px;
  display: flex;
  align-items: center;
  justify-content: center;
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
    margin-top: 3px;
    font-size: 12px;
    color: var(--mf-text-muted);
  }
}

.ranking-card,
.table-card {
  :deep(.el-card__header) {
    padding: 16px 20px;
  }

  :deep(.el-card__body) {
    padding: 4px 12px 14px;
  }
}

.rank-category {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.rank-index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 700;
  color: var(--mf-text-muted);
  background: var(--mf-panel-soft);

  &.is-1 {
    color: #b45309;
    background: rgba(245, 158, 11, 0.18);
  }

  &.is-2 {
    color: #64748b;
    background: rgba(148, 163, 184, 0.22);
  }

  &.is-3 {
    color: #b45309;
    background: rgba(217, 119, 6, 0.16);
  }
}

.percent-cell {
  display: flex;
  align-items: center;
  gap: 8px;

  :deep(.el-progress) {
    flex: 1;
    min-width: 56px;
  }

  &__text {
    flex-shrink: 0;
    width: 44px;
    text-align: right;
    font-size: 12px;
    color: var(--mf-text-muted);
    font-variant-numeric: tabular-nums;
  }
}

.account-cell {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.account-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.quick-bar {
  @include card;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
  padding: 12px 16px;

  &__label {
    font-size: 13px;
    font-weight: 500;
    color: var(--mf-text-secondary);
    margin-right: 2px;
  }

  &__hint {
    margin-left: auto;
    font-size: 12px;
    color: var(--mf-text-muted);

    @include mobile {
      margin-left: 0;
      width: 100%;
    }
  }
}
</style>

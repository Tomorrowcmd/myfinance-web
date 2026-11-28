<script setup lang="ts">
/**
 * 首页总览页
 *
 * 职责：展示指定月份的收支全貌——顶部统计卡片、每日收支趋势、月度收支对比、
 * 最近账单、本月预算（含日均可用/剩余天数）、支出分类占比与消费排行。
 *
 * 数据来源：GET /api/statistics/dashboard（getDashboard），按 year/month 请求，
 * 后端统一返回 {code, message, data}，data 即 DashboardData。
 *
 * 关键交互：
 * - 页头月份选择器切换统计月份，watch(month) 自动重新加载
 * - 账单数据变更（appStore.billVersion 递增）时自动刷新本页
 * - 趋势图支持「全部 / 收入 / 支出」显示模式切换
 * - 点击最近账单跳转账单页；预算、报表卡片提供对应管理入口
 */
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import dayjs from 'dayjs'
import type { EChartsOption } from 'echarts'
import { getDashboard } from '@/api/budget'
import type { DashboardData, OverviewStat } from '@/types'
import { useAppStore } from '@/stores/app'
import { useDictStore } from '@/stores/dict'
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
import BaseChart from '@/components/BaseChart.vue'
import CategoryIcon from '@/components/CategoryIcon.vue'

const router = useRouter()
const appStore = useAppStore()
const dict = useDictStore()

/** 当前查看的统计月份（YYYY-MM），默认本月 */
const month = ref(currentMonth())
/** 数据加载中标记，驱动各卡片与图表的 loading 态 */
const loading = ref(true)
/** 仪表盘接口返回的完整数据，加载完成前为 null */
const data = ref<DashboardData | null>(null)
/** 每日趋势图显示模式：全部 / 仅收入 / 仅支出 */
const trendMode = ref<'all' | 'income' | 'expense'>('all')

/** 数据未就绪时的空统计占位，避免模板读取到 undefined */
const emptyOverview: OverviewStat = {
  year: 0,
  month: 0,
  income: 0,
  expense: 0,
  balance: 0,
  savingRate: 0,
  todayIncome: 0,
  todayExpense: 0,
  lastMonthIncome: 0,
  lastMonthExpense: 0,
  lastMonthBalance: 0,
  incomeChange: 0,
  expenseChange: 0,
  billCount: 0,
}

/** 本月收支总览（收入/支出/结余/储蓄率/今日收支/上月环比等） */
const overview = computed<OverviewStat>(() => data.value?.overview ?? emptyOverview)
/** 最近 10 笔账单 */
const recentBills = computed(() => data.value?.recentBills ?? [])
/** 本月分类消费排行 */
const ranking = computed(() => data.value?.expenseRanking ?? [])
/** 预算使用明细（总预算 + 各分类预算） */
const budgetUsage = computed(() => data.value?.budgetUsage ?? [])
/** 总预算：约定 categoryId === 0 的项为全月总预算 */
const totalBudget = computed(() => budgetUsage.value.find((item) => item.categoryId === 0) ?? null)
/** 各分类预算（剔除总预算项） */
const categoryBudgets = computed(() => budgetUsage.value.filter((item) => item.categoryId !== 0))

/** 只有查看“当前月”时才显示日均可用 / 剩余天数 */
const isCurrentMonth = computed(() => month.value === currentMonth())

/** 剩余天数（含今天）：今天到月底还有几天可以花 */
const daysLeft = computed(() => {
  const today = dayjs()
  return Math.max(today.endOf('month').date() - today.date() + 1, 1)
})

/** 日均可用 = 预算剩余 / 剩余天数，超支或未设置预算时为 0 */
const dailyAvailable = computed(() => {
  const remaining = totalBudget.value?.remaining ?? 0
  if (remaining <= 0) return 0
  return remaining / daysLeft.value
})
/** 本月支出按分类汇总，用于环形占比图 */
const expenseCategories = computed(() => data.value?.expenseCategories ?? [])
/** 当前月份的展示文案（如「2026 年 11 月」），用于页头与图表副标题 */
const monthLabel = computed(() => formatMonthLabel(month.value))

/** 顶部三张统计卡片配置：本月收入/支出/结余，含环比涨跌与上月参考值 */
const statCards = computed(() => [
  {
    title: '本月收入',
    value: overview.value.income,
    icon: 'TrendCharts',
    color: '#10b981',
    trend: overview.value.incomeChange,
    goodWhenUp: true,
    hint: `上月 ¥${formatMoney(overview.value.lastMonthIncome)}`,
  },
  {
    title: '本月支出',
    value: overview.value.expense,
    icon: 'ShoppingCart',
    color: '#ef4444',
    trend: overview.value.expenseChange,
    goodWhenUp: false,
    hint: `上月 ¥${formatMoney(overview.value.lastMonthExpense)}`,
  },
  {
    title: '本月结余',
    value: overview.value.balance,
    icon: 'Money',
    color: '#3b82f6',
    trend: null,
    goodWhenUp: true,
    hint: `上月 ¥${formatMoney(overview.value.lastMonthBalance)}`,
  },
])

/** 储蓄率换算为整数百分比（后端返回小数比例） */
const savingRatePercent = computed(() => Math.round(overview.value.savingRate * 100))

/** 按当前选中月份拉取仪表盘数据 */
async function load(): Promise<void> {
  const { year, month: monthValue } = parseMonth(month.value)
  loading.value = true
  try {
    data.value = await getDashboard({ year, month: monthValue })
  } finally {
    loading.value = false
  }
}

/** 每日收支趋势折线图配置（当月每日收入/支出） */
const dailyOption = computed<EChartsOption>(() => {
  const trend = data.value?.dailyTrend ?? []
  // 先定义收入/支出两条系列，末尾再按 trendMode 过滤
  const series = [
    {
      name: '收入',
      type: 'line' as const,
      smooth: true,
      showSymbol: false,
      data: trend.map((item) => item.income),
      lineStyle: { width: 2.4, color: '#10b981' },
      itemStyle: { color: '#10b981' },
      areaStyle: { color: areaGradient('#10b981') },
    },
    {
      name: '支出',
      type: 'line' as const,
      smooth: true,
      showSymbol: false,
      data: trend.map((item) => item.expense),
      lineStyle: { width: 2.4, color: '#ef4444' },
      itemStyle: { color: '#ef4444' },
      areaStyle: { color: areaGradient('#ef4444') },
    },
    // trendMode 为 'all' 时保留全部系列，否则只保留对应的收入/支出系列
  ].filter((item) => trendMode.value === 'all' || item.name === (trendMode.value === 'income' ? '收入' : '支出'))

  return {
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
    series,
  }
})

/** 月度收支对比图配置：当年各月收入/支出柱状图 + 结余折线 */
const monthlyOption = computed<EChartsOption>(() => {
  const trend = data.value?.monthlyTrend ?? []
  return {
    tooltip: { trigger: 'axis', formatter: (params: unknown) => moneyTooltip(params as never) },
    legend: { top: 0, right: 0, itemWidth: 10, itemHeight: 10, icon: 'circle' },
    grid: { left: 4, right: 10, top: 36, bottom: 0, containLabel: true },
    xAxis: { type: 'category', data: trend.map((item) => item.label) },
    yAxis: { type: 'value', axisLabel: { formatter: moneyAxisLabel } },
    series: [
      {
        name: '收入',
        type: 'bar',
        barMaxWidth: 14,
        itemStyle: { color: '#10b981', borderRadius: [4, 4, 0, 0] },
        data: trend.map((item) => item.income),
      },
      {
        name: '支出',
        type: 'bar',
        barMaxWidth: 14,
        itemStyle: { color: '#ef4444', borderRadius: [4, 4, 0, 0] },
        data: trend.map((item) => item.expense),
      },
      {
        name: '结余',
        type: 'line',
        smooth: true,
        showSymbol: false,
        itemStyle: { color: '#3b82f6' },
        lineStyle: { width: 2 },
        data: trend.map((item) => item.balance),
      },
    ],
  }
})

/** 支出分类占比环形图配置，优先使用分类自定义颜色 */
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
      '支出分类',
      expenseCategories.value.map((item) => ({
        name: item.categoryName,
        value: item.amount,
        itemStyle: { color: item.color || '#5B8FF9' },
      })),
    ),
  ],
}))

/** 跳转到账单列表页 */
function goBills(): void {
  router.push('/bills')
}

/**
 * 预算使用比例 → 进度条状态：
 * ≥100% 已超支（exception）、≥80% 临近超支（warning）、其余正常（success）
 */
function progressStatus(percent: number): '' | 'success' | 'exception' | 'warning' {
  if (percent >= 1) return 'exception'
  if (percent >= 0.8) return 'warning'
  return 'success'
}

// 首次进入：先加载字典（用于分类/账户名称兜底显示），再拉取仪表盘数据
onMounted(async () => {
  await dict.loadAll()
  await load()
})

// 切换统计月份时重新加载
watch(month, load)
// 账单在其他页面发生增删改（billVersion 变化）时，自动刷新本页数据
watch(
  () => appStore.billVersion,
  () => load(),
)
</script>

<template>
  <div class="dashboard">
    <PageHeader title="首页总览" :desc="`${monthLabel}的收支概况，一眼看清钱花在了哪里`">
      <template #actions>
        <el-date-picker
          v-model="month"
          type="month"
          value-format="YYYY-MM"
          :clearable="false"
          :editable="false"
          style="width: 140px"
        />
        <el-button :loading="loading" @click="load">
          <el-icon><Refresh /></el-icon>
          <span>刷新</span>
        </el-button>
      </template>
    </PageHeader>

    <!-- 区块：统计卡片（本月收入/支出/结余、今日收支、储蓄率） -->
    <div class="stat-grid">
      <StatCard
        v-for="card in statCards"
        :key="card.title"
        :title="card.title"
        :value="card.value"
        :icon="card.icon"
        :color="card.color"
        :trend="card.trend"
        :trend-good-when-up="card.goodWhenUp"
        :hint="card.hint"
        :loading="loading"
      />

      <div v-loading="loading" class="today-card">
        <div class="today-card__head">
          <span class="today-card__icon"><el-icon><Sunny /></el-icon></span>
          <span>今日收支</span>
        </div>
        <div class="today-card__row">
          <span class="text-secondary">收入</span>
          <b class="money text-income">+¥{{ formatMoney(overview.todayIncome) }}</b>
        </div>
        <div class="today-card__row">
          <span class="text-secondary">支出</span>
          <b class="money text-expense">-¥{{ formatMoney(overview.todayExpense) }}</b>
        </div>
      </div>

      <StatCard
        title="本月储蓄率"
        :value="`${savingRatePercent}%`"
        icon="PieChart"
        color="#8b5cf6"
        prefix=""
        :hint="`结余 ¥${formatMoney(overview.balance)}`"
        :loading="loading"
      />
    </div>

    <div class="dashboard__grid">
      <!-- 主内容区：趋势图、月度对比、最近账单 -->
      <div class="dashboard__main">
        <!-- 区块：每日收支趋势（支持 全部/收入/支出 切换） -->
        <ChartPanel
          title="每日收支趋势"
          :subtitle="`${monthLabel} · 共 ${overview.billCount} 笔账单`"
          :option="dailyOption"
          :loading="loading"
          height="280px"
        >
          <template #extra>
            <el-radio-group v-model="trendMode" size="small">
              <el-radio-button value="all">全部</el-radio-button>
              <el-radio-button value="income">收入</el-radio-button>
              <el-radio-button value="expense">支出</el-radio-button>
            </el-radio-group>
          </template>
        </ChartPanel>

        <!-- 区块：月度收支对比 -->
        <ChartPanel
          title="月度收支对比"
          :subtitle="`${overview.year} 年各月收入、支出与结余`"
          :option="monthlyOption"
          :loading="loading"
          height="270px"
        />

        <!-- 区块：最近 10 笔账单 -->
        <el-card class="recent-card" shadow="never">
          <template #header>
            <div class="card-head">
              <div>
                <div class="card-head__title">最近 10 笔账单</div>
                <div class="card-head__sub">最新产生的收支记录</div>
              </div>
              <el-link type="primary" :underline="false" @click="goBills">查看全部</el-link>
            </div>
          </template>

          <div v-loading="loading" class="recent-list">
            <div
              v-for="bill in recentBills"
              :key="bill.id"
              class="recent-item"
              @click="goBills"
            >
              <CategoryIcon :icon="bill.categoryIcon" :color="bill.categoryColor" />
              <div class="recent-item__main">
                <div class="recent-item__title">{{ bill.categoryName || dict.categoryName(bill.categoryId) }}</div>
                <div class="recent-item__sub">
                  {{ bill.remark || '无备注' }} · {{ bill.accountName || dict.accountName(bill.accountId) }}
                </div>
              </div>
              <div class="recent-item__right">
                <!-- bill.type === 1 为收入（+），其余为支出（-） -->
                <div
                  class="recent-item__amount money"
                  :class="bill.type === 1 ? 'text-income' : 'text-expense'"
                >
                  {{ bill.type === 1 ? '+' : '-' }}¥{{ formatMoney(bill.amount) }}
                </div>
                <div class="recent-item__date">{{ bill.billDate }}</div>
              </div>
            </div>
            <el-empty v-if="!loading && recentBills.length === 0" description="还没有账单记录" :image-size="70" />
          </div>
        </el-card>
      </div>

      <!-- 侧边栏：预算、支出占比、消费排行 -->
      <div class="dashboard__aside">
        <!-- 区块：本月预算（总预算进度 + 日均可用/剩余天数 + 分类预算） -->
        <el-card class="budget-card" shadow="never">
          <template #header>
            <div class="card-head">
              <div class="card-head__title">本月预算</div>
              <el-link type="primary" :underline="false" @click="router.push('/budgets')">管理</el-link>
            </div>
          </template>

          <div v-if="totalBudget" class="budget">
            <div class="budget__top">
              <div>
                <div class="budget__label">已使用</div>
                <div class="budget__used money">¥{{ formatMoney(totalBudget.used) }}</div>
              </div>
              <div class="budget__total money">/ ¥{{ formatMoney(totalBudget.amount) }}</div>
            </div>
            <el-progress
              :percentage="Math.min(Math.round(totalBudget.percent * 100), 100)"
              :status="progressStatus(totalBudget.percent) || undefined"
              :stroke-width="10"
              :show-text="false"
            />
            <div class="budget__meta">
              <span v-if="totalBudget.over" class="text-expense">
                已超支 ¥{{ formatMoney(-totalBudget.remaining) }}
              </span>
              <span v-else>剩 {{ formatMoney(totalBudget.remaining) }} 元</span>
              <span :class="totalBudget.over ? 'text-expense' : ''">
                {{ formatPercent(totalBudget.percent) }}
              </span>
            </div>
            <!-- 仅查看当前月时展示日均可用与剩余天数 -->
            <div v-if="isCurrentMonth" class="budget__daily">
              <template v-if="totalBudget.remaining > 0">
                日均可用 <strong>¥{{ formatMoney(dailyAvailable) }}</strong> · 还剩 {{ daysLeft }} 天
              </template>
              <template v-else>本月预算已用完</template>
            </div>
            <el-alert
              v-if="totalBudget.over"
              type="error"
              :closable="false"
              show-icon
              title="本月已超预算，注意控制支出"
              class="budget__alert"
            />
          </div>
          <el-empty v-else description="本月还未设置预算" :image-size="66">
            <el-button type="primary" size="small" @click="router.push('/budgets')">去设置</el-button>
          </el-empty>

          <!-- 分类预算列表：最多展示前 4 项 -->
          <div v-if="categoryBudgets.length" class="budget-list">
            <div v-for="item in categoryBudgets.slice(0, 4)" :key="item.categoryId" class="budget-item">
              <div class="budget-item__line">
                <span class="budget-item__name">{{ item.categoryName }}</span>
                <span class="budget-item__amount money">
                  {{ formatMoney(item.used) }} / {{ formatMoney(item.amount) }}
                </span>
              </div>
              <el-progress
                :percentage="Math.min(Math.round(item.percent * 100), 100)"
                :status="progressStatus(item.percent) || undefined"
                :stroke-width="6"
                :show-text="false"
              />
            </div>
          </div>
        </el-card>

        <!-- 区块：支出分类占比（环形图，中心为支出合计） -->
        <el-card class="pie-card" shadow="never">
          <template #header>
            <div class="card-head">
              <div class="card-head__title">支出分类占比</div>
              <el-link type="primary" :underline="false" @click="router.push('/reports')">详情</el-link>
            </div>
          </template>
          <div class="pie-wrap">
            <BaseChart :option="pieOption" :loading="loading" height="260px" />
            <div class="pie-center">
              <span>支出合计</span>
              <b class="money">¥{{ formatMoney(overview.expense) }}</b>
            </div>
          </div>
          <el-empty
            v-if="!loading && expenseCategories.length === 0"
            description="本月暂无支出"
            :image-size="64"
            class="pie-empty"
          />
        </el-card>

        <!-- 区块：本月消费排行榜（TOP 6） -->
        <el-card class="ranking-card" shadow="never">
          <template #header>
            <div class="card-head">
              <div class="card-head__title">本月消费排行榜</div>
              <span class="card-head__sub">TOP {{ Math.min(ranking.length, 6) }}</span>
            </div>
          </template>
          <div v-if="ranking.length" class="ranking">
            <div v-for="(item, index) in ranking.slice(0, 6)" :key="item.categoryId" class="ranking__item">
              <span class="ranking__index" :class="`is-${index + 1}`">{{ index + 1 }}</span>
              <CategoryIcon size="small" :icon="item.icon" :color="item.color" />
              <div class="ranking__main">
                <div class="ranking__top">
                  <span class="ranking__name">{{ item.categoryName }}</span>
                  <span class="ranking__amount money">¥{{ formatMoney(item.amount) }}</span>
                </div>
                <el-progress
                  :percentage="Math.round(item.percent * 100)"
                  :stroke-width="5"
                  :show-text="false"
                  :color="item.color || '#5B8FF9'"
                />
              </div>
            </div>
          </div>
          <el-empty v-else description="本月暂无消费" :image-size="64" />
        </el-card>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.dashboard {
  max-width: 1560px;
  margin: 0 auto;

  &__grid {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(320px, 1fr);
    gap: 16px;
    margin-top: 16px;
    align-items: start;

    @include tablet {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  &__main,
  &__aside {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
  }
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 16px;

  // 中等宽度：首行 3 张，次行 2 张平分，避免最后一行空一列
  @media (max-width: 1400px) and (min-width: 900px) {
    grid-template-columns: repeat(6, minmax(0, 1fr));

    > * {
      grid-column: span 2;
    }

    > :nth-child(4),
    > :nth-child(5) {
      grid-column: span 3;
    }
  }

  @include mobile {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @media (max-width: 480px) {
    grid-template-columns: minmax(0, 1fr);
  }
}

.today-card {
  @include card;
  padding: 18px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 8px;

  &__head {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--mf-text-secondary);
    margin-bottom: 2px;
  }

  &__icon {
    width: 26px;
    height: 26px;
    border-radius: 8px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: #f59e0b;
    background: rgba(245, 158, 11, 0.12);
  }

  &__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 14px;
  }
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

.recent-card {
  :deep(.el-card__header) {
    padding: 16px 20px;
  }

  :deep(.el-card__body) {
    padding: 8px 10px 12px;
  }
}

.recent-list {
  min-height: 120px;
}

.recent-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px;
  border-radius: 12px;
  cursor: pointer;
  transition: background 0.18s ease;

  &:hover {
    background: var(--mf-brand-soft);
  }

  &__main {
    flex: 1;
    min-width: 0;
  }

  &__title {
    font-size: 14px;
    font-weight: 500;
  }

  &__sub {
    margin-top: 3px;
    font-size: 12px;
    color: var(--mf-text-muted);
    @include ellipsis;
  }

  &__right {
    text-align: right;
    flex-shrink: 0;
  }

  &__amount {
    font-size: 14px;
    font-weight: 600;
  }

  &__date {
    margin-top: 3px;
    font-size: 11px;
    color: var(--mf-text-muted);
  }
}

.budget {
  &__top {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    margin-bottom: 8px;
  }

  &__label {
    font-size: 12px;
    color: var(--mf-text-secondary);
  }

  &__used {
    font-size: 24px;
    font-weight: 700;
    line-height: 1.2;
  }

  &__total {
    font-size: 13px;
    color: var(--mf-text-muted);
    padding-bottom: 3px;
  }

  &__meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 6px;
    font-size: 12px;
    color: var(--mf-text-secondary);
  }

  &__daily {
    margin-top: 8px;
    font-size: 12px;
    color: var(--mf-text-muted);

    strong {
      color: var(--mf-text);
      font-weight: 600;
    }
  }

  &__alert {
    margin-top: 12px;
  }
}

.budget-list {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px dashed var(--mf-border);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.budget-item__line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  margin-bottom: 5px;
}

.budget-item__name {
  color: var(--mf-text-secondary);
}

.budget-item__amount {
  color: var(--mf-text-muted);
}

.pie-wrap {
  position: relative;
}

.pie-center {
  position: absolute;
  top: 44%;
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
    margin-top: 4px;
    font-size: 16px;
    font-weight: 700;
  }
}

.pie-empty {
  margin-top: -40px;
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
    width: 18px;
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

  &__main {
    flex: 1;
    min-width: 0;
  }

  &__top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 5px;
    font-size: 13px;
  }

  &__name {
    font-weight: 500;
  }

  &__amount {
    color: var(--mf-text-secondary);
    font-size: 12px;
  }
}
</style>

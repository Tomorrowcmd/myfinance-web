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

/** 本月统计概览（支出、今日支出、上月对比等；后端仍返回收入相关字段，首页不再展示） */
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

/** 当前月份天数 / 已过天数，用于计算日均支出 */
const daysInMonth = computed(() => dayjs(`${month.value}-01`).daysInMonth())
const elapsedDays = computed(() => (isCurrentMonth.value ? Math.max(dayjs().date(), 1) : daysInMonth.value))

/** 日均支出：本月支出 ÷ 已过天数；查看历史月份时按整月天数计算 */
const avgDailyExpense = computed(() => overview.value.expense / elapsedDays.value)

/** 预算剩余（超支时按 0 展示，超支金额放到提示文案里） */
const budgetRemaining = computed(() => Math.max(totalBudget.value?.remaining ?? 0, 0))

/** 预算卡片底部提示 */
const budgetHint = computed(() => {
  const budget = totalBudget.value
  if (!budget) return '本月未设置预算'
  if (budget.over) return `已超支 ¥${formatMoney(-budget.remaining)}`
  return `预算 ¥${formatMoney(budget.amount)} · 已用 ${formatPercent(budget.percent)}`
})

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

/** 每日支出趋势折线图配置（当月每日支出） */
const dailyOption = computed<EChartsOption>(() => {
  const trend = data.value?.dailyTrend ?? []
  return {
    tooltip: { trigger: 'axis', formatter: (params: unknown) => moneyTooltip(params as never) },
    grid: { left: 4, right: 10, top: 12, bottom: 0, containLabel: true },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: trend.map((item) => item.label),
      axisLabel: { interval: 'auto' },
    },
    yAxis: { type: 'value', axisLabel: { formatter: moneyAxisLabel } },
    series: [
      {
        name: '支出',
        type: 'line',
        smooth: true,
        showSymbol: false,
        data: trend.map((item) => item.expense),
        lineStyle: { width: 2.4, color: '#ef4444' },
        itemStyle: { color: '#ef4444' },
        areaStyle: { color: areaGradient('#ef4444') },
      },
    ],
  }
})

/** 月度支出趋势：当年各月支出柱状图 */
const monthlyOption = computed<EChartsOption>(() => {
  const trend = data.value?.monthlyTrend ?? []
  return {
    tooltip: { trigger: 'axis', formatter: (params: unknown) => moneyTooltip(params as never) },
    grid: { left: 4, right: 10, top: 12, bottom: 0, containLabel: true },
    xAxis: { type: 'category', data: trend.map((item) => item.label) },
    yAxis: { type: 'value', axisLabel: { formatter: moneyAxisLabel } },
    series: [
      {
        name: '支出',
        type: 'bar',
        barMaxWidth: 18,
        itemStyle: { color: '#ef4444', borderRadius: [4, 4, 0, 0] },
        data: trend.map((item) => item.expense),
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
    <PageHeader title="首页总览" :desc="`${monthLabel}的支出概况，一眼看清钱花在了哪里`">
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

    <!-- 区块：支出统计卡片（本月支出 / 今日支出 / 日均支出 / 预算剩余） -->
    <div class="stat-grid">
      <StatCard
        title="本月支出"
        :value="overview.expense"
        icon="ShoppingCart"
        color="#ef4444"
        :trend="overview.expenseChange"
        :trend-good-when-up="false"
        :hint="`上月 ¥${formatMoney(overview.lastMonthExpense)}`"
        :loading="loading"
      />

      <StatCard
        v-if="isCurrentMonth"
        title="今日支出"
        :value="overview.todayExpense"
        icon="Sunny"
        color="#f59e0b"
        hint="今天已记录的支出"
        :loading="loading"
      />
      <StatCard
        v-else
        title="本月笔数"
        :value="String(overview.billCount)"
        prefix=""
        icon="Document"
        color="#f59e0b"
        hint="当月记录笔数"
        :loading="loading"
      />

      <StatCard
        title="日均支出"
        :value="avgDailyExpense"
        icon="Histogram"
        color="#8b5cf6"
        :hint="isCurrentMonth ? `本月已过 ${elapsedDays} 天` : `按整月 ${daysInMonth} 天计算`"
        :loading="loading"
      />

      <StatCard
        title="本月预算剩余"
        :value="totalBudget ? budgetRemaining : '—'"
        :prefix="totalBudget ? '¥' : ''"
        icon="Wallet"
        color="#3b82f6"
        :hint="budgetHint"
        :loading="loading"
      />
    </div>

    <div class="dashboard__grid">
      <!-- 主内容区：趋势图、月度对比、最近账单 -->
      <div class="dashboard__main">
        <!-- 区块：每日支出趋势 -->
        <ChartPanel
          title="每日支出趋势"
          :subtitle="`${monthLabel} · 共 ${overview.billCount} 笔记录`"
          :option="dailyOption"
          :loading="loading"
          height="280px"
        />

        <!-- 区块：月度支出趋势 -->
        <ChartPanel
          title="月度支出趋势"
          :subtitle="`${overview.year} 年各月支出`"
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
                <div class="card-head__sub">最新产生的支出记录</div>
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
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;

  @include tablet {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @media (max-width: 480px) {
    grid-template-columns: minmax(0, 1fr);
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

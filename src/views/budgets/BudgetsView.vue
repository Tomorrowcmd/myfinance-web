<script setup lang="ts">
/**
 * 预算管理页
 *
 * 职责：展示月度预算列表与使用进度（总预算 + 各分类预算），支持新增/编辑/删除预算、
 * 复制上月预算、一键创建示例预算，并以图表展示近 12 个月预算与实际支出对比。
 * 数据来源：/api 预算相关接口（listBudgets / createBudget / updateBudget /
 * deleteBudget / copyLastMonthBudget / getBudgetHistory）。
 * 业务口径：category_id=0 表示总预算，总预算始终排在最前；
 * 预算使用量 = 该分类（含子分类）当月支出合计，由后端计算后返回。
 * 关键交互：切换月份自动重载数据；账单发生变化（appStore.billVersion 递增）时
 * 预算使用量随之自动刷新。
 */
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import type { EChartsOption } from 'echarts'
import {
  copyLastMonthBudget,
  createBudget,
  deleteBudget,
  getBudgetHistory,
  listBudgets,
  updateBudget,
} from '@/api/budget'
import type { BudgetForm, BudgetHistoryItem, BudgetUsageItem, Id } from '@/types'
import { useAppStore } from '@/stores/app'
import { useDictStore } from '@/stores/dict'
import {
  currentMonth,
  formatMoney,
  formatMonthLabel,
  formatPercent,
  parseMonth,
} from '@/utils/format'
import { areaGradient, moneyAxisLabel, moneyTooltip } from '@/utils/chart'
import PageHeader from '@/components/PageHeader.vue'
import StatCard from '@/components/StatCard.vue'
import ChartPanel from '@/components/ChartPanel.vue'
import CategoryIcon from '@/components/CategoryIcon.vue'

/** 新增/编辑预算弹窗的表单状态 */
interface BudgetFormState {
  categoryId: Id
  amount: number
  /** yyyy-MM，新增时可选择，编辑时只读 */
  month: string
}

/** 「一键创建示例预算」的预设数据，支出分类按顶级分类名称匹配 */
const SEED_BUDGETS: { name: string; amount: number }[] = [
  { name: '总预算', amount: 8000 },
  { name: '餐饮', amount: 2000 },
  { name: '购物', amount: 1500 },
  { name: '交通', amount: 800 },
  { name: '住房', amount: 3000 },
]

const appStore = useAppStore()
const dict = useDictStore()

/** 页面当前选中月份（yyyy-MM），切换月份会自动重载预算与历史数据 */
const month = ref(currentMonth())
const loading = ref(true)
const historyLoading = ref(false)
const copying = ref(false)
const seeding = ref(false)
const dialogVisible = ref(false)
const submitting = ref(false)
/** 正在编辑的预算记录 id，null 表示新增 */
const editingId = ref<Id | null>(null)
const formRef = ref<FormInstance>()

/** 当月预算使用列表（总预算 + 各分类），含后端计算的已用金额、使用率与超支状态 */
const usage = ref<BudgetUsageItem[]>([])
/** 以当前月份为基准的近 12 个月预算执行历史，用于渲染对比图表 */
const history = ref<BudgetHistoryItem[]>([])

/** 弹窗表单数据，编辑时分类与月份只读 */
const form = reactive<BudgetFormState>({
  categoryId: 0,
  amount: 1000,
  month: currentMonth(),
})

const rules: FormRules = {
  amount: [{ required: true, message: '请输入预算金额', trigger: 'blur' }],
}

/** 页面月份的中文标签，如「2026年11月」 */
const monthLabel = computed(() => formatMonthLabel(month.value))
/** 表单月份的中文标签，编辑时只读展示 */
const formMonthLabel = computed(() => formatMonthLabel(form.month))

/** 当月总预算项（categoryId=0），未设置时为 null */
const totalBudget = computed(() => usage.value.find((item) => item.categoryId === 0) ?? null)
/** 是否真实存在总预算记录（id 为 null 时表示是分类预算合计出的虚拟项） */
const hasTotalBudget = computed(() => {
  const target = totalBudget.value
  return !!target && target.id !== null
})
/** 各分类预算列表（不含总预算） */
const categoryBudgets = computed(() => usage.value.filter((item) => item.categoryId !== 0))

/** 优先使用总预算，未设置时按分类预算合计兜底 */
const summary = computed<BudgetUsageItem>(() => {
  if (totalBudget.value) return totalBudget.value
  const { year, month: monthValue } = parseMonth(month.value)
  const amount = categoryBudgets.value.reduce((sum, item) => sum + item.amount, 0)
  const used = categoryBudgets.value.reduce((sum, item) => sum + item.used, 0)
  return {
    id: null,
    categoryId: 0,
    categoryName: '总预算',
    icon: 'Wallet',
    color: '#5B8FF9',
    year,
    month: monthValue,
    amount,
    used,
    remaining: amount - used,
    percent: amount > 0 ? used / amount : 0,
    over: amount > 0 && used > amount,
  }
})

/** 总预算是否已超支 */
const overBudget = computed(() => summary.value.over)
/** 总预算使用率文本 */
const percentText = computed(() => formatPercent(summary.value.percent))

/** 顶部三张统计卡配置：总预算 / 已使用 / 剩余 */
const statCards = computed(() => [
  {
    title: '本月总预算',
    value: summary.value.amount,
    icon: 'Aim',
    color: '#3b82f6',
    hint: monthLabel.value,
  },
  {
    title: '已使用',
    value: summary.value.used,
    icon: 'ShoppingCart',
    color: '#ef4444',
    hint: `使用率 ${percentText.value}`,
  },
  {
    title: '剩余',
    value: summary.value.remaining,
    icon: 'Wallet',
    color: overBudget.value ? '#ef4444' : '#10b981',
    hint: overBudget.value
      ? `已超支 ¥${formatMoney(Math.abs(summary.value.remaining))}`
      : '预算内，继续保持',
  },
])

/** 弹窗分类下拉选项：总预算（value=0）固定在最前，其后为支出类顶级分类及其子分类 */
const categoryOptions = computed(() => {
  const options: { label: string; value: Id; depth: number }[] = [
    { label: '总预算', value: 0, depth: 0 },
  ]
  dict.categoryTree(2, false).forEach((root) => {
    options.push({ label: root.name, value: root.id, depth: 0 })
    ;(root.children ?? []).forEach((child) => {
      options.push({ label: child.name, value: child.id, depth: 1 })
    })
  })
  return options
})

/** 是否存在有效的预算历史（金额全为 0 的记录视为无） */
const hasHistory = computed(() => history.value.some((item) => item.amount > 0 || item.used > 0))

/** 进度条状态：≥100% 超支、≥80% 接近上限预警、其余正常 */
function progressStatus(percent: number): 'success' | 'warning' | 'exception' {
  if (percent >= 1) return 'exception'
  if (percent >= 0.8) return 'warning'
  return 'success'
}

/** 将使用率换算为进度条百分比，并限制在 0-100 之间 */
function progressValue(percent: number): number {
  const value = Math.round(percent * 100)
  return Math.min(Math.max(Number.isFinite(value) ? value : 0, 0), 100)
}

/** 加载当月预算使用列表 */
async function loadUsage(): Promise<void> {
  const { year, month: monthValue } = parseMonth(month.value)
  loading.value = true
  try {
    usage.value = await listBudgets({ year, month: monthValue })
  } catch {
    usage.value = []
  } finally {
    loading.value = false
  }
}

/** 加载近 12 个月预算执行历史 */
async function loadHistory(): Promise<void> {
  const { year, month: monthValue } = parseMonth(month.value)
  historyLoading.value = true
  try {
    history.value = await getBudgetHistory({ year, month: monthValue })
  } catch {
    history.value = []
  } finally {
    historyLoading.value = false
  }
}

/** 并行加载预算使用与历史数据 */
async function loadAll(): Promise<void> {
  await Promise.all([loadUsage(), loadHistory()])
}

/** 以指定分类与金额初始化表单并打开弹窗 */
function openBudgetDialog(categoryId: Id, amount = 1000): void {
  editingId.value = null
  form.categoryId = categoryId
  form.amount = amount
  form.month = month.value
  dialogVisible.value = true
}

/** 新增时优先选中一个本月还没设置预算的分类 */
function openCreate(): void {
  const used = new Set(usage.value.map((item) => item.categoryId))
  const free = categoryOptions.value.find((option) => !used.has(option.value))
  const targetId = free ? free.value : 0
  openBudgetDialog(targetId, targetId === 0 ? 8000 : 1000)
}

/** 打开新增总预算弹窗 */
function openCreateTotal(): void {
  openBudgetDialog(0, 8000)
}

/** 打开编辑预算弹窗（编辑时分类与月份只读） */
function openEdit(item: BudgetUsageItem): void {
  if (item.id === null) return
  editingId.value = item.id
  form.categoryId = item.categoryId
  form.amount = item.amount
  form.month = `${item.year}-${String(item.month).padStart(2, '0')}`
  dialogVisible.value = true
}

/** 打开总预算的编辑弹窗 */
function openEditTotal(): void {
  const target = totalBudget.value
  if (target) openEdit(target)
}

/** 删除总预算 */
function handleDeleteTotal(): void {
  const target = totalBudget.value
  if (target) void handleDelete(target)
}

/** 提交预算表单：校验通过后按 editingId 决定创建或更新 */
async function submit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  if (!(form.amount > 0)) {
    ElMessage.warning('预算金额必须大于 0')
    return
  }
  if (!form.month) {
    ElMessage.warning('请选择预算月份')
    return
  }

  const { year, month: monthValue } = parseMonth(form.month)
  const payload: BudgetForm = {
    categoryId: form.categoryId,
    year,
    month: monthValue,
    amount: form.amount,
  }
  const targetMonth = form.month

  submitting.value = true
  try {
    if (editingId.value !== null) {
      await updateBudget(editingId.value, payload)
      ElMessage.success('预算已更新')
    } else {
      await createBudget(payload)
      ElMessage.success('预算已创建')
    }
    dialogVisible.value = false
    if (targetMonth !== month.value) {
      // 切换页面月份，watch 会自动重新加载数据
      month.value = targetMonth
    } else {
      await loadAll()
    }
  } catch {
    // 错误信息已由请求层统一提示
  } finally {
    submitting.value = false
  }
}

/** 将上月预算批量复制到当前月份 */
async function handleCopy(): Promise<void> {
  const { year, month: monthValue } = parseMonth(month.value)
  copying.value = true
  try {
    const result = await copyLastMonthBudget({ year, month: monthValue })
    ElMessage.success(`已复制 ${result.success} 条预算`)
    await loadAll()
  } catch {
    // 上月无可复制预算时由请求层提示
  } finally {
    copying.value = false
  }
}

/** 删除单条预算（带二次确认），无论成功失败都重新加载列表 */
async function handleDelete(item: BudgetUsageItem): Promise<void> {
  const budgetId = item.id
  if (budgetId === null) return
  try {
    await ElMessageBox.confirm(
      `确定要删除「${item.categoryName}」的预算吗？`,
      '删除预算',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await deleteBudget(budgetId)
    ElMessage.success('预算已删除')
  } catch {
    // 错误信息已由请求层统一提示
  } finally {
    await loadAll()
  }
}

/** 一键创建示例预算：逐条创建 SEED_BUDGETS，支出分类按名称匹配，已存在的跳过 */
async function createExampleBudgets(): Promise<void> {
  try {
    await ElMessageBox.confirm(
      '将创建示例预算：总预算 8000 元、餐饮 2000 元、购物 1500 元、交通 800 元、住房 3000 元。',
      '一键创建示例预算',
      { type: 'info', confirmButtonText: '立即创建', cancelButtonText: '取消' },
    )
  } catch {
    return
  }

  const { year, month: monthValue } = parseMonth(month.value)
  seeding.value = true
  let success = 0
  for (const seed of SEED_BUDGETS) {
    // 总预算固定用 categoryId=0，其余按名称匹配支出类顶级分类
    const categoryId =
      seed.name === '总预算'
        ? 0
        : dict.categories.find(
            (item) => item.type === 2 && !item.parentId && item.name === seed.name,
          )?.id
    if (categoryId === undefined) continue
    try {
      await createBudget({ categoryId, year, month: monthValue, amount: seed.amount })
      success++
    } catch {
      // 该分类本月已有预算，忽略并继续创建其余项
    }
  }
  seeding.value = false
  if (success > 0) ElMessage.success(`已创建 ${success} 条示例预算`)
  await loadAll()
}

/** 近 12 个月预算执行图表的 ECharts 配置：柱状图为预算，折线+面积图为实际支出 */
const historyOption = computed<EChartsOption>(() => {
  const list = history.value
  return {
    tooltip: { trigger: 'axis', formatter: (params: unknown) => moneyTooltip(params as never) },
    legend: { top: 0, right: 0, itemWidth: 10, itemHeight: 10, icon: 'circle' },
    grid: { left: 4, right: 10, top: 36, bottom: 0, containLabel: true },
    xAxis: {
      type: 'category',
      data: list.map((item) => `${item.month}月`),
      axisLabel: { interval: 'auto' },
    },
    yAxis: { type: 'value', axisLabel: { formatter: moneyAxisLabel } },
    series: [
      {
        name: '预算',
        type: 'bar',
        barMaxWidth: 18,
        itemStyle: { color: '#5B8FF9', borderRadius: [4, 4, 0, 0] },
        data: list.map((item) => item.amount),
      },
      {
        name: '实际支出',
        type: 'line',
        smooth: true,
        showSymbol: false,
        itemStyle: { color: '#ef4444' },
        lineStyle: { width: 2.4, color: '#ef4444' },
        areaStyle: { color: areaGradient('#ef4444') },
        data: list.map((item) => item.used),
      },
    ],
  }
})

// 首次加载：先加载分类字典（下拉选项与示例预算匹配依赖它），再加载预算数据
onMounted(async () => {
  try {
    await dict.loadCategories()
  } catch {
    // 字典加载失败时页面仍可展示预算
  }
  await loadAll()
})

// 切换月份时重新加载当月预算使用与历史
watch(month, () => {
  loadAll()
})

// 账单在别处发生变化（billVersion 递增）时，预算使用量随之变化，需要刷新
watch(
  () => appStore.billVersion,
  () => {
    loadAll()
  },
)
</script>

<template>
  <div class="budgets">
    <!-- 区块：页头（月份选择 / 复制上月预算 / 新增预算） -->
    <PageHeader title="预算管理" :desc="`${monthLabel}预算执行情况，超支一眼可见`">
      <template #actions>
        <el-date-picker
          v-model="month"
          type="month"
          value-format="YYYY-MM"
          :clearable="false"
          :editable="false"
          style="width: 140px"
        />
        <el-button :loading="copying" @click="handleCopy">
          <el-icon><CopyDocument /></el-icon>
          <span>复制上月预算</span>
        </el-button>
        <el-button type="primary" @click="openCreate">
          <el-icon><Plus /></el-icon>
          <span>新增预算</span>
        </el-button>
      </template>
    </PageHeader>

    <!-- 区块：统计卡与使用率卡片 -->
    <div class="stat-grid">
      <StatCard
        v-for="card in statCards"
        :key="card.title"
        :title="card.title"
        :value="card.value"
        :icon="card.icon"
        :color="card.color"
        :hint="card.hint"
        :loading="loading"
      />

      <div v-loading="loading" class="usage-card" :class="{ 'is-over': overBudget }">
        <div class="usage-card__head">
          <span class="usage-card__title">使用率</span>
          <el-tag v-if="overBudget" type="danger" size="small" effect="dark">已超预算</el-tag>
          <el-tag
            v-else-if="summary.percent >= 0.8"
            type="warning"
            size="small"
            effect="light"
          >
            接近上限
          </el-tag>
          <el-tag v-else type="success" size="small" effect="plain">健康</el-tag>
        </div>
        <div class="usage-card__value money" :class="{ 'text-expense': overBudget }">
          {{ percentText }}
        </div>
        <el-progress
          :percentage="progressValue(summary.percent)"
          :status="progressStatus(summary.percent)"
          :stroke-width="8"
          :show-text="false"
        />
        <div class="usage-card__hint">已用 ¥{{ formatMoney(summary.used) }}</div>
      </div>
    </div>

    <!-- 区块：超支警示条 -->
    <el-alert
      v-if="overBudget"
      class="over-alert"
      type="error"
      :closable="false"
      show-icon
      :title="`${monthLabel}已超出总预算 ¥${formatMoney(Math.abs(summary.remaining))}，请控制后续支出`"
    />

    <!-- 区块：本月总预算卡片（未单独设置总预算时展示分类预算合计的虚拟值） -->
    <el-card v-if="!loading && usage.length > 0" class="total-card" shadow="never">
      <div class="total-card__head">
        <div class="total-card__title">
          <span class="total-card__icon"><el-icon><Aim /></el-icon></span>
          <div>
            <div class="total-card__name">本月总预算</div>
            <div class="total-card__sub">{{ monthLabel }} · 整体花费进度</div>
          </div>
        </div>
        <div class="total-card__actions">
          <template v-if="hasTotalBudget">
            <el-button size="small" @click="openEditTotal">修改预算</el-button>
            <el-button size="small" type="danger" plain @click="handleDeleteTotal">
              删除
            </el-button>
          </template>
          <el-button v-else size="small" type="primary" @click="openCreateTotal">
            设置总预算
          </el-button>
        </div>
      </div>

      <div class="total-card__body">
        <div class="total-card__amount">
          <span class="total-card__label">预算金额</span>
          <span class="total-card__value money">¥{{ formatMoney(summary.amount) }}</span>
        </div>

        <div class="total-card__metrics">
          <div class="metric">
            <span>已使用</span>
            <b class="money text-expense">¥{{ formatMoney(summary.used) }}</b>
          </div>
          <div class="metric">
            <span>剩余</span>
            <b
              class="money"
              :class="summary.remaining < 0 ? 'text-expense' : 'text-income'"
            >
              {{ summary.remaining < 0 ? '-' : '' }}¥{{ formatMoney(Math.abs(summary.remaining)) }}
            </b>
          </div>
          <div class="metric">
            <span>使用率</span>
            <b class="money" :class="{ 'text-expense': overBudget }">{{ percentText }}</b>
          </div>
        </div>

        <el-progress
          class="total-card__progress"
          :percentage="progressValue(summary.percent)"
          :status="progressStatus(summary.percent)"
          :stroke-width="12"
          :show-text="false"
        />
        <div class="total-card__foot">
          <span>
            分类预算 {{ categoryBudgets.length }} 项 · 合计
            ¥{{ formatMoney(categoryBudgets.reduce((sum, item) => sum + item.amount, 0)) }}
          </span>
          <span v-if="!totalBudget && categoryBudgets.length">
            未单独设置总预算，此处为分类预算合计
          </span>
        </div>
      </div>
    </el-card>

    <!-- 区块：分类预算标题栏 -->
    <div v-if="!loading && usage.length > 0" class="section-head">
      <div>
        <div class="section-head__title">分类预算</div>
        <div class="section-head__sub">共 {{ categoryBudgets.length }} 个分类预算</div>
      </div>
      <el-button type="primary" plain size="small" @click="openCreate">
        <el-icon><Plus /></el-icon>
        <span>新增分类预算</span>
      </el-button>
    </div>

    <!-- 区块：分类预算卡片列表 -->
    <div v-loading="loading" class="budget-grid">
      <el-card
        v-for="item in categoryBudgets"
        :key="item.categoryId"
        class="budget-item-card"
        shadow="never"
      >
        <div class="budget-item-card__head">
          <div class="budget-item-card__title">
            <CategoryIcon :icon="item.icon" :color="item.color" size="small" />
            <span class="budget-item-card__name">{{ item.categoryName }}</span>
          </div>
          <el-tag v-if="item.over" type="danger" size="small" effect="dark">超支</el-tag>
          <el-tag v-else-if="item.percent >= 0.8" type="warning" size="small" effect="light">
            接近上限
          </el-tag>
          <el-tag v-else type="success" size="small" effect="plain">正常</el-tag>
        </div>

        <div class="budget-item-card__amount money">¥{{ formatMoney(item.amount) }}</div>

        <el-progress
          :percentage="progressValue(item.percent)"
          :status="progressStatus(item.percent)"
          :stroke-width="8"
          :show-text="false"
        />

        <div class="budget-item-card__meta">
          <span>已用 <b class="money">¥{{ formatMoney(item.used) }}</b></span>
          <span :class="item.over ? 'text-expense' : 'text-secondary'">
            {{
              item.over
                ? `超支 ¥${formatMoney(Math.abs(item.remaining))}`
                : `剩余 ¥${formatMoney(item.remaining)}`
            }}
          </span>
        </div>

        <div class="budget-item-card__foot">
          <span class="budget-item-card__percent money">{{ formatPercent(item.percent) }}</span>
          <div class="budget-item-card__actions">
            <el-button link type="primary" size="small" @click="openEdit(item)">编辑</el-button>
            <el-button link type="danger" size="small" @click="handleDelete(item)">删除</el-button>
          </div>
        </div>
      </el-card>
    </div>

    <!-- 区块：空态（本月无预算，可一键创建示例预算） -->
    <el-card
      v-if="!loading && usage.length === 0"
      class="empty-card"
      shadow="never"
    >
      <el-empty description="本月还没有设置预算，先规划一下花钱计划吧" :image-size="100">
        <div class="empty-card__actions">
          <el-button type="primary" @click="openCreate">
            <el-icon><Plus /></el-icon>
            <span>新增预算</span>
          </el-button>
          <el-button :loading="seeding" @click="createExampleBudgets">
            <el-icon><MagicStick /></el-icon>
            <span>一键创建示例预算</span>
          </el-button>
        </div>
      </el-empty>
    </el-card>

    <!-- 区块：近 12 个月预算执行历史（图表或空态） -->
    <ChartPanel
      v-if="hasHistory || historyLoading"
      class="history-panel"
      title="月度预算执行"
      subtitle="近 12 个月预算与实际支出对比"
      :option="historyOption"
      :loading="historyLoading"
      height="270px"
    />

    <el-card v-else class="history-empty" shadow="never">
      <div class="history-empty__head">
        <div class="history-empty__title">月度预算执行</div>
        <div class="history-empty__sub">近 12 个月预算与实际支出对比</div>
      </div>
      <el-empty description="暂无预算历史记录" :image-size="70" />
    </el-card>

    <!-- 区块：新增/编辑预算弹窗 -->
    <el-dialog
      v-model="dialogVisible"
      :title="editingId !== null ? '修改预算' : '新增预算'"
      width="480px"
      :close-on-click-modal="false"
      destroy-on-close
      append-to-body
    >
      <el-form ref="formRef" :model="form" :rules="rules" label-width="76px">
        <el-form-item label="分类">
          <el-select
            v-model="form.categoryId"
            :disabled="editingId !== null"
            placeholder="请选择分类"
            style="width: 100%"
          >
            <el-option
              v-for="option in categoryOptions"
              :key="option.value"
              :label="option.label"
              :value="option.value"
            >
              <span :class="{ 'select-option-child': option.depth > 0 }">
                {{ option.depth > 0 ? `└ ${option.label}` : option.label }}
              </span>
            </el-option>
          </el-select>
        </el-form-item>

        <el-form-item label="月份">
          <el-date-picker
            v-if="editingId === null"
            v-model="form.month"
            type="month"
            value-format="YYYY-MM"
            :clearable="false"
            :editable="false"
            style="width: 100%"
          />
          <el-input v-else :model-value="formMonthLabel" disabled />
        </el-form-item>

        <el-form-item label="预算金额" prop="amount">
          <el-input-number
            v-model="form.amount"
            :min="0.01"
            :max="9999999"
            :step="100"
            :precision="2"
            controls-position="right"
            style="width: 180px"
          />
          <span class="form-tip">元 / 月</span>
        </el-form-item>
      </el-form>

      <el-alert
        v-if="editingId !== null"
        type="info"
        :closable="false"
        show-icon
        title="分类与月份创建后不可修改，如需调整请删除后重新创建"
        class="dialog-tip"
      />

      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="submit">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped lang="scss">
.budgets {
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

  @media (max-width: 480px) {
    grid-template-columns: minmax(0, 1fr);
  }
}

.usage-card {
  @include card;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 18px;
  height: 100%;

  &__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  &__title {
    font-size: 13px;
    color: var(--mf-text-secondary);
  }

  &__value {
    font-size: 24px;
    font-weight: 700;
    line-height: 1.15;
    letter-spacing: -0.4px;
  }

  &__hint {
    font-size: 12px;
    color: var(--mf-text-muted);
  }
}

.over-alert {
  margin-top: 16px;
}

.total-card {
  margin-top: 16px;

  :deep(.el-card__body) {
    padding: 18px 20px 16px;
  }

  &__head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  &__title {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  &__icon {
    width: 38px;
    height: 38px;
    border-radius: 12px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: #3b82f6;
    background: rgba(59, 130, 246, 0.12);
    flex-shrink: 0;
  }

  &__name {
    font-size: 15px;
    font-weight: 600;
  }

  &__sub {
    margin-top: 3px;
    font-size: 12px;
    color: var(--mf-text-muted);
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  &__body {
    margin-top: 16px;
  }

  &__amount {
    display: flex;
    align-items: baseline;
    gap: 10px;
    margin-bottom: 14px;
  }

  &__label {
    font-size: 12px;
    color: var(--mf-text-secondary);
  }

  &__value {
    font-size: 30px;
    font-weight: 700;
    letter-spacing: -0.6px;
    line-height: 1;
  }

  &__metrics {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
    margin-bottom: 14px;

    @include mobile {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  &__progress {
    margin-top: 4px;
  }

  &__foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    margin-top: 8px;
    font-size: 12px;
    color: var(--mf-text-muted);
  }
}

.metric {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--mf-panel-soft);
  border: 1px solid var(--mf-border);

  span {
    font-size: 12px;
    color: var(--mf-text-secondary);
  }

  b {
    font-size: 16px;
    font-weight: 700;
  }
}

.section-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  margin: 22px 0 12px;

  &__title {
    font-size: 16px;
    font-weight: 600;
  }

  &__sub {
    margin-top: 3px;
    font-size: 12px;
    color: var(--mf-text-muted);
  }
}

.budget-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 16px;
  min-height: 60px;

  @include mobile {
    grid-template-columns: minmax(0, 1fr);
  }
}

.budget-item-card {
  transition: transform 0.2s ease, box-shadow 0.2s ease;

  &:hover {
    transform: translateY(-2px);
    box-shadow: 0 14px 34px rgba(15, 23, 42, 0.08);
  }

  :deep(.el-card__body) {
    padding: 16px 18px;
  }

  &__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 12px;
  }

  &__title {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  &__name {
    font-size: 14px;
    font-weight: 600;
    @include ellipsis;
  }

  &__amount {
    font-size: 22px;
    font-weight: 700;
    letter-spacing: -0.4px;
    margin-bottom: 10px;
  }

  &__meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    margin-top: 10px;
    font-size: 12px;
    color: var(--mf-text-secondary);
  }

  &__foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px dashed var(--mf-border);
  }

  &__percent {
    font-size: 12px;
    color: var(--mf-text-muted);
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: 4px;
  }
}

.empty-card {
  :deep(.el-card__body) {
    padding: 26px 20px 30px;
  }

  &__actions {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    flex-wrap: wrap;
  }
}

.history-panel {
  margin-top: 20px;
}

.history-empty {
  margin-top: 20px;

  :deep(.el-card__body) {
    padding: 16px 20px 6px;
  }

  &__head {
    margin-bottom: 4px;
  }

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

.form-tip {
  margin-left: 10px;
  font-size: 12px;
  color: var(--mf-text-muted);
}

.dialog-tip {
  margin-top: 4px;
}

.select-option-child {
  color: var(--mf-text-secondary);
}

@include mobile {
  .budgets :deep(.page-header__actions),
  .stat-grid {
    width: 100%;
  }

  .total-card__value {
    font-size: 24px;
  }

  .form-tip {
    display: none;
  }
}
</style>

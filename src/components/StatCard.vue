<script setup lang="ts">
/**
 * StatCard 统计卡片组件
 *
 * 展示单个统计指标（如本月收入、支出、结余），支持金额格式化、
 * 自定义图标与主题色、环比趋势（涨/跌百分比）及底部提示文案。
 *
 * @props title 指标标题；value 数值（数字会格式化为金额）；
 *        icon/color 图标与主题色；prefix 金额前缀；
 *        trend 环比百分比（正数为涨、负数为跌）；
 *        trendGoodWhenUp 上涨是否为好结果（收入类 true、支出类 false）；
 *        hint 底部提示；loading 加载态
 * @usage 通常以网格布局成组用于首页总览等页面
 */
import { computed } from 'vue'
import { formatMoney } from '@/utils/format'
import { hexToRgba } from '@/utils/color'

const props = withDefaults(
  defineProps<{
    title: string
    value: number | string
    icon?: string
    color?: string
    prefix?: string
    trend?: number | null
    trendLabel?: string
    /** 上升是否代表好结果：收入类 true，支出类 false */
    trendGoodWhenUp?: boolean
    hint?: string
    loading?: boolean
  }>(),
  {
    icon: 'Wallet',
    color: '#3b82f6',
    prefix: '¥',
    trend: null,
    trendLabel: '较上月',
    trendGoodWhenUp: true,
    hint: '',
    loading: false,
  },
)

/** 展示值：数字格式化为金额字符串，字符串原样展示 */
const displayValue = computed(() =>
  typeof props.value === 'number' ? formatMoney(props.value) : props.value,
)

/** 图标样式：主题色作为文字色，同色系浅色作为背景 */
const iconStyle = computed(() => ({
  color: props.color,
  background: hexToRgba(props.color, 0.12),
}))

/** 是否展示趋势：trend 存在且非 0 时才展示 */
const hasTrend = computed(
  () => props.trend !== null && props.trend !== undefined && props.trend !== 0,
)

/**
 * 趋势样式类：先按指标语义判断涨跌是否为"好结果"
 * （收入涨为好、支出涨为坏），好结果用绿色（down 类）、坏结果用红色（up 类）
 */
const trendClass = computed(() => {
  if (!hasTrend.value) return 'flat'
  // 涨跌方向与"上涨即好"的语义一致时为正向结果
  const isGood = (props.trend as number) > 0 === props.trendGoodWhenUp
  return isGood ? 'down' : 'up'
})

/** 趋势百分比绝对值（保留一位小数，方向由箭头图标表达） */
const trendAbs = computed(() => Math.abs(props.trend ?? 0).toFixed(1))
/** 趋势箭头图标：上涨 Top / 下跌 Bottom */
const trendIcon = computed(() => ((props.trend ?? 0) > 0 ? 'Top' : 'Bottom'))

/** 原生 title 提示文本：鼠标悬浮时展示完整指标 */
const fullText = computed(() => `${props.title}：${props.prefix}${displayValue.value}`)

/** 底部文案：优先展示自定义 hint，其次展示趋势标签 */
const footText = computed(() => props.hint || (hasTrend.value ? props.trendLabel : ''))
</script>

<template>
  <div v-loading="loading" class="stat-card" :title="fullText">
    <div class="stat-card__head">
      <span class="stat-card__icon" :style="iconStyle">
        <el-icon :size="17"><component :is="icon" /></el-icon>
      </span>
      <span class="stat-card__title">{{ title }}</span>
    </div>

    <div class="stat-card__value money">
      <span v-if="prefix" class="stat-card__prefix">{{ prefix }}</span>{{ displayValue }}
    </div>

    <div class="stat-card__foot">
      <span v-if="hasTrend" class="stat-card__trend" :class="trendClass">
        <el-icon :size="11"><component :is="trendIcon" /></el-icon>
        {{ trendAbs }}%
      </span>
      <span v-if="footText" class="stat-card__hint">{{ footText }}</span>
    </div>
  </div>
</template>

<style scoped lang="scss">
.stat-card {
  @include card;
  display: flex;
  flex-direction: column;
  padding: 15px 17px;
  height: 100%;
  min-width: 0;
  overflow: hidden;
  transition: transform 0.2s ease, box-shadow 0.2s ease;

  &:hover {
    transform: translateY(-2px);
    box-shadow: 0 14px 34px rgba(15, 23, 42, 0.1);
  }

  &__head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  &__icon {
    width: 30px;
    height: 30px;
    border-radius: 9px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  &__title {
    font-size: 13px;
    color: var(--mf-text-secondary);
    @include ellipsis;
  }

  &__value {
    margin-top: 10px;
    font-size: 23px;
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: -0.4px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  &__prefix {
    font-size: 14px;
    font-weight: 500;
    margin-right: 1px;
    color: var(--mf-text-secondary);
  }

  &__foot {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 8px;
    min-width: 0;
    min-height: 18px;
    font-size: 12px;
  }

  &__trend {
    display: inline-flex;
    align-items: center;
    gap: 1px;
    padding: 1px 6px;
    border-radius: 6px;
    font-weight: 600;
    flex-shrink: 0;

    &.up {
      color: var(--mf-expense);
      background: rgba(239, 68, 68, 0.1);
    }

    &.down {
      color: var(--mf-income);
      background: rgba(16, 185, 129, 0.1);
    }

    &.flat {
      color: var(--mf-text-muted);
    }
  }

  &__hint {
    color: var(--mf-text-muted);
    min-width: 0;
    @include ellipsis;
  }
}
</style>

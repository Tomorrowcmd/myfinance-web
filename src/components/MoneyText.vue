<script setup lang="ts">
/**
 * 金额展示组件：统一格式化金额文本，可选正负号、收支着色与字号档位。
 *
 * @param value   金额数值（空值按 0 处理）
 * @param type    账单类型：1 收入 / 2 支出，配合 sign、colored 使用
 * @param sign    是否显示正负号（收入 +，支出 -）
 * @param size    字号档位：small / default / large / xlarge
 * @param colored 是否按收支着色（收入绿、支出红）
 * @param prefix  是否显示 ¥ 前缀，默认显示
 */
import { computed } from 'vue'
import { formatMoney } from '@/utils/format'
import type { BillType } from '@/types'

const props = withDefaults(
  defineProps<{
    value: number | null | undefined
    type?: BillType
    sign?: boolean
    size?: 'small' | 'default' | 'large' | 'xlarge'
    colored?: boolean
    prefix?: boolean
  }>(),
  { sign: false, size: 'default', colored: false, prefix: true },
)

/** 展示文本：千分位金额，按需拼接 ¥ 前缀与正负号 */
const text = computed(() => {
  const amount = Number(props.value ?? 0)
  const prefix = props.prefix ? '¥' : ''
  if (!props.sign || !props.type) return `${prefix}${formatMoney(Math.abs(amount))}`
  return `${props.type === 1 ? '+' : '-'}${prefix}${formatMoney(Math.abs(amount))}`
})

/** 收支着色类名：收入 text-income、支出 text-expense，未开启 colored 时为空 */
const colorClass = computed(() => {
  if (!props.colored || !props.type) return ''
  return props.type === 1 ? 'text-income' : 'text-expense'
})
</script>

<template>
  <span class="money-text money" :class="[`is-${size}`, colorClass]">{{ text }}</span>
</template>

<style scoped lang="scss">
.money-text {
  font-variant-numeric: tabular-nums;
  font-weight: 600;

  &.is-small {
    font-size: 12px;
  }

  &.is-default {
    font-size: 14px;
  }

  &.is-large {
    font-size: 18px;
  }

  &.is-xlarge {
    font-size: 24px;
  }
}
</style>

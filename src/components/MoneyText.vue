<script setup lang="ts">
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

const text = computed(() => {
  const amount = Number(props.value ?? 0)
  const prefix = props.prefix ? '¥' : ''
  if (!props.sign || !props.type) return `${prefix}${formatMoney(Math.abs(amount))}`
  return `${props.type === 1 ? '+' : '-'}${prefix}${formatMoney(Math.abs(amount))}`
})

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

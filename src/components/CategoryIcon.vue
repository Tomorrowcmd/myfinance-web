<script setup lang="ts">
/**
 * 分类图标组件
 *
 * 渲染带浅色圆角背景容器的 Element Plus 图标，用于账单分类、账户卡片等场景的图标展示。
 *
 * @prop icon  图标组件名（Element Plus 图标），缺省 MoreFilled
 * @prop color 主题色：同时用于图标颜色与背景（背景为该颜色的低透明度），缺省灰色
 * @prop size  尺寸档位：small 26px / default 36px / large 46px
 */
import { computed } from 'vue'
import { hexToRgba } from '@/utils/color'

const props = withDefaults(
  defineProps<{
    icon?: string | null
    color?: string | null
    size?: 'small' | 'default' | 'large'
  }>(),
  { icon: 'MoreFilled', color: '#64748b', size: 'default' },
)

/** 容器边长（px），随尺寸档位变化 */
const dimension = computed(() => {
  if (props.size === 'small') return 26
  if (props.size === 'large') return 46
  return 36
})

/** 图标字号（px），与容器档位匹配 */
const iconSize = computed(() => {
  if (props.size === 'small') return 14
  if (props.size === 'large') return 22
  return 18
})

/** 容器内联样式：浅色背景 + 主题色图标 + 按边长比例计算的圆角 */
const style = computed(() => ({
  width: `${dimension.value}px`,
  height: `${dimension.value}px`,
  background: hexToRgba(props.color, 0.14),
  color: props.color ?? '#64748b',
  borderRadius: `${Math.round(dimension.value / 3)}px`,
}))
</script>

<template>
  <span class="category-icon" :style="style">
    <el-icon :size="iconSize"><component :is="icon || 'MoreFilled'" /></el-icon>
  </span>
</template>

<style scoped lang="scss">
.category-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
</style>

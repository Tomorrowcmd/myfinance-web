<script setup lang="ts">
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

const dimension = computed(() => {
  if (props.size === 'small') return 26
  if (props.size === 'large') return 46
  return 36
})

const iconSize = computed(() => {
  if (props.size === 'small') return 14
  if (props.size === 'large') return 22
  return 18
})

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

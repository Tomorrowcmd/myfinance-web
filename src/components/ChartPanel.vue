<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import BaseChart from './BaseChart.vue'

withDefaults(
  defineProps<{
    title: string
    subtitle?: string
    option: EChartsOption
    height?: string
    loading?: boolean
  }>(),
  { height: '320px', loading: false },
)
</script>

<template>
  <el-card class="chart-panel" shadow="never">
    <div class="chart-panel__head">
      <div>
        <div class="chart-panel__title">{{ title }}</div>
        <div v-if="subtitle" class="chart-panel__subtitle">{{ subtitle }}</div>
      </div>
      <div class="chart-panel__extra">
        <slot name="extra" />
      </div>
    </div>
    <BaseChart :option="option" :height="height" :loading="loading" />
    <slot />
  </el-card>
</template>

<style scoped lang="scss">
.chart-panel {
  height: 100%;

  :deep(.el-card__body) {
    padding: 18px 20px 12px;
    height: 100%;
    display: flex;
    flex-direction: column;
  }

  &__head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 4px;
  }

  &__title {
    font-size: 15px;
    font-weight: 600;
    line-height: 1.4;
  }

  &__subtitle {
    margin-top: 3px;
    font-size: 12px;
    color: var(--mf-text-muted);
  }

  &__extra {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }
}
</style>

<script setup lang="ts">
/**
 * ChartPanel 图表面板容器组件
 *
 * 在卡片布局中包装 BaseChart，统一提供标题、副标题与右侧操作区，
 * 用于财务统计等页面的图表模块，保持外观一致。
 *
 * @props title 面板标题；subtitle 副标题（可选）；
 *        option ECharts 配置项（透传给 BaseChart）；height 图表高度；loading 加载态
 * @slots default 图表下方附加内容；extra 标题栏右侧操作区（如时间范围切换）
 */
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

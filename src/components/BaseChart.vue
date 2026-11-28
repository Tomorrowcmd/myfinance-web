<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import * as echarts from 'echarts/core'
import { BarChart, LineChart, PieChart, ScatterChart } from 'echarts/charts'
import {
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
  DatasetComponent,
  MarkLineComponent,
  GraphicComponent,
} from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { EChartsOption } from 'echarts'
import { useAppStore } from '@/stores/app'
import { CHART_COLORS } from '@/utils/dict'

echarts.use([
  BarChart,
  LineChart,
  PieChart,
  ScatterChart,
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
  DatasetComponent,
  MarkLineComponent,
  GraphicComponent,
  CanvasRenderer,
])

const props = withDefaults(
  defineProps<{
    option: EChartsOption
    height?: string
    loading?: boolean
  }>(),
  { height: '320px', loading: false },
)

const chartRef = ref<HTMLDivElement>()
const appStore = useAppStore()
const instance = shallowRef<echarts.ECharts | null>(null)
let observer: ResizeObserver | null = null

function themeConfig(dark: boolean) {
  const text = dark ? '#e5e7eb' : '#374151'
  const secondary = dark ? '#9ca3af' : '#6b7280'
  const border = dark ? '#2b3442' : '#e9edf4'
  const panel = dark ? '#1b2230' : '#ffffff'
  return {
    color: CHART_COLORS,
    backgroundColor: 'transparent',
    textStyle: {
      color: text,
      fontFamily:
        "'PingFang SC', 'Microsoft YaHei', 'Helvetica Neue', Arial, 'Noto Sans SC', sans-serif",
    },
    title: { textStyle: { color: text, fontWeight: 600 } },
    legend: { textStyle: { color: secondary } },
    tooltip: {
      backgroundColor: panel,
      borderColor: border,
      borderWidth: 1,
      padding: [10, 14],
      textStyle: { color: text, fontSize: 12 },
      extraCssText: 'box-shadow: 0 8px 24px rgba(15,23,42,.12); border-radius: 10px;',
    },
    categoryAxis: {
      axisLine: { lineStyle: { color: border } },
      axisTick: { show: false },
      axisLabel: { color: secondary, fontSize: 11 },
      splitLine: { show: false },
    },
    valueAxis: {
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: secondary, fontSize: 11 },
      splitLine: { lineStyle: { color: border, type: 'dashed' } },
    },
    grid: { left: 10, right: 16, top: 42, bottom: 6, containLabel: true },
  }
}

function registerThemes(): void {
  echarts.registerTheme('mf-light', themeConfig(false))
  echarts.registerTheme('mf-dark', themeConfig(true))
}

function render(): void {
  if (!chartRef.value) return
  if (!instance.value) {
    instance.value = echarts.init(
      chartRef.value,
      appStore.isDark ? 'mf-dark' : 'mf-light',
      { renderer: 'canvas' },
    )
  }
  instance.value.setOption(props.option, { notMerge: true })
  instance.value.resize()
}

function destroy(): void {
  instance.value?.dispose()
  instance.value = null
}

function build(): void {
  destroy()
  render()
}

onMounted(() => {
  registerThemes()
  render()
  if (chartRef.value) {
    observer = new ResizeObserver(() => instance.value?.resize())
    observer.observe(chartRef.value)
  }
})

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
  destroy()
})

watch(
  () => props.option,
  () => render(),
  { deep: true },
)

watch(
  () => appStore.isDark,
  () => build(),
)

watch(
  () => props.loading,
  (value) => {
    if (!instance.value) return
    if (value) instance.value.showLoading('default', { text: '', color: '#3b82f6', maskColor: 'transparent' })
    else instance.value.hideLoading()
  },
)

defineExpose({ getInstance: () => instance.value })
</script>

<template>
  <div ref="chartRef" class="base-chart" :style="{ height }"></div>
</template>

<style scoped lang="scss">
.base-chart {
  width: 100%;
  min-height: 120px;
}
</style>

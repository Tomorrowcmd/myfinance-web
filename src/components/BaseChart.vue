<script setup lang="ts">
/**
 * BaseChart ECharts 图表基础封装组件
 *
 * 职责：
 * - 按需注册项目用到的图表类型与组件（柱状/折线/饼图/散点等），控制打包体积
 * - 注册 mf-light / mf-dark 两套主题，跟随系统明暗模式切换重建图表
 * - 管理图表实例的初始化、更新与销毁，并通过 ResizeObserver 自适应容器尺寸
 *
 * @props option ECharts 配置项（深度监听，变化自动重渲染）；
 *        height 图表高度；loading 是否显示加载动画
 * @expose getInstance 获取内部 ECharts 实例，供父组件做底层操作
 */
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

// 按需注册所需的图表类型、组件与渲染器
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

/** 图表容器 DOM 引用 */
const chartRef = ref<HTMLDivElement>()
const appStore = useAppStore()
/** ECharts 实例（shallowRef 避免对实例做深层响应式代理） */
const instance = shallowRef<echarts.ECharts | null>(null)
/** 容器尺寸观察器：尺寸变化时自动 resize 图表 */
let observer: ResizeObserver | null = null

/** 按明暗模式生成 ECharts 主题配置（文字、坐标轴、提示框等配色） */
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

/** 注册明暗两套全局主题 */
function registerThemes(): void {
  echarts.registerTheme('mf-light', themeConfig(false))
  echarts.registerTheme('mf-dark', themeConfig(true))
}

/** 初始化（首次）并应用 option 渲染图表 */
function render(): void {
  if (!chartRef.value) return
  // 实例不存在时按当前明暗模式初始化
  if (!instance.value) {
    instance.value = echarts.init(
      chartRef.value,
      appStore.isDark ? 'mf-dark' : 'mf-light',
      { renderer: 'canvas' },
    )
  }
  // notMerge：整体替换配置，避免新旧 series 残留合并
  instance.value.setOption(props.option, { notMerge: true })
  instance.value.resize()
}

/** 销毁图表实例，释放内存 */
function destroy(): void {
  instance.value?.dispose()
  instance.value = null
}

/** 销毁后重建图表（主题只能在初始化时指定，故切换明暗需重建） */
function build(): void {
  destroy()
  render()
}

// 挂载时：注册主题、首次渲染，并监听容器尺寸变化以自适应
onMounted(() => {
  registerThemes()
  render()
  if (chartRef.value) {
    observer = new ResizeObserver(() => instance.value?.resize())
    observer.observe(chartRef.value)
  }
})

// 卸载前：断开尺寸监听并销毁实例，防止内存泄漏
onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
  destroy()
})

// 深度监听 option 变化，数据更新后重新渲染
watch(
  () => props.option,
  () => render(),
  { deep: true },
)

// 明暗模式切换时重建图表以应用对应主题
watch(
  () => appStore.isDark,
  () => build(),
)

// 根据 loading 状态切换图表加载动画
watch(
  () => props.loading,
  (value) => {
    if (!instance.value) return
    if (value) instance.value.showLoading('default', { text: '', color: '#3b82f6', maskColor: 'transparent' })
    else instance.value.hideLoading()
  },
)

/** 向父组件暴露获取内部 ECharts 实例的方法 */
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

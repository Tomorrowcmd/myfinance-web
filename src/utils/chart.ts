import type { PieSeriesOption } from 'echarts/charts'
import { formatCompactMoney, formatMoney, formatPercent } from './format'

export interface ChartTooltipParam {
  seriesName?: string
  name?: string
  value?: number | string | (number | string)[]
  percent?: number
  marker?: string
  axisValueLabel?: string
  dataIndex?: number
}

function numeric(value: ChartTooltipParam['value']): number {
  if (Array.isArray(value)) return Number(value[value.length - 1] ?? 0)
  return Number(value ?? 0)
}

/** 折线 / 柱状图：金额提示框 */
export function moneyTooltip(params: ChartTooltipParam[]): string {
  const first = params[0]
  const head = first?.axisValueLabel ?? first?.name ?? ''
  const rows = params
    .map(
      (item) =>
        `${item.marker ?? ''}${item.seriesName ?? ''}<span style="float:right;margin-left:18px;font-weight:600">¥${formatMoney(numeric(item.value))}</span>`,
    )
    .join('<br/>')
  return `<div style="font-size:12px;line-height:20px">${head ? `<div style="margin-bottom:4px;color:#9ca3af">${head}</div>` : ''}${rows}</div>`
}

/** 饼图提示框 */
export function pieTooltip(params: ChartTooltipParam[]): string {
  return params
    .map((item) => {
      const amount = numeric(item.value)
      return `<div style="font-size:12px;line-height:20px">${item.marker ?? ''}${item.name ?? ''}<br/><span style="font-weight:600">¥${formatMoney(amount)}</span><span style="margin-left:8px;color:#9ca3af">${formatPercent((item.percent ?? 0) / 100)}</span></div>`
    })
    .join('')
}

/** 金额坐标轴格式化 */
export function moneyAxisLabel(value: number): string {
  return formatCompactMoney(value)
}

/** 折线渐变填充 */
export function areaGradient(color: string): {
  type: 'linear'
  x: number
  y: number
  x2: number
  y2: number
  colorStops: { offset: number; color: string }[]
} {
  return {
    type: 'linear',
    x: 0,
    y: 0,
    x2: 0,
    y2: 1,
    colorStops: [
      { offset: 0, color: `${color}40` },
      { offset: 1, color: `${color}05` },
    ],
  }
}

/** 环形饼图 */
export function donutSeries(
  name: string,
  data: { name: string; value: number; itemStyle?: { color: string } }[],
): PieSeriesOption {
  return {
    name,
    type: 'pie',
    radius: ['58%', '80%'],
    center: ['50%', '52%'],
    avoidLabelOverlap: true,
    itemStyle: { borderColor: 'transparent', borderWidth: 2, borderRadius: 6 },
    label: { show: false },
    labelLine: { show: false },
    emphasis: {
      scale: true,
      scaleSize: 4,
      label: { show: true, fontSize: 13, fontWeight: 600, formatter: '{b}' },
    },
    data,
  }
}

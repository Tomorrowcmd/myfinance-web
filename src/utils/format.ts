import dayjs from 'dayjs'

/** 数字千分位 + 两位小数 */
export function formatMoney(
  value: number | string | null | undefined,
  options: { digits?: number; symbol?: boolean } = {},
): string {
  const { digits = 2, symbol = false } = options
  const num = Number(value ?? 0)
  const safe = Number.isFinite(num) ? num : 0
  const text = safe.toLocaleString('zh-CN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
  return symbol ? `¥${text}` : text
}

/** 带正负号的金额，收入 +，支出 - */
export function formatSignedMoney(value: number | null | undefined, type?: 1 | 2): string {
  const num = Number(value ?? 0)
  const sign = type === 1 ? '+' : type === 2 ? '-' : num > 0 ? '+' : ''
  return `${sign}${formatMoney(Math.abs(num))}`
}

/** 大额金额转成 万 / 亿，用于图表坐标轴 */
export function formatCompactMoney(value: number | null | undefined): string {
  const num = Number(value ?? 0)
  const abs = Math.abs(num)
  if (abs >= 100_000_000) return `${(num / 100_000_000).toFixed(1)}亿`
  if (abs >= 10_000) return `${(num / 10_000).toFixed(1)}万`
  return formatMoney(num, { digits: 0 })
}

/** 0.1234 -> 12.3% */
export function formatPercent(value: number | null | undefined, digits = 1): string {
  const num = Number(value ?? 0)
  if (!Number.isFinite(num)) return '0%'
  return `${(num * 100).toFixed(digits)}%`
}

/** 环比：0.1234 -> +12.3% */
export function formatChange(value: number | null | undefined, digits = 1): string {
  const num = Number(value ?? 0)
  if (!Number.isFinite(num)) return '0%'
  const sign = num > 0 ? '+' : ''
  return `${sign}${num.toFixed(digits)}%`
}

export function formatDate(
  value: string | number | Date | null | undefined,
  template = 'YYYY-MM-DD',
): string {
  if (!value) return ''
  const d = dayjs(value)
  return d.isValid() ? d.format(template) : ''
}

export function formatDateTime(value: string | number | Date | null | undefined): string {
  return formatDate(value, 'YYYY-MM-DD HH:mm:ss')
}

/** 2026-11 -> 2026年11月 */
export function formatMonthLabel(value: string | null | undefined): string {
  if (!value) return ''
  const d = dayjs(`${value}-01`)
  return d.isValid() ? d.format('YYYY年M月') : ''
}

export function today(): string {
  return dayjs().format('YYYY-MM-DD')
}

export function currentMonth(): string {
  return dayjs().format('YYYY-MM')
}

/** 某月第一天 / 最后一天 */
export function monthRange(month: string): { startDate: string; endDate: string } {
  const first = dayjs(`${month}-01`)
  return {
    startDate: first.startOf('month').format('YYYY-MM-DD'),
    endDate: first.endOf('month').format('YYYY-MM-DD'),
  }
}

export function yearRange(year: number): { startDate: string; endDate: string } {
  return { startDate: `${year}-01-01`, endDate: `${year}-12-31` }
}

/** 月份偏移，delta 为负数表示往前 */
export function shiftMonth(month: string, delta: number): string {
  return dayjs(`${month}-01`).add(delta, 'month').format('YYYY-MM')
}

export function daysInMonth(month: string): number {
  return dayjs(`${month}-01`).daysInMonth()
}

/** 某月内的日期列表（yyyy-MM-dd） */
export function monthDays(month: string): string[] {
  const start = dayjs(`${month}-01`)
  const total = start.daysInMonth()
  return Array.from({ length: total }, (_, i) => start.date(i + 1).format('YYYY-MM-DD'))
}

/** 解析 yyyy-MM */
export function parseMonth(month: string): { year: number; month: number } {
  const [yearText, monthText] = month.split('-')
  return {
    year: Number(yearText ?? dayjs().year()),
    month: Number(monthText ?? dayjs().month() + 1),
  }
}

/** 剩余天数（包含今天） */
export function remainingDaysOfMonth(month: string): number {
  const todayDate = dayjs()
  const target = dayjs(`${month}-01`)
  if (!target.isSame(todayDate, 'month')) return 0
  return target.daysInMonth() - todayDate.date() + 1
}

export function isSameMonth(a: string, b: string): boolean {
  return dayjs(a).format('YYYY-MM') === dayjs(b).format('YYYY-MM')
}

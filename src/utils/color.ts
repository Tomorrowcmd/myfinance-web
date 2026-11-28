/**
 * 颜色工具函数：hex 颜色转 rgba、根据背景亮度计算对比文字色
 */

/** #RRGGBB -> rgba(r,g,b,alpha) */
export function hexToRgba(hex: string | null | undefined, alpha = 0.12): string {
  const fallback = `rgba(91, 143, 249, ${alpha})`
  if (!hex) return fallback
  const value = hex.replace('#', '')
  if (!/^[0-9a-fA-F]{6}$/.test(value)) return fallback
  const r = Number.parseInt(value.slice(0, 2), 16)
  const g = Number.parseInt(value.slice(2, 4), 16)
  const b = Number.parseInt(value.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/** 根据背景亮度返回黑或白，用于文字对比 */
export function contrastText(hex: string | null | undefined): string {
  if (!hex) return '#ffffff'
  const value = hex.replace('#', '')
  if (!/^[0-9a-fA-F]{6}$/.test(value)) return '#ffffff'
  const r = Number.parseInt(value.slice(0, 2), 16)
  const g = Number.parseInt(value.slice(2, 4), 16)
  const b = Number.parseInt(value.slice(4, 6), 16)
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return luminance > 0.65 ? '#1f2937' : '#ffffff'
}

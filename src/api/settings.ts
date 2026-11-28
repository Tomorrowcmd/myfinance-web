import { get, put } from './request'
import type { SystemConfig } from '@/types'

export interface SystemInfo {
  appName: string
  version: string
  backend: string
  database: string
  javaVersion?: string
  serverPort: number
  time: string
}

/** 用户系统配置（key-value） */
export function listSettings() {
  return get<SystemConfig[]>('/settings')
}

/** 批量保存配置 */
export function saveSettings(items: { configKey: string; configValue: string }[]) {
  return put<void>('/settings', items)
}

/** 系统信息 */
export function getSystemInfo() {
  return get<SystemInfo>('/system/info')
}

/**
 * 系统配置与系统信息相关接口
 * 对应后端前缀：/api/settings（用户配置键值对）、/api/system（系统信息）
 */
import { get, put } from './request'
import type { SystemConfig } from '@/types'

/** 后端系统信息（/api/system/info 返回） */
export interface SystemInfo {
  /** 应用名称 */
  appName: string
  /** 版本号 */
  version: string
  /** 后端框架 / 技术栈 */
  backend: string
  /** 数据库类型 */
  database: string
  /** Java 版本 */
  javaVersion?: string
  /** 服务端口 */
  serverPort: number
  /** 后端服务器当前时间 */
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

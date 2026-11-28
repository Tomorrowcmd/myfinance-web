/**
 * 数据管理相关接口：数据概览、备份 / 恢复、完整快照导入导出
 * 对应后端前缀：/api/data
 */
import { del, get, post } from './request'
import type { DataOverview, BackupRecord } from '@/types'

/** 数据管理概览：记录数、最近备份、备份列表 */
export function getDataOverview() {
  return get<DataOverview>('/data/overview')
}

/** 创建备份 */
export function createBackup(remark?: string) {
  return post<BackupRecord>('/data/backup', { remark })
}

/** 删除备份 */
export function deleteBackup(id: string) {
  return del<void>(`/data/backup/${id}`)
}

/** 恢复备份 */
export function restoreBackup(id: string) {
  return post<void>(`/data/restore/${id}`)
}

/** 完整数据快照（JSON），用于前端导出 */
export function exportSnapshot() {
  return get<Record<string, unknown>>('/data/snapshot')
}

/** 用快照覆盖当前数据 */
export function importSnapshot(snapshot: unknown) {
  return post<void>('/data/snapshot', snapshot)
}

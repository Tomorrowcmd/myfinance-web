/**
 * 收支分类相关接口
 * 对应后端前缀：/api/categories（增删改查 / 批量更新排序）
 */
import { del, get, post, put } from './request'
import type { Category, CategoryForm, CategoryType, Id } from '@/types'

/** 分类列表（平铺，前端按 parentId 组装树） */
export function listCategories(params?: { type?: CategoryType; status?: boolean }) {
  return get<Category[]>('/categories', params)
}

/** 新增分类 */
export function createCategory(data: CategoryForm) {
  return post<Category>('/categories', data)
}

/** 编辑分类 */
export function updateCategory(id: Id, data: CategoryForm) {
  return put<Category>(`/categories/${id}`, data)
}

/** 删除分类 */
export function deleteCategory(id: Id) {
  return del<void>(`/categories/${id}`)
}

/** 批量更新排序 */
export function updateCategorySort(items: { id: Id; sort: number }[]) {
  return put<void>('/categories/sort', items)
}

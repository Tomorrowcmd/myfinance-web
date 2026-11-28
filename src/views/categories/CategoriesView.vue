<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { FormInstance, FormRules, TableInstance } from 'element-plus'
import {
  createCategory,
  deleteCategory,
  updateCategory,
  updateCategorySort,
} from '@/api/category'
import type { Category, CategoryForm, CategoryType, Id } from '@/types'
import { useDictStore } from '@/stores/dict'
import { CATEGORY_ICON_OPTIONS, COLOR_OPTIONS } from '@/utils/dict'
import { formatDate } from '@/utils/format'
import { hexToRgba } from '@/utils/color'
import PageHeader from '@/components/PageHeader.vue'
import CategoryIcon from '@/components/CategoryIcon.vue'

interface CategoryFormState {
  id: Id | null
  name: string
  type: CategoryType
  parentId: Id
  icon: string
  color: string
  sort: number
  status: boolean
}

const dict = useDictStore()

const tableRef = ref<TableInstance>()
const formRef = ref<FormInstance>()

const activeType = ref<CategoryType>(2)
const loading = ref(true)
const expandAll = ref(true)
const moving = ref(false)
const dialogVisible = ref(false)
const submitting = ref(false)

const form = reactive<CategoryFormState>({
  id: null,
  name: '',
  type: 2,
  parentId: 0,
  icon: 'Dish',
  color: '#F59E0B',
  sort: 1,
  status: true,
})

const rules: FormRules = {
  name: [
    { required: true, message: '请输入分类名称', trigger: 'blur' },
    { max: 20, message: '分类名称最多 20 个字', trigger: 'blur' },
  ],
}

const currentList = computed(() => dict.categories.filter((item) => item.type === activeType.value))

/** 按 parentId 组装两级树，同级按 sort、id 升序 */
const tree = computed<Category[]>(() => {
  const list = currentList.value
  const childrenOf = (parentId: Id): Category[] =>
    list
      .filter((item) => item.parentId === parentId)
      .slice()
      .sort((a, b) => a.sort - b.sort || a.id - b.id)
  return list
    .filter((item) => !item.parentId)
    .slice()
    .sort((a, b) => a.sort - b.sort || a.id - b.id)
    .map((root) => {
      const children = childrenOf(root.id)
      // 使用 reactive 包装，保证行内 el-switch 切换后立即有视觉反馈
      return reactive(children.length ? { ...root, children } : { ...root }) as Category
    })
})

const stats = computed(() => {
  const list = currentList.value
  return [
    { label: '分类总数', value: list.length, color: '#3b82f6' },
    { label: '一级分类', value: list.filter((item) => !item.parentId).length, color: '#8b5cf6' },
    { label: '二级分类', value: list.filter((item) => item.parentId).length, color: '#14b8a6' },
    { label: '已禁用', value: list.filter((item) => !item.status).length, color: '#f59e0b' },
  ]
})

const isEditing = computed(() => form.id !== null)
const canPickType = computed(() => !isEditing.value && form.parentId === 0)
const parentLabel = computed(() => {
  if (!form.parentId) return '无（一级分类）'
  const parent = dict.categoryMap.get(form.parentId)
  return parent ? `${parent.name}（${parent.type === 1 ? '收入' : '支出'}）` : '未知分类'
})
const dialogTitle = computed(() => {
  if (isEditing.value) return '编辑分类'
  return form.parentId ? '新增子分类' : '新增一级分类'
})

function siblingsOf(row: Category): Category[] {
  const list = currentList.value
  const parentId = row.parentId || 0
  return list
    .filter((item) => (item.parentId || 0) === parentId)
    .slice()
    .sort((a, b) => a.sort - b.sort || a.id - b.id)
}

function isFirst(row: Category): boolean {
  const siblings = siblingsOf(row)
  return siblings.length === 0 || siblings[0]?.id === row.id
}

function isLast(row: Category): boolean {
  const siblings = siblingsOf(row)
  return siblings.length === 0 || siblings[siblings.length - 1]?.id === row.id
}

function rowClassName({ row }: { row: Category }): string {
  return row.status ? '' : 'is-category-disabled'
}

function nextSort(type: CategoryType, parentId: Id): number {
  const sorts = dict.categories
    .filter((item) => item.type === type && (item.parentId || 0) === parentId)
    .map((item) => item.sort)
  return sorts.length ? Math.max(...sorts) + 1 : 1
}

function toPayload(row: Category, status: boolean = row.status): CategoryForm {
  return {
    name: row.name,
    type: row.type,
    parentId: row.parentId || 0,
    icon: row.icon,
    color: row.color,
    sort: row.sort,
    status,
  }
}

async function reload(): Promise<void> {
  try {
    await dict.loadCategories(true)
  } catch {
    // 错误信息已由请求层统一提示
  }
}

async function load(): Promise<void> {
  loading.value = true
  try {
    await dict.loadCategories()
  } catch {
    // 错误信息已由请求层统一提示
  } finally {
    loading.value = false
  }
}

function applyExpandState(): void {
  const expanded = expandAll.value
  tree.value.forEach((row) => tableRef.value?.toggleRowExpansion(row, expanded))
}

async function toggleExpandAll(): Promise<void> {
  expandAll.value = !expandAll.value
  await nextTick()
  applyExpandState()
}

function resetForm(type: CategoryType, parentId: Id): void {
  const parent = parentId ? dict.categoryMap.get(parentId) : undefined
  form.id = null
  form.name = ''
  form.type = type
  form.parentId = parentId
  form.icon = parent?.icon ?? (type === 1 ? 'Wallet' : 'Dish')
  form.color = parent?.color ?? (type === 1 ? '#10B981' : '#F59E0B')
  form.sort = nextSort(type, parentId)
  form.status = true
  formRef.value?.clearValidate()
}

function openCreateRoot(): void {
  resetForm(activeType.value, 0)
  dialogVisible.value = true
}

function openCreateChild(row: Category): void {
  resetForm(row.type, row.id)
  dialogVisible.value = true
}

function openEdit(row: Category): void {
  form.id = row.id
  form.name = row.name
  form.type = row.type
  form.parentId = row.parentId || 0
  form.icon = row.icon ?? 'MoreFilled'
  form.color = row.color ?? '#5B8FF9'
  form.sort = row.sort
  form.status = row.status
  formRef.value?.clearValidate()
  dialogVisible.value = true
}

async function submit(): Promise<void> {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return

  const payload: CategoryForm = {
    name: form.name.trim(),
    type: form.type,
    parentId: form.parentId,
    icon: form.icon,
    color: form.color,
    sort: form.sort,
    status: form.status,
  }

  submitting.value = true
  try {
    if (form.id !== null) {
      await updateCategory(form.id, payload)
      ElMessage.success('分类已更新')
    } else {
      await createCategory(payload)
      ElMessage.success('分类已创建')
    }
    dialogVisible.value = false
    await reload()
  } catch {
    // 错误信息已由请求层统一提示
  } finally {
    submitting.value = false
  }
}

async function handleStatusToggle(row: Category): Promise<void> {
  const status = row.status
  try {
    await updateCategory(row.id, toPayload(row, status))
    ElMessage.success(status ? '分类已启用' : '分类已禁用')
    await reload()
  } catch {
    await reload()
  }
}

async function handleMove(row: Category, direction: -1 | 1): Promise<void> {
  const siblings = siblingsOf(row)
  const index = siblings.findIndex((item) => item.id === row.id)
  const target = siblings[index + direction]
  if (index < 0 || !target) return

  const ordered = siblings.slice()
  ordered[index] = target
  ordered[index + direction] = row

  const originals = siblings.map((item) => item.sort)
  const hasDuplicate = new Set(originals).size !== originals.length
  const items = hasDuplicate
    ? ordered.map((item, position) => ({ id: item.id, sort: position + 1 }))
    : [
        { id: row.id, sort: target.sort },
        { id: target.id, sort: row.sort },
      ]

  moving.value = true
  try {
    await updateCategorySort(items)
    await reload()
  } catch {
    // 排序失败时请求层会提示错误，这里刷新回后端顺序
    await reload()
  } finally {
    moving.value = false
  }
}

async function handleDelete(row: Category): Promise<void> {
  try {
    await ElMessageBox.confirm(
      `确定要删除分类「${row.name}」吗？删除后不可恢复。`,
      '删除分类',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await deleteCategory(row.id)
    ElMessage.success('分类已删除')
  } catch {
    // 分类被账单 / 预算 / 子分类引用时后端会返回业务错误，已由请求层提示
  } finally {
    await reload()
  }
}

onMounted(load)

watch(activeType, async () => {
  await nextTick()
  applyExpandState()
})

watch(tree, async () => {
  await nextTick()
  if (!expandAll.value) applyExpandState()
})
</script>

<template>
  <div class="categories">
    <PageHeader
      title="分类管理"
      desc="维护收入与支出分类，支持二级分类、自定义图标、配色与排序"
    >
      <template #actions>
        <el-button :loading="loading" @click="load">
          <el-icon><Refresh /></el-icon>
          <span>刷新</span>
        </el-button>
        <el-button type="primary" @click="openCreateRoot">
          <el-icon><Plus /></el-icon>
          <span>新增分类</span>
        </el-button>
      </template>
    </PageHeader>

    <div class="summary-grid">
      <div v-for="item in stats" :key="item.label" class="summary-card">
        <span class="summary-card__label">{{ item.label }}</span>
        <span class="summary-card__value money" :style="{ color: item.color }">{{ item.value }}</span>
      </div>
    </div>

    <el-card class="category-card" shadow="never">
      <div class="category-toolbar">
        <el-radio-group v-model="activeType">
          <el-radio-button :value="2">支出分类</el-radio-button>
          <el-radio-button :value="1">收入分类</el-radio-button>
        </el-radio-group>
        <div class="category-toolbar__right">
          <span class="category-toolbar__count">共 {{ currentList.length }} 个分类</span>
          <el-button text @click="toggleExpandAll">
            <el-icon><component :is="expandAll ? 'Fold' : 'Expand'" /></el-icon>
            <span>{{ expandAll ? '收起全部' : '展开全部' }}</span>
          </el-button>
        </div>
      </div>

      <el-table
        ref="tableRef"
        v-loading="loading || dict.categoryLoading"
        :data="tree"
        row-key="id"
        :tree-props="{ children: 'children' }"
        :default-expand-all="expandAll"
        :indent="18"
        :row-class-name="rowClassName"
        class="category-table"
      >
        <el-table-column label="分类" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">
            <div class="category-cell" :class="{ 'is-child': !!row.parentId }">
              <CategoryIcon :icon="row.icon" :color="row.color" size="small" />
              <span class="category-cell__name">{{ row.name }}</span>
              <el-tag v-if="!row.parentId" size="small" type="info" effect="plain">一级</el-tag>
              <el-tag v-else size="small" type="info" effect="plain">二级</el-tag>
            </div>
          </template>
        </el-table-column>

        <el-table-column label="类型" width="88" align="center">
          <template #default="{ row }">
            <el-tag :type="row.type === 1 ? 'success' : 'danger'" size="small" effect="light">
              {{ row.type === 1 ? '收入' : '支出' }}
            </el-tag>
          </template>
        </el-table-column>

        <el-table-column label="排序" width="72" align="center">
          <template #default="{ row }">
            <span class="money">{{ row.sort }}</span>
          </template>
        </el-table-column>

        <el-table-column label="状态" width="92" align="center">
          <template #default="{ row }">
            <el-switch v-model="row.status" size="small" @change="handleStatusToggle(row)" />
          </template>
        </el-table-column>

        <el-table-column label="创建时间" width="120">
          <template #default="{ row }">
            <span class="text-muted">{{ formatDate(row.createTime) }}</span>
          </template>
        </el-table-column>

        <el-table-column label="操作" min-width="250">
          <template #default="{ row }">
            <div class="row-actions">
              <el-button
                v-if="!row.parentId"
                link
                type="primary"
                size="small"
                @click="openCreateChild(row)"
              >
                新增子分类
              </el-button>
              <el-button link type="primary" size="small" @click="openEdit(row)">编辑</el-button>
              <el-button
                link
                size="small"
                :disabled="moving || isFirst(row)"
                @click="handleMove(row, -1)"
              >
                上移
              </el-button>
              <el-button
                link
                size="small"
                :disabled="moving || isLast(row)"
                @click="handleMove(row, 1)"
              >
                下移
              </el-button>
              <el-button link type="danger" size="small" @click="handleDelete(row)">删除</el-button>
            </div>
          </template>
        </el-table-column>

        <template #empty>
          <el-empty description="还没有分类，先创建一个吧" :image-size="88">
            <el-button type="primary" @click="openCreateRoot">新增分类</el-button>
          </el-empty>
        </template>
      </el-table>
    </el-card>

    <el-dialog
      v-model="dialogVisible"
      :title="dialogTitle"
      width="480px"
      :close-on-click-modal="false"
      destroy-on-close
      append-to-body
    >
      <el-form ref="formRef" :model="form" :rules="rules" label-width="76px">
        <el-form-item label="名称" prop="name">
          <el-input v-model="form.name" maxlength="20" show-word-limit placeholder="如：餐饮、工资" />
        </el-form-item>

        <el-form-item label="类型">
          <el-radio-group v-model="form.type" :disabled="!canPickType">
            <el-radio-button :value="2">支出</el-radio-button>
            <el-radio-button :value="1">收入</el-radio-button>
          </el-radio-group>
          <span v-if="!canPickType" class="form-tip">
            {{ form.parentId ? '类型跟随父分类，不可修改' : '已有分类的类型不可修改' }}
          </span>
        </el-form-item>

        <el-form-item label="父分类">
          <el-input :model-value="parentLabel" disabled />
        </el-form-item>

        <el-form-item label="图标">
          <div class="icon-picker">
            <div class="icon-picker__preview">
              <CategoryIcon :icon="form.icon" :color="form.color" size="large" />
              <div class="icon-picker__meta">
                <span class="icon-picker__name">{{ form.icon }}</span>
                <span class="icon-picker__tip">点击下方图标即可切换</span>
              </div>
            </div>
            <div class="icon-picker__grid">
              <button
                v-for="icon in CATEGORY_ICON_OPTIONS"
                :key="icon"
                type="button"
                class="icon-picker__item"
                :class="{ 'is-active': form.icon === icon }"
                :style="
                  form.icon === icon
                    ? {
                        color: form.color,
                        borderColor: form.color,
                        background: hexToRgba(form.color, 0.12),
                      }
                    : undefined
                "
                :title="icon"
                @click="form.icon = icon"
              >
                <el-icon :size="17"><component :is="icon" /></el-icon>
              </button>
            </div>
          </div>
        </el-form-item>

        <el-form-item label="颜色">
          <div class="color-picker">
            <button
              v-for="color in COLOR_OPTIONS"
              :key="color"
              type="button"
              class="color-picker__item"
              :class="{ 'is-active': form.color === color }"
              :style="{ background: color }"
              :title="color"
              @click="form.color = color"
            >
              <el-icon v-if="form.color === color" :size="12"><Check /></el-icon>
            </button>
          </div>
        </el-form-item>

        <el-form-item label="排序">
          <el-input-number
            v-model="form.sort"
            :min="0"
            :max="999"
            :step="1"
            :precision="0"
            controls-position="right"
            style="width: 132px"
          />
          <span class="form-tip">数值越小越靠前</span>
        </el-form-item>

        <el-form-item label="状态">
          <el-switch v-model="form.status" active-text="启用" inactive-text="禁用" />
        </el-form-item>
      </el-form>

      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="submit">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped lang="scss">
.categories {
  max-width: 1560px;
  margin: 0 auto;
}

.summary-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 16px;

  @include mobile {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.summary-card {
  @include card;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 14px 16px;

  &__label {
    font-size: 13px;
    color: var(--mf-text-secondary);
  }

  &__value {
    font-size: 20px;
    font-weight: 700;
    letter-spacing: -0.3px;
  }
}

.category-card {
  :deep(.el-card__body) {
    padding: 16px 18px 18px;
  }
}

.category-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;

  &__right {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  &__count {
    font-size: 12px;
    color: var(--mf-text-muted);
  }
}

.category-table {
  width: 100%;

  :deep(.el-table__row) {
    height: 52px;
  }

  :deep(.is-category-disabled) {
    .category-cell__name,
    .category-cell .el-tag {
      color: var(--mf-text-muted);
    }
  }
}

.category-cell {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;

  &__name {
    font-size: 14px;
    font-weight: 500;
    @include ellipsis;
  }

  &.is-child &__name {
    font-weight: 400;
    color: var(--mf-text-secondary);
  }
}

.row-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 8px;

  .el-button + .el-button {
    margin-left: 0;
  }
}

.form-tip {
  margin-left: 10px;
  font-size: 12px;
  color: var(--mf-text-muted);
  line-height: 1.4;
}

.icon-picker {
  width: 100%;

  &__preview {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
    margin-bottom: 10px;
    border-radius: 12px;
    background: var(--mf-panel-soft);
    border: 1px dashed var(--mf-border);
  }

  &__meta {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  &__name {
    font-size: 13px;
    font-weight: 600;
    color: var(--mf-text);
  }

  &__tip {
    font-size: 11px;
    color: var(--mf-text-muted);
  }

  &__grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, 34px);
    gap: 6px;
    max-height: 172px;
    padding: 2px;
    overflow-y: auto;
    border-radius: 10px;
  }

  &__item {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    padding: 0;
    border: 1px solid var(--mf-border);
    border-radius: 9px;
    background: var(--mf-panel);
    color: var(--mf-text-secondary);
    cursor: pointer;
    transition: border-color 0.16s ease, color 0.16s ease, background 0.16s ease;

    &:hover {
      color: var(--mf-brand);
      border-color: var(--mf-brand);
    }

    &.is-active {
      font-weight: 700;
    }
  }
}

.color-picker {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;

  &__item {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 2px solid transparent;
    border-radius: 8px;
    color: #fff;
    cursor: pointer;
    box-shadow: inset 0 0 0 1px rgba(15, 23, 42, 0.08);
    transition: transform 0.16s ease, box-shadow 0.16s ease;

    &:hover {
      transform: translateY(-1px);
    }

    &.is-active {
      box-shadow: 0 0 0 2px var(--mf-panel), 0 0 0 4px var(--mf-brand);
    }
  }
}

@include mobile {
  .category-toolbar {
    &__count {
      display: none;
    }
  }

  .form-tip {
    margin-left: 0;
  }

  .icon-picker__grid {
    max-height: 140px;
  }
}
</style>

<script setup lang="ts">
/**
 * 分类管理页
 *
 * 职责：维护收入 / 支出分类（两级树），支持增删改、启用 / 禁用、同级上移 / 下移排序。
 * 数据来源：分类数据统一读取自 dict store（/api/category），写操作调用后端接口后重新拉取。
 * 关键交互：
 * - 后端返回平铺列表（parent_id=0 为一级分类），前端自行组装成两级树交给 el-table 树形展示；
 * - 排序通过上移 / 下移按钮在同级内交换 sort 值实现，若同级 sort 重复则整级重排为 1..n；
 * - 分类类型一经创建不可修改（子分类必须跟随父分类），弹窗内支持图标与配色选择。
 */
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

/** 弹窗表单状态（新增时 id 为 null） */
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

/** 表格实例，用于控制行的展开 / 收起 */
const tableRef = ref<TableInstance>()
/** 弹窗表单实例，用于校验与清除校验状态 */
const formRef = ref<FormInstance>()

/** 当前查看的分类类型：2 支出 / 1 收入 */
const activeType = ref<CategoryType>(2)
const loading = ref(true)
/** 树节点是否全部展开 */
const expandAll = ref(true)
/** 是否正在执行移动排序（期间禁用上移 / 下移按钮，防止重复点击） */
const moving = ref(false)
const dialogVisible = ref(false)
const submitting = ref(false)

/** 弹窗表单数据，打开弹窗时由 resetForm / openEdit 重置或回填 */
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

/** 表单校验规则 */
const rules: FormRules = {
  name: [
    { required: true, message: '请输入分类名称', trigger: 'blur' },
    { max: 20, message: '分类名称最多 20 个字', trigger: 'blur' },
  ],
}

/** 当前类型（收入或支出）下的分类平铺列表 */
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

/** 当前类型的统计卡片：总数 / 一级 / 二级 / 已禁用数量 */
const stats = computed(() => {
  const list = currentList.value
  return [
    { label: '分类总数', value: list.length, color: '#3b82f6' },
    { label: '一级分类', value: list.filter((item) => !item.parentId).length, color: '#8b5cf6' },
    { label: '二级分类', value: list.filter((item) => item.parentId).length, color: '#14b8a6' },
    { label: '已禁用', value: list.filter((item) => !item.status).length, color: '#f59e0b' },
  ]
})

/** 是否正在编辑已有分类 */
const isEditing = computed(() => form.id !== null)
/** 类型是否可选：仅新增一级分类时可以（编辑或有父分类时强制跟随） */
const canPickType = computed(() => !isEditing.value && form.parentId === 0)
/** 表单中展示的父分类文案 */
const parentLabel = computed(() => {
  if (!form.parentId) return '无（一级分类）'
  const parent = dict.categoryMap.get(form.parentId)
  return parent ? `${parent.name}（${parent.type === 1 ? '收入' : '支出'}）` : '未知分类'
})
/** 弹窗标题：按新增 / 编辑及是否有父分类区分 */
const dialogTitle = computed(() => {
  if (isEditing.value) return '编辑分类'
  return form.parentId ? '新增子分类' : '新增一级分类'
})

/** 取某行的全部同级兄弟（parentId 相同），按展示顺序（sort、id 升序）排列 */
function siblingsOf(row: Category): Category[] {
  const list = currentList.value
  const parentId = row.parentId || 0
  return list
    .filter((item) => (item.parentId || 0) === parentId)
    .slice()
    .sort((a, b) => a.sort - b.sort || a.id - b.id)
}

/** 行是否为同级中的第一个（决定「上移」是否禁用） */
function isFirst(row: Category): boolean {
  const siblings = siblingsOf(row)
  return siblings.length === 0 || siblings[0]?.id === row.id
}

/** 行是否为同级中的最后一个（决定「下移」是否禁用） */
function isLast(row: Category): boolean {
  const siblings = siblingsOf(row)
  return siblings.length === 0 || siblings[siblings.length - 1]?.id === row.id
}

/** 为已禁用的分类行添加置灰样式类 */
function rowClassName({ row }: { row: Category }): string {
  return row.status ? '' : 'is-category-disabled'
}

/** 计算新分类的排序值：同级兄弟中的最大 sort + 1 */
function nextSort(type: CategoryType, parentId: Id): number {
  const sorts = dict.categories
    .filter((item) => item.type === type && (item.parentId || 0) === parentId)
    .map((item) => item.sort)
  return sorts.length ? Math.max(...sorts) + 1 : 1
}

/** 由行数据构造 CategoryForm 提交载荷（状态开关场景使用），可覆盖 status */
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

/** 静默刷新分类数据（不触发 loading，用于增删改后同步） */
async function reload(): Promise<void> {
  try {
    await dict.loadCategories(true)
  } catch {
    // 错误信息已由请求层统一提示
  }
}

/** 带 loading 状态的初次加载 */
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

/** 将 expandAll 状态同步到表格行展开 */
function applyExpandState(): void {
  const expanded = expandAll.value
  tree.value.forEach((row) => tableRef.value?.toggleRowExpansion(row, expanded))
}

/** 切换全部展开 / 收起 */
async function toggleExpandAll(): Promise<void> {
  expandAll.value = !expandAll.value
  await nextTick()
  applyExpandState()
}

/** 初始化新增表单：继承父分类图标 / 配色，排序默认追加到同级末尾 */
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

/** 打开新增一级分类弹窗 */
function openCreateRoot(): void {
  resetForm(activeType.value, 0)
  dialogVisible.value = true
}

/** 打开在指定行下新增子分类的弹窗 */
function openCreateChild(row: Category): void {
  resetForm(row.type, row.id)
  dialogVisible.value = true
}

/** 打开编辑弹窗并回填行数据 */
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

/** 提交表单：按是否有 id 走更新或创建，成功后关闭弹窗并刷新 */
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

/** 行内启用 / 禁用开关：立即提交，无论成败都刷新以保持与后端状态一致 */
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

/** 上移 / 下移：与相邻同级兄弟交换 sort 值并提交 */
async function handleMove(row: Category, direction: -1 | 1): Promise<void> {
  const siblings = siblingsOf(row)
  const index = siblings.findIndex((item) => item.id === row.id)
  const target = siblings[index + direction]
  if (index < 0 || !target) return

  const ordered = siblings.slice()
  ordered[index] = target
  ordered[index + direction] = row

  // 若同级 sort 值存在重复则无法简单交换，改为整级重排为 1..n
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

/** 删除分类：确认后删除；被账单等引用时后端返回业务错误，由请求层提示 */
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

/** 页面挂载时加载分类数据 */
onMounted(load)

/** 切换收入 / 支出页签后表格数据重建，需重新应用展开状态 */
watch(activeType, async () => {
  await nextTick()
  applyExpandState()
})

/** 树数据更新后，若当前为收起状态则保持收起（避免增删 / 移动后自动展开） */
watch(tree, async () => {
  await nextTick()
  if (!expandAll.value) applyExpandState()
})
</script>

<template>
  <div class="categories">
    <!-- 区块：页头（标题描述 + 刷新 / 新增入口） -->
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

    <!-- 区块：统计卡片（总数 / 一级 / 二级 / 已禁用） -->
    <div class="summary-grid">
      <div v-for="item in stats" :key="item.label" class="summary-card">
        <span class="summary-card__label">{{ item.label }}</span>
        <span class="summary-card__value money" :style="{ color: item.color }">{{ item.value }}</span>
      </div>
    </div>

    <!-- 区块：分类列表（类型切换 + 展开收起 + 树形表格） -->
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

    <!-- 区块：分类新增 / 编辑弹窗（名称 / 类型 / 父分类 / 图标 / 颜色 / 排序 / 状态） -->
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

<script setup lang="ts">
/**
 * 定期账单页
 *
 * 职责：管理定期账单规则——规则列表展示、新增/编辑/删除规则、暂停/恢复规则、
 * 手动「立即生成」账单，以及在抽屉中查看规则已生成的账单记录。
 * 数据来源：/api 定期账单相关接口（listRecurringBills / createRecurringBill /
 * updateRecurringBill / deleteRecurringBill / toggleRecurringBill /
 * runRecurringBill / listRecurringBillRecords）。
 * 业务口径：周期类型 cycleType 1=每天 2=每周 3=每月 4=每年；
 * 启用中的规则由后端定时任务到期自动生成账单，也可手动「立即生成」；
 * 暂停的规则不再自动生成，可随时恢复。
 * 关键交互：手动生成成功后调用 appStore.bumpBills() 递增 billVersion，
 * 通知依赖账单数据的其他页面刷新。
 */
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import dayjs from 'dayjs'
import {
  createRecurringBill,
  deleteRecurringBill,
  listRecurringBillRecords,
  listRecurringBills,
  runRecurringBill,
  toggleRecurringBill,
  updateRecurringBill,
} from '@/api/recurring'
import { useAppStore } from '@/stores/app'
import { useDictStore } from '@/stores/dict'
import type { Bill, BillType, Category, CycleType, RecurringBill, RecurringBillForm } from '@/types'
import { BILL_TYPE, cycleTypeOptions } from '@/utils/dict'
import { formatDateTime, formatMoney, today } from '@/utils/format'
import PageHeader from '@/components/PageHeader.vue'
import CategoryIcon from '@/components/CategoryIcon.vue'

/** 新增/编辑定期规则弹窗的表单状态 */
interface RecurringFormState {
  name: string
  type: BillType
  amount: number | undefined
  categoryId: number | undefined
  accountId: number | undefined
  cycleType: CycleType
  startDate: string
  endDate: string | null
  remark: string
  status: boolean
}

/** 规则列表状态筛选：全部 / 启用中 / 已暂停 */
type StatusFilter = 'all' | 'enabled' | 'paused'

const dict = useDictStore()
const appStore = useAppStore()

const loading = ref(true)
const loadError = ref(false)
/** 全部定期规则（含已暂停的） */
const recurringRules = ref<RecurringBill[]>([])
const statusFilter = ref<StatusFilter>('all')
const keyword = ref('')
/** 正在切换暂停/恢复的规则 id，用于给对应开关显示 loading */
const togglingId = ref<number | null>(null)
/** 正在手动生成的规则 id，用于给对应按钮显示 loading */
const runningId = ref<number | null>(null)

const formRef = ref<FormInstance>()
const dialogVisible = ref(false)
const submitting = ref(false)
/** 正在编辑的规则 id，null 表示新增 */
const editingId = ref<number | null>(null)

const drawerVisible = ref(false)
/** 当前正在查看生成记录的规则 */
const activeRule = ref<RecurringBill | null>(null)
const records = ref<Bill[]>([])
const recordLoading = ref(false)
const recordError = ref(false)
const recordPage = ref(1)
const recordSize = 10
const recordTotal = ref(0)

/** 弹窗表单数据，新增时重置为默认值，编辑时回填规则数据 */
const form = reactive<RecurringFormState>({
  name: '',
  type: BILL_TYPE.EXPENSE,
  amount: undefined,
  categoryId: undefined,
  accountId: undefined,
  cycleType: 3,
  startDate: today(),
  endDate: null,
  remark: '',
  status: true,
})

/** 表单校验规则：金额必须大于 0，结束日期不能早于开始日期 */
const formRules: FormRules<RecurringFormState> = {
  name: [
    { required: true, message: '请输入规则名称', trigger: 'blur' },
    { max: 30, message: '规则名称不能超过 30 个字符', trigger: 'blur' },
  ],
  amount: [
    {
      validator: (_rule, value: number | undefined, callback) => {
        if (!value || Number(value) <= 0) callback(new Error('请输入大于 0 的金额'))
        else callback()
      },
      trigger: 'blur',
    },
  ],
  categoryId: [{ required: true, message: '请选择分类', trigger: 'change' }],
  accountId: [{ required: true, message: '请选择账户', trigger: 'change' }],
  cycleType: [{ required: true, message: '请选择重复周期', trigger: 'change' }],
  startDate: [{ required: true, message: '请选择开始日期', trigger: 'change' }],
  endDate: [
    {
      validator: (_rule, value: string | null | undefined, callback) => {
        if (value && form.startDate && dayjs(value).isBefore(dayjs(form.startDate), 'day')) {
          callback(new Error('结束日期不能早于开始日期'))
        } else {
          callback()
        }
      },
      trigger: 'change',
    },
  ],
}

const isEdit = computed(() => editingId.value !== null)
const dialogTitle = computed(() => (isEdit.value ? '编辑定期规则' : '新增定期规则'))
const drawerTitle = computed(() =>
  activeRule.value ? `生成记录 · ${activeRule.value.name}` : '生成记录',
)
/** 弹窗分类下拉的分组分类树，随表单账单类型（支出/收入）切换 */
const categoryGroups = computed<Category[]>(() => dict.categoryTree(form.type))

/** 经状态筛选与名称关键词搜索后的规则列表 */
const filteredRules = computed(() => {
  const text = keyword.value.trim()
  return recurringRules.value.filter((rule) => {
    if (statusFilter.value === 'enabled' && !rule.status) return false
    if (statusFilter.value === 'paused' && rule.status) return false
    return text ? rule.name.includes(text) : true
  })
})

/** 顶部统计：规则总数 / 启用中 / 已暂停 / 启用规则的最近一次下次生成日期 */
const stats = computed(() => {
  const total = recurringRules.value.length
  const enabled = recurringRules.value.filter((rule) => rule.status).length
  const nextDate = recurringRules.value
    .filter((rule) => rule.status && rule.nextDate)
    .map((rule) => rule.nextDate as string)
    .sort()[0]
  return { total, enabled, paused: total - enabled, nextDate: nextDate ?? '' }
})

/** 周期类型转可读文案，如「每月」 */
function cycleLabel(cycle: CycleType): string {
  return cycleTypeOptions.find((item) => item.value === cycle)?.label ?? '每月'
}

/** 按分类 id 取分类图标 */
function categoryIcon(id: number): string | null {
  return dict.categoryMap.get(id)?.icon ?? null
}

/** 按分类 id 取分类颜色 */
function categoryColor(id: number): string | null {
  return dict.categoryMap.get(id)?.color ?? null
}

/** 取该账单类型下的默认可选分类 id：优先第一个子分类，无子级则取顶级分类 */
function firstCategoryId(type: BillType): number | undefined {
  const tree = dict.categoryTree(type)
  const first = tree[0]
  if (!first) return undefined
  return first.children && first.children.length > 0 ? first.children[0]?.id : first.id
}

/** 结束日期选择器约束：不能早于开始日期 */
function disabledEndDate(date: Date): boolean {
  if (!form.startDate) return false
  return dayjs(date).isBefore(dayjs(form.startDate), 'day')
}

/** 加载定期规则列表 */
async function load(): Promise<void> {
  loading.value = true
  loadError.value = false
  try {
    recurringRules.value = await listRecurringBills()
  } catch {
    recurringRules.value = []
    loadError.value = true
  } finally {
    loading.value = false
  }
}

/** 清空状态筛选与搜索关键词 */
function resetFilter(): void {
  statusFilter.value = 'all'
  keyword.value = ''
}

/** 重置表单为默认值：账户优先取用户偏好设置，其次取第一个可用账户 */
function resetForm(): void {
  form.name = ''
  form.type = BILL_TYPE.EXPENSE
  form.amount = undefined
  form.categoryId = firstCategoryId(BILL_TYPE.EXPENSE)
  form.accountId = appStore.preferences.defaultAccountId ?? dict.activeAccounts[0]?.id
  form.cycleType = 3
  form.startDate = today()
  form.endDate = null
  form.remark = ''
  form.status = true
}

/** 用规则已有数据回填表单 */
function fillForm(rule: RecurringBill): void {
  form.name = rule.name
  form.type = rule.type
  form.amount = rule.amount
  form.categoryId = rule.categoryId
  form.accountId = rule.accountId
  form.cycleType = rule.cycleType
  form.startDate = rule.startDate
  form.endDate = rule.endDate
  form.remark = rule.remark ?? ''
  form.status = rule.status
}

/** 打开新增弹窗：确保字典数据已加载，重置表单并清除校验状态 */
async function openCreate(): Promise<void> {
  await dict.loadAll().catch(() => undefined)
  editingId.value = null
  resetForm()
  dialogVisible.value = true
  await nextTick()
  formRef.value?.clearValidate()
}

/** 打开编辑弹窗：确保字典数据已加载，回填规则数据并清除校验状态 */
async function openEdit(rule: RecurringBill): Promise<void> {
  await dict.loadAll().catch(() => undefined)
  editingId.value = rule.id
  fillForm(rule)
  dialogVisible.value = true
  await nextTick()
  formRef.value?.clearValidate()
}

/** 提交规则表单：校验通过后按 editingId 决定创建或更新 */
async function submit(): Promise<void> {
  if (submitting.value) return
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  submitting.value = true
  try {
    const payload: RecurringBillForm = {
      name: form.name.trim(),
      type: form.type,
      amount: Number(form.amount),
      categoryId: form.categoryId as number,
      accountId: form.accountId as number,
      cycleType: form.cycleType,
      startDate: form.startDate,
      endDate: form.endDate || null,
      remark: form.remark.trim() || null,
      status: form.status,
    }
    if (editingId.value !== null) {
      await updateRecurringBill(editingId.value, payload)
      ElMessage.success('规则已更新')
    } else {
      await createRecurringBill(payload)
      ElMessage.success('规则已创建')
    }
    dialogVisible.value = false
    await load()
  } catch {
    // 请求拦截器已统一提示错误信息
  } finally {
    submitting.value = false
  }
}

/** 暂停/恢复规则：先本地更新状态，失败时重新加载列表还原 */
async function handleToggle(
  rule: RecurringBill,
  value: string | number | boolean,
): Promise<void> {
  const nextStatus = Boolean(value)
  togglingId.value = rule.id
  try {
    await toggleRecurringBill(rule.id, nextStatus)
    rule.status = nextStatus
    ElMessage.success(nextStatus ? '规则已恢复' : '规则已暂停')
  } catch {
    await load()
  } finally {
    togglingId.value = null
  }
}

/** 手动生成一笔账单；成功后通知全局刷新账单数据，记录抽屉打开时同步刷新 */
async function handleRun(rule: RecurringBill): Promise<void> {
  // 记住抽屉当前查看的规则，列表重载后用最新数据替换 activeRule
  const activeId = drawerVisible.value ? activeRule.value?.id : undefined
  runningId.value = rule.id
  try {
    const bill = await runRecurringBill(rule.id)
    ElMessage.success(
      `已生成 ${bill.billDate} 的账单，金额 ¥${formatMoney(bill.amount)}`,
    )
    appStore.bumpBills()
    await load()
    if (activeId !== undefined) {
      const fresh = recurringRules.value.find((item) => item.id === activeId)
      if (fresh) activeRule.value = fresh
      await loadRecords()
    }
  } catch {
    // 请求拦截器已统一提示错误信息
  } finally {
    runningId.value = null
  }
}

/** 删除规则（带二次确认）；历史账单保留，仅停止自动生成 */
async function handleDelete(rule: RecurringBill): Promise<void> {
  try {
    await ElMessageBox.confirm(
      `确定删除规则「${rule.name}」吗？删除后将不再自动生成账单，历史账单会保留。`,
      '删除定期规则',
      {
        type: 'warning',
        confirmButtonText: '删除',
        cancelButtonText: '取消',
        confirmButtonClass: 'el-button--danger',
      },
    )
  } catch {
    return
  }
  try {
    await deleteRecurringBill(rule.id)
    ElMessage.success('规则已删除')
    if (activeRule.value?.id === rule.id) drawerVisible.value = false
    await load()
  } catch {
    // 请求拦截器已统一提示错误信息
  }
}

/** 分页加载当前规则已生成的账单记录 */
async function loadRecords(): Promise<void> {
  const rule = activeRule.value
  if (!rule) return
  recordLoading.value = true
  recordError.value = false
  try {
    const result = await listRecurringBillRecords(rule.id, {
      page: recordPage.value,
      size: recordSize,
    })
    records.value = result.records
    recordTotal.value = result.total
  } catch {
    records.value = []
    recordTotal.value = 0
    recordError.value = true
  } finally {
    recordLoading.value = false
  }
}

/** 打开生成记录抽屉并加载第一页记录 */
async function openRecords(rule: RecurringBill): Promise<void> {
  activeRule.value = rule
  drawerVisible.value = true
  recordPage.value = 1
  records.value = []
  recordTotal.value = 0
  await loadRecords()
}

/** 记录分页切换 */
function handleRecordPageChange(page: number): void {
  recordPage.value = page
  void loadRecords()
}

/** 抽屉关闭后清理规则与记录状态 */
function handleDrawerClosed(): void {
  activeRule.value = null
  records.value = []
  recordTotal.value = 0
}

/** 弹窗关闭后重置编辑 id */
function handleDialogClosed(): void {
  editingId.value = null
}

// 切换账单类型时，若当前选中分类不属于新类型，重置为该类型的默认可选分类
watch(
  () => form.type,
  () => {
    const category = form.categoryId ? dict.categoryMap.get(form.categoryId) : undefined
    if (!category || category.type !== form.type) {
      form.categoryId = firstCategoryId(form.type)
    }
  },
)

// 首次加载：并行加载字典（分类/账户）与规则列表
onMounted(async () => {
  await Promise.all([dict.loadAll().catch(() => undefined), load()])
})
</script>

<template>
  <div class="recurring">
    <!-- 区块：页头（刷新 / 新增规则） -->
    <PageHeader title="定期账单" desc="自动记录重复性收支，把固定开销交给规则">
      <template #actions>
        <el-button :loading="loading" @click="load">
          <el-icon><Refresh /></el-icon>
          <span>刷新</span>
        </el-button>
        <el-button type="primary" @click="openCreate">
          <el-icon><Plus /></el-icon>
          <span>新增规则</span>
        </el-button>
      </template>
    </PageHeader>

    <!-- 区块：定期账单生成机制说明 -->
    <el-alert
      class="recurring-alert"
      type="info"
      :closable="false"
      show-icon
      title="规则到期后由后端定时任务自动生成账单；你也可以手动点“立即生成”验证规则"
    />

    <!-- 区块：规则统计条 -->
    <div class="stat-strip">
      <div class="stat-strip__item">
        <span class="stat-strip__label">规则总数</span>
        <span class="stat-strip__value">{{ stats.total }}</span>
      </div>
      <div class="stat-strip__item">
        <span class="stat-strip__label">启用中</span>
        <span class="stat-strip__value text-income">{{ stats.enabled }}</span>
      </div>
      <div class="stat-strip__item">
        <span class="stat-strip__label">已暂停</span>
        <span class="stat-strip__value text-muted">{{ stats.paused }}</span>
      </div>
      <div class="stat-strip__item">
        <span class="stat-strip__label">下次最近生成</span>
        <span class="stat-strip__value stat-strip__value--date">
          {{ stats.nextDate || '暂无' }}
        </span>
      </div>
    </div>

    <!-- 区块：筛选工具栏（状态筛选 / 名称搜索） -->
    <div class="toolbar">
      <el-radio-group v-model="statusFilter">
        <el-radio-button value="all">全部</el-radio-button>
        <el-radio-button value="enabled">启用中</el-radio-button>
        <el-radio-button value="paused">已暂停</el-radio-button>
      </el-radio-group>

      <el-input v-model="keyword" class="toolbar__search" placeholder="搜索规则名称" clearable>
        <template #prefix>
          <el-icon><Search /></el-icon>
        </template>
      </el-input>

      <span class="toolbar__count">共 {{ filteredRules.length }} 条规则</span>
    </div>

    <!-- 区块：规则卡片列表（含加载失败与无数据空态） -->
    <div v-loading="loading" class="rules-wrap">
      <div v-if="filteredRules.length" class="rules-grid">
        <article
          v-for="rule in filteredRules"
          :key="rule.id"
          class="rule-card"
          :class="{ 'is-paused': !rule.status }"
        >
          <header class="rule-card__head">
            <div class="rule-card__title-wrap">
              <h3 class="rule-card__title">{{ rule.name }}</h3>
              <div class="rule-card__tags">
                <el-tag
                  size="small"
                  effect="light"
                  :type="rule.type === BILL_TYPE.INCOME ? 'success' : 'danger'"
                >
                  {{ rule.type === BILL_TYPE.INCOME ? '收入' : '支出' }}
                </el-tag>
                <el-tag size="small" type="info" effect="plain">
                  {{ cycleLabel(rule.cycleType) }}
                </el-tag>
                <el-tag v-if="!rule.status" size="small" type="info" effect="dark">已暂停</el-tag>
              </div>
            </div>
            <el-switch
              :model-value="rule.status"
              :loading="togglingId === rule.id"
              @change="handleToggle(rule, $event)"
            />
          </header>

          <div
            class="rule-card__amount"
            :class="rule.type === BILL_TYPE.INCOME ? 'text-income' : 'text-expense'"
          >
            {{ rule.type === BILL_TYPE.INCOME ? '+' : '-' }}¥{{ formatMoney(rule.amount) }}
          </div>

          <div class="rule-card__meta">
            <div class="rule-card__meta-row">
              <span class="rule-card__label">分类</span>
              <span class="rule-card__value">
                <CategoryIcon
                  size="small"
                  :icon="categoryIcon(rule.categoryId)"
                  :color="categoryColor(rule.categoryId)"
                />
                <span>{{ rule.categoryName || dict.categoryName(rule.categoryId) }}</span>
              </span>
            </div>
            <div class="rule-card__meta-row">
              <span class="rule-card__label">账户</span>
              <span class="rule-card__value">
                {{ rule.accountName || dict.accountName(rule.accountId) }}
              </span>
            </div>
            <div class="rule-card__meta-row">
              <span class="rule-card__label">开始日期</span>
              <span class="rule-card__value">{{ rule.startDate }}</span>
            </div>
            <div v-if="rule.endDate" class="rule-card__meta-row">
              <span class="rule-card__label">结束日期</span>
              <span class="rule-card__value">{{ rule.endDate }}</span>
            </div>
            <div class="rule-card__meta-row">
              <span class="rule-card__label">下次生成</span>
              <span class="rule-card__value rule-card__value--next">
                {{ rule.nextDate || '—' }}
              </span>
            </div>
          </div>

          <footer class="rule-card__footer">
            <el-button link size="small" @click="openRecords(rule)">查看记录</el-button>
            <el-button
              link
              size="small"
              type="primary"
              :loading="runningId === rule.id"
              @click="handleRun(rule)"
            >
              立即生成
            </el-button>
            <el-button link size="small" @click="openEdit(rule)">编辑</el-button>
            <el-button link size="small" type="danger" @click="handleDelete(rule)">删除</el-button>
          </footer>
        </article>
      </div>

      <el-empty
        v-else-if="!loading && loadError"
        description="定期规则加载失败，请稍后重试"
        :image-size="80"
      >
        <el-button type="primary" @click="load">重新加载</el-button>
      </el-empty>

      <el-empty
        v-else-if="!loading"
        :description="recurringRules.length ? '没有符合条件的规则' : '还没有定期规则，先加一条固定收支吧'"
        :image-size="80"
      >
        <el-button v-if="recurringRules.length" @click="resetFilter">清空筛选</el-button>
        <el-button v-else type="primary" @click="openCreate">新增规则</el-button>
      </el-empty>
    </div>

    <!-- 区块：新增/编辑规则弹窗 -->
    <el-dialog
      v-model="dialogVisible"
      :title="dialogTitle"
      width="560px"
      align-center
      destroy-on-close
      body-class="recurring-dialog-body"
      @closed="handleDialogClosed"
    >
      <el-form
        ref="formRef"
        :model="form"
        :rules="formRules"
        label-position="top"
        @submit.prevent="submit"
      >
        <el-form-item prop="name" label="规则名称">
          <el-input
            v-model="form.name"
            maxlength="30"
            show-word-limit
            placeholder="如：每月工资、房租、水电费、视频会员"
          />
        </el-form-item>

        <el-form-item prop="type" label="类型">
          <el-radio-group v-model="form.type">
            <el-radio-button :value="BILL_TYPE.EXPENSE">支出</el-radio-button>
            <el-radio-button :value="BILL_TYPE.INCOME">收入</el-radio-button>
          </el-radio-group>
        </el-form-item>

        <el-form-item prop="amount" label="金额">
          <el-input-number
            v-model="form.amount"
            :min="0.01"
            :max="99999999"
            :precision="2"
            :step="10"
            :controls="false"
            placeholder="0.00"
            style="width: 100%"
          />
        </el-form-item>

        <el-form-item prop="categoryId" label="分类">
          <el-select
            v-model="form.categoryId"
            placeholder="请选择分类"
            filterable
            style="width: 100%"
          >
            <template v-for="root in categoryGroups" :key="root.id">
              <el-option-group v-if="root.children && root.children.length" :label="root.name">
                <el-option
                  v-for="child in root.children"
                  :key="child.id"
                  :label="child.name"
                  :value="child.id"
                >
                  <div class="select-option">
                    <CategoryIcon size="small" :icon="child.icon" :color="child.color" />
                    <span>{{ child.name }}</span>
                  </div>
                </el-option>
              </el-option-group>
              <el-option v-else :label="root.name" :value="root.id">
                <div class="select-option">
                  <CategoryIcon size="small" :icon="root.icon" :color="root.color" />
                  <span>{{ root.name }}</span>
                </div>
              </el-option>
            </template>
          </el-select>
        </el-form-item>

        <el-form-item prop="accountId" label="账户">
          <el-select v-model="form.accountId" placeholder="请选择账户" style="width: 100%">
            <el-option
              v-for="account in dict.activeAccounts"
              :key="account.id"
              :label="account.name"
              :value="account.id"
            />
          </el-select>
        </el-form-item>

        <el-form-item prop="cycleType" label="重复周期">
          <el-select v-model="form.cycleType" style="width: 100%">
            <el-option
              v-for="option in cycleTypeOptions"
              :key="option.value"
              :label="option.label"
              :value="option.value"
            />
          </el-select>
        </el-form-item>

        <div class="dialog-row">
          <el-form-item class="dialog-col" prop="startDate" label="开始日期">
            <el-date-picker
              v-model="form.startDate"
              type="date"
              value-format="YYYY-MM-DD"
              :clearable="false"
              :editable="false"
              placeholder="选择开始日期"
              style="width: 100%"
            />
          </el-form-item>
          <el-form-item class="dialog-col" prop="endDate" label="结束日期">
            <el-date-picker
              v-model="form.endDate"
              type="date"
              value-format="YYYY-MM-DD"
              :editable="false"
              :disabled-date="disabledEndDate"
              placeholder="可选，长期有效"
              style="width: 100%"
            />
          </el-form-item>
        </div>

        <el-form-item label="备注">
          <el-input
            v-model="form.remark"
            maxlength="100"
            show-word-limit
            placeholder="补充说明，如扣款账户、缴费周期等（可选）"
          />
        </el-form-item>

        <div class="dialog-switch">
          <div>
            <div class="dialog-switch__title">启用规则</div>
            <div class="dialog-switch__sub">暂停后不再自动生成账单，可随时恢复</div>
          </div>
          <el-switch v-model="form.status" />
        </div>
      </el-form>

      <template #footer>
        <div class="dialog-footer">
          <el-button @click="dialogVisible = false">取消</el-button>
          <el-button type="primary" :loading="submitting" @click="submit">
            {{ isEdit ? '保存修改' : '保存' }}
          </el-button>
        </div>
      </template>
    </el-dialog>

    <!-- 区块：生成记录抽屉（规则概况 + 账单记录分页表格） -->
    <el-drawer
      v-model="drawerVisible"
      :title="drawerTitle"
      size="min(520px, 92vw)"
      @closed="handleDrawerClosed"
    >
      <div v-if="activeRule" class="record-meta">
        <div class="record-meta__item">
          <div class="record-meta__label">金额</div>
          <div
            class="record-meta__value"
            :class="activeRule.type === BILL_TYPE.INCOME ? 'text-income' : 'text-expense'"
          >
            ¥{{ formatMoney(activeRule.amount) }}
          </div>
        </div>
        <div class="record-meta__item">
          <div class="record-meta__label">周期</div>
          <div class="record-meta__value">{{ cycleLabel(activeRule.cycleType) }}</div>
        </div>
        <div class="record-meta__item">
          <div class="record-meta__label">下次生成</div>
          <div class="record-meta__value">{{ activeRule.nextDate || '—' }}</div>
        </div>
      </div>

      <el-table v-loading="recordLoading" :data="records" size="default">
        <el-table-column prop="billDate" label="账单日期" width="100" />
        <el-table-column label="金额" width="110" align="right">
          <template #default="{ row }">
            <span
              class="money"
              :class="row.type === BILL_TYPE.INCOME ? 'text-income' : 'text-expense'"
            >
              {{ row.type === BILL_TYPE.INCOME ? '+' : '-' }}¥{{ formatMoney(row.amount) }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="备注" min-width="120" show-overflow-tooltip>
          <template #default="{ row }">{{ row.remark || '无备注' }}</template>
        </el-table-column>
        <el-table-column label="创建时间" width="150">
          <template #default="{ row }">
            <span class="text-muted">{{ formatDateTime(row.createTime) }}</span>
          </template>
        </el-table-column>
        <template #empty>
          <el-empty
            :description="recordError ? '生成记录加载失败，请稍后重试' : '该规则还没有生成过账单'"
            :image-size="72"
          >
            <el-button v-if="recordError" size="small" @click="loadRecords">重新加载</el-button>
          </el-empty>
        </template>
      </el-table>

      <div v-if="recordTotal > 0" class="record-footer">
        <el-pagination
          :current-page="recordPage"
          :page-size="recordSize"
          :total="recordTotal"
          layout="total, prev, pager, next"
          small
          background
          @current-change="handleRecordPageChange"
        />
      </div>
    </el-drawer>
  </div>
</template>

<style scoped lang="scss">
.recurring {
  max-width: 1560px;
  margin: 0 auto;
}

.recurring-alert {
  margin-bottom: 16px;
  border-radius: 12px;
}

.stat-strip {
  @include card;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  padding: 14px;
  margin-bottom: 16px;

  @include mobile {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  &__item {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 12px 14px;
    border-radius: 12px;
    background: var(--mf-panel-soft);
  }

  &__label {
    font-size: 12px;
    color: var(--mf-text-muted);
  }

  &__value {
    font-size: 20px;
    font-weight: 700;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;

    &--date {
      font-size: 16px;
      color: var(--mf-brand);
    }
  }
}

.toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 16px;

  &__search {
    width: 240px;

    @include mobile {
      width: 100%;
    }
  }

  &__count {
    margin-left: auto;
    font-size: 12px;
    color: var(--mf-text-muted);

    @include mobile {
      margin-left: 0;
    }
  }
}

.rules-wrap {
  min-height: 240px;
}

.rules-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;

  @include tablet {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @include mobile {
    grid-template-columns: minmax(0, 1fr);
  }
}

.rule-card {
  @include card;
  display: flex;
  flex-direction: column;
  padding: 18px;
  transition: transform 0.2s ease, box-shadow 0.2s ease, opacity 0.2s ease;

  &:hover {
    transform: translateY(-2px);
    box-shadow: 0 14px 34px rgba(15, 23, 42, 0.1);
  }

  &.is-paused {
    opacity: 0.62;

    &:hover {
      opacity: 0.9;
    }
  }

  &__head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  &__title-wrap {
    min-width: 0;
  }

  &__title {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    @include ellipsis;
  }

  &__tags {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
  }

  &__amount {
    margin: 16px 0 14px;
    font-size: 26px;
    font-weight: 700;
    line-height: 1.15;
    letter-spacing: -0.5px;
  }

  &__meta {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 12px 0;
    border-top: 1px dashed var(--mf-border);
    border-bottom: 1px dashed var(--mf-border);
  }

  &__meta-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: 12px;
  }

  &__label {
    flex-shrink: 0;
    color: var(--mf-text-muted);
  }

  &__value {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    color: var(--mf-text-secondary);
    @include ellipsis;

    &--next {
      color: var(--mf-brand);
      font-weight: 500;
    }
  }

  &__footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 2px;
    flex-wrap: wrap;
    margin-top: 10px;
  }
}

.dialog-row {
  display: flex;
  gap: 12px;
}

.dialog-col {
  flex: 1;
  min-width: 0;
}

.dialog-switch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--mf-panel-soft);

  &__title {
    font-size: 13px;
    font-weight: 600;
  }

  &__sub {
    margin-top: 3px;
    font-size: 12px;
    color: var(--mf-text-muted);
  }
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.select-option {
  display: flex;
  align-items: center;
  gap: 8px;
}

:global(.recurring-dialog-body) {
  max-height: 64vh;
  overflow-y: auto;
  padding-right: 6px;
}

.record-meta {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 16px;

  &__item {
    padding: 10px 12px;
    border-radius: 12px;
    background: var(--mf-panel-soft);
  }

  &__label {
    font-size: 12px;
    color: var(--mf-text-muted);
  }

  &__value {
    margin-top: 4px;
    font-size: 15px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
}

.record-footer {
  display: flex;
  justify-content: flex-end;
  margin-top: 14px;
}
</style>

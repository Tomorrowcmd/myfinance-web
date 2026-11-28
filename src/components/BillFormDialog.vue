<script setup lang="ts">
/**
 * BillFormDialog 账单表单弹窗组件
 *
 * 承担新增账单、编辑账单、复制记账三种模式的表单录入与提交。
 * 内部维护表单状态与校验规则，调用后端创建/更新账单接口，
 * 保存成功后触发 saved 事件并通过 appStore.bumpBills() 通知全局刷新账单数据。
 *
 * @props modelValue 弹窗显隐（支持 v-model）；
 *        bill 待编辑/复制的账单，不传则为新增；
 *        defaultType 新增时的默认账单类型（1 收入 / 2 支出，默认支出）；
 *        mode 显式指定模式，缺省按是否传入 bill 自动推断
 * @emits update:modelValue 弹窗显隐变化
 * @emits saved 保存成功后触发，携带后端返回的账单对象
 */
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import dayjs from 'dayjs'
import { createBill, updateBill } from '@/api/bill'
import { useDictStore } from '@/stores/dict'
import { useAppStore } from '@/stores/app'
import type { Bill, BillType, Category } from '@/types'
import { BILL_TYPE } from '@/utils/dict'
import CategoryIcon from './CategoryIcon.vue'

/** 表单状态：账单类型、金额、分类、账户、日期与备注 */
interface BillFormState {
  type: BillType
  amount: number | undefined
  categoryId: number | undefined
  accountId: number | undefined
  billDate: string
  remark: string
}

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    bill?: Bill | null
    defaultType?: BillType
    mode?: 'create' | 'edit' | 'copy'
  }>(),
  { bill: null, defaultType: 2, mode: undefined },
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: [bill: Bill]
}>()

const dict = useDictStore()
const appStore = useAppStore()
const formRef = ref<FormInstance>()
const submitting = ref(false)

/** 弹窗显隐双向绑定：读自 modelValue，写时向父组件派发更新 */
const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
})

/** 表单数据：默认支出类型、日期为今天，打开弹窗时会按需重置或回填 */
const form = reactive<BillFormState>({
  type: 2,
  amount: undefined,
  categoryId: undefined,
  accountId: undefined,
  billDate: dayjs().format('YYYY-MM-DD'),
  remark: '',
})

/** 表单校验规则：金额必须大于 0，分类/账户/日期必填 */
const rules: FormRules<BillFormState> = {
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
  billDate: [{ required: true, message: '请选择日期', trigger: 'change' }],
}

/** 实际生效模式：未显式指定时，传入 bill 视为编辑，否则为新增 */
const effectiveMode = computed(() => props.mode ?? (props.bill ? 'edit' : 'create'))
/** 是否为编辑模式（复制记账走新增接口） */
const isEdit = computed(() => effectiveMode.value === 'edit')
/** 弹窗标题随模式变化 */
const dialogTitle = computed(() => {
  if (effectiveMode.value === 'edit') return '编辑账单'
  if (effectiveMode.value === 'copy') return '复制记账'
  return '新增账单'
})

/** 当前账单类型对应的分类选项（两级树形结构，用于分组下拉） */
const categoryGroups = computed<Category[]>(() => dict.categoryTree(form.type))

/** 取指定类型下第一个可选分类的 id（优先第一个一级分类的首个子分类） */
function firstCategoryId(type: BillType): number | undefined {
  const tree = dict.categoryTree(type)
  const first = tree[0]
  if (!first) return undefined
  return first.children && first.children.length > 0 ? first.children[0]?.id : first.id
}

/** 默认分类只落在可选中的叶子分类上（带子分类的一级分类不可直接记账） */
function resolveDefaultCategory(type: BillType, preferred?: number | null): number | undefined {
  if (preferred) {
    const category = dict.categoryMap.get(preferred)
    if (category && category.type === type) {
      const children = dict.categories.filter((item) => item.parentId === category.id && item.status)
      return children.length > 0 ? children[0]?.id : category.id
    }
  }
  return firstCategoryId(type)
}

/**
 * 重置表单为初始状态（新增模式打开时调用）：
 * 账户取用户偏好中的默认账户，分类取偏好默认分类，均无则取各自第一项
 */
function resetForm(): void {
  const type = props.defaultType ?? 2
  form.type = type
  form.amount = undefined
  form.billDate = dayjs().format('YYYY-MM-DD')
  form.remark = ''
  form.accountId = appStore.preferences.defaultAccountId ?? dict.activeAccounts[0]?.id
  form.categoryId = resolveDefaultCategory(type, appStore.preferences.defaultCategoryId)
}

/** 用已有账单回填表单（编辑 / 复制记账模式打开时调用） */
function fillForm(bill: Bill): void {
  form.type = bill.type
  form.amount = bill.amount
  form.categoryId = bill.categoryId
  form.accountId = bill.accountId
  form.billDate = bill.billDate
  form.remark = bill.remark ?? ''
}

// 监听弹窗打开：先确保账户/分类字典数据已加载，
// 再按模式回填或重置表单，最后清除上一次残留的校验提示
watch(
  () => props.modelValue,
  async (value) => {
    if (!value) return
    await dict.loadAll()
    if (props.bill) fillForm(props.bill)
    else resetForm()
    await nextTick()
    formRef.value?.clearValidate()
  },
  { immediate: true },
)

// 切换收入/支出类型后，若当前所选分类不属于新类型，则重置为该类型首个分类
watch(
  () => form.type,
  () => {
    const category = form.categoryId ? dict.categoryMap.get(form.categoryId) : undefined
    if (!category || category.type !== form.type) {
      form.categoryId = firstCategoryId(form.type)
    }
  },
)

/** 校验并提交表单：编辑走更新接口，新增/复制走创建接口 */
async function submit(): Promise<void> {
  if (submitting.value) return
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  submitting.value = true
  try {
    // 组装提交参数：编辑时保留定期账单关联信息，新增时清空
    const payload = {
      type: form.type,
      amount: Number(form.amount),
      categoryId: form.categoryId as number,
      accountId: form.accountId as number,
      billDate: form.billDate,
      remark: form.remark.trim() || null,
      recurringBillId: isEdit.value ? (props.bill?.recurringBillId ?? null) : null,
      recurringDate: isEdit.value ? (props.bill?.recurringDate ?? null) : null,
    }
    // 按模式调用对应接口
    const saved = isEdit.value && props.bill
      ? await updateBill(props.bill.id, payload)
      : await createBill(payload)
    ElMessage.success(isEdit.value ? '账单已更新' : '记账成功')
    emit('saved', saved)
    // 递增全局账单版本号，监听方（账单列表、首页统计等）自动刷新
    appStore.bumpBills()
    visible.value = false
  } finally {
    submitting.value = false
  }
}

/** 弹窗完全关闭后重置表单字段，清理残留的校验状态 */
function handleClosed(): void {
  formRef.value?.resetFields()
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="dialogTitle"
    width="480px"
    align-center
    destroy-on-close
    class="bill-dialog"
    @closed="handleClosed"
  >
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-position="top"
      @submit.prevent="submit"
    >
      <div class="bill-dialog__type">
        <el-radio-group v-model="form.type" size="large">
          <el-radio-button :value="BILL_TYPE.EXPENSE">支出</el-radio-button>
          <el-radio-button :value="BILL_TYPE.INCOME">收入</el-radio-button>
        </el-radio-group>
      </div>

      <el-form-item prop="amount" label="金额">
        <el-input-number
          v-model="form.amount"
          class="bill-dialog__amount"
          :min="0.01"
          :max="99999999"
          :precision="2"
          :step="10"
          :controls="false"
          placeholder="0.00"
          @keyup.enter="submit"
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

      <div class="bill-dialog__row">
        <el-form-item prop="accountId" label="账户" class="bill-dialog__col">
          <el-select v-model="form.accountId" placeholder="请选择账户" style="width: 100%">
            <el-option
              v-for="account in dict.activeAccounts"
              :key="account.id"
              :label="account.name"
              :value="account.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item prop="billDate" label="日期" class="bill-dialog__col">
          <el-date-picker
            v-model="form.billDate"
            type="date"
            value-format="YYYY-MM-DD"
            placeholder="选择日期"
            style="width: 100%"
            :clearable="false"
          />
        </el-form-item>
      </div>

      <el-form-item label="备注">
        <el-input
          v-model="form.remark"
          maxlength="100"
          show-word-limit
          placeholder="记录这笔钱的用途（可选）"
        />
      </el-form-item>
    </el-form>

    <template #footer>
      <div class="bill-dialog__footer">
        <span class="bill-dialog__tip">按 Ctrl + Enter 可快速保存</span>
        <div>
          <el-button @click="visible = false">取消</el-button>
          <el-button type="primary" :loading="submitting" @click="submit">
            {{ isEdit ? '保存修改' : '保存' }}
          </el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped lang="scss">
.bill-dialog {
  &__type {
    display: flex;
    justify-content: center;
    margin-bottom: 18px;
  }

  &__amount {
    width: 100%;

    :deep(.el-input__inner) {
      height: 52px;
      font-size: 26px;
      font-weight: 700;
      text-align: left;
      font-variant-numeric: tabular-nums;
    }
  }

  &__row {
    display: flex;
    gap: 12px;
  }

  &__col {
    flex: 1;
    min-width: 0;
  }

  &__footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  &__tip {
    font-size: 12px;
    color: var(--mf-text-muted);
  }
}

.select-option {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>

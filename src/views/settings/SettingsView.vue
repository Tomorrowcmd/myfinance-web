<script setup lang="ts">
/**
 * 设置页（系统设置）
 *
 * 职责：以双栏卡片布局管理账号与应用设置：
 * - 个人信息：昵称与头像 URL 编辑，展示用户名与注册时间
 * - 修改密码：校验原密码、新密码（不少于 6 位）与确认密码一致性
 * - 记账偏好：默认货币 / 日期格式 / 默认账户 / 默认分类 / 预算超支提醒
 * - 外观主题：浅色 / 深色一键切换并同步持久化到服务端
 * - 数据管理：导出 / 导入 / 备份入口（跳转数据管理页）
 * - 系统信息：应用名称、版本、后端框架、数据库等
 * - 账号：退出登录（需二次确认）
 *
 * 数据来源：
 * - GET/POST /api/settings        读取与保存用户配置（key-value 形式）
 * - GET /api/settings/system      系统信息
 * - PUT /api/auth/password        修改密码
 * - 个人资料更新与登出经由 user store 完成
 *
 * 关键交互：
 * - 偏好与主题保存为服务端 key-value 配置，保存后刷新全局 appStore 偏好
 * - 页面初始化时并行加载字典、用户配置与系统信息
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import * as authApi from '@/api/auth'
import { getSystemInfo, listSettings, saveSettings } from '@/api/settings'
import type { SystemInfo } from '@/api/settings'
import type { Id, ThemeMode } from '@/types'
import { useAppStore } from '@/stores/app'
import { useDictStore } from '@/stores/dict'
import { useUserStore } from '@/stores/user'
import { formatDateTime, formatMoney } from '@/utils/format'
import { hexToRgba } from '@/utils/color'
import PageHeader from '@/components/PageHeader.vue'

const router = useRouter()
const appStore = useAppStore()
const dict = useDictStore()
const userStore = useUserStore()

/** 是否窄屏（窗口宽度小于 760px），用于决定系统信息描述列表的列数 */
const narrow = ref(false)

/** 模板中引用的只读数据统一转成 computed，避免直接访问 store / reactive 对象 */
const userProfile = computed(() => userStore.profile)
const avatarText = computed(() => userStore.avatarText)
const isDark = computed(() => appStore.isDark)
const currentTheme = computed(() => appStore.theme)
const activeAccounts = computed(() => dict.activeAccounts)

/** 可选的默认货币 */
const currencyOptions = [
  { label: '人民币 CNY', value: 'CNY' },
  { label: '美元 USD', value: 'USD' },
  { label: '欧元 EUR', value: 'EUR' },
  { label: '港币 HKD', value: 'HKD' },
  { label: '日元 JPY', value: 'JPY' },
]

/** 可选的日期展示格式 */
const dateFormatOptions = [
  { label: 'YYYY-MM-DD', value: 'YYYY-MM-DD' },
  { label: 'YYYY/MM/DD', value: 'YYYY/MM/DD' },
  { label: 'MM-DD-YYYY', value: 'MM-DD-YYYY' },
]

/** 主题卡片配置：浅色 / 深色 */
const themeOptions: { value: ThemeMode; label: string; desc: string; icon: string }[] = [
  { value: 'light', label: '浅色模式', desc: '明亮清爽，适合白天使用', icon: 'Sunny' },
  { value: 'dark', label: '深色模式', desc: '低亮度护眼，适合夜间使用', icon: 'Moon' },
]

/* ------------------------------ 个人信息 ------------------------------ */

/** 个人信息表单（昵称 + 头像 URL） */
const profileForm = ref({ nickname: '', avatar: '' })
/** 个人信息校验规则 */
const profileRules: FormRules = {
  nickname: [
    { required: true, message: '请输入昵称', trigger: 'blur' },
    { max: 20, message: '昵称不能超过 20 个字符', trigger: 'blur' },
  ],
}
const profileFormRef = ref<FormInstance>()
const profileSaving = ref(false)

/** 去除首尾空格后的头像地址；为空时 el-avatar 自动回退展示昵称首字 */
const avatarUrl = computed(() => profileForm.value.avatar.trim())
/** 格式化后的注册时间，缺失时展示「—」 */
const registerTime = computed(() => {
  const time = userStore.profile?.createTime
  return time ? formatDateTime(time) : '—'
})

/** 监听个人资料变化（如首次拉取完成后），同步回填表单 */
watch(
  () => userStore.profile,
  (user) => {
    profileForm.value.nickname = user?.nickname || ''
    profileForm.value.avatar = user?.avatar ?? ''
  },
  { immediate: true },
)

/** 校验并提交个人资料；成功后 user store 会更新全局资料 */
async function saveProfile(): Promise<void> {
  const instance = profileFormRef.value
  if (!instance) return
  try {
    await instance.validate()
  } catch {
    return
  }
  profileSaving.value = true
  try {
    await userStore.updateProfile({
      nickname: profileForm.value.nickname.trim(),
      avatar: profileForm.value.avatar.trim() || null,
    })
    ElMessage.success('个人资料已保存')
  } catch {
    // 错误提示由请求层统一处理
  } finally {
    profileSaving.value = false
  }
}

/* ------------------------------ 修改密码 ------------------------------ */

/** 修改密码表单 */
const passwordForm = ref({ oldPassword: '', newPassword: '', confirmPassword: '' })
const passwordFormRef = ref<FormInstance>()
const passwordSaving = ref(false)

/** 密码校验规则：必填、新密码不少于 6 位、确认密码需与新密码一致 */
const passwordRules: FormRules = {
  oldPassword: [{ required: true, message: '请输入原密码', trigger: 'blur' }],
  newPassword: [
    { required: true, message: '请输入新密码', trigger: 'blur' },
    { min: 6, message: '新密码长度不能少于 6 位', trigger: 'blur' },
  ],
  confirmPassword: [
    { required: true, message: '请再次输入新密码', trigger: 'blur' },
    {
      validator: (_rule: unknown, value: unknown, callback: (error?: string | Error) => void) => {
        if (value !== passwordForm.value.newPassword) {
          callback(new Error('两次输入的新密码不一致'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
}

/** 清空密码表单并移除校验状态 */
function resetPassword(): void {
  passwordForm.value.oldPassword = ''
  passwordForm.value.newPassword = ''
  passwordForm.value.confirmPassword = ''
  passwordFormRef.value?.clearValidate()
}

/** 提交修改密码；校验通过后调用接口，成功后清空表单 */
async function submitPassword(): Promise<void> {
  const instance = passwordFormRef.value
  if (!instance) return
  try {
    await instance.validate()
  } catch {
    return
  }
  passwordSaving.value = true
  try {
    await authApi.updatePassword({
      oldPassword: passwordForm.value.oldPassword,
      newPassword: passwordForm.value.newPassword,
    })
    ElMessage.success('密码修改成功，请牢记新密码')
    instance.resetFields()
  } catch {
    // 错误提示由请求层统一处理
  } finally {
    passwordSaving.value = false
  }
}

/* ------------------------------ 记账偏好 ------------------------------ */

/** 记账偏好表单状态 */
interface PreferenceFormState {
  currency: string
  defaultAccountId: Id | null
  defaultCategoryId: Id | null
  dateFormat: string
  budgetAlert: boolean
}

/** 偏好表单本地状态，加载服务端配置后回填；加载失败时保留全局偏好默认值 */
const preferenceForm = ref<PreferenceFormState>({
  currency: 'CNY',
  defaultAccountId: null,
  defaultCategoryId: null,
  dateFormat: 'YYYY-MM-DD',
  budgetAlert: true,
})

const preferenceSaving = ref(false)
const settingsLoading = ref(false)

/** 默认分类级联选择器选项：由支出分类树（至多两级）构建 */
const categoryOptions = computed(() =>
  dict.categoryTree(2).map((root) => {
    const children = (root.children ?? []).map((child) => ({
      value: child.id,
      label: child.name,
    }))
    return children.length
      ? { value: root.id, label: root.name, children }
      : { value: root.id, label: root.name }
  }),
)

/** 级联选择器配置：允许选择任意层级，仅抛出选中值而非完整路径 */
const cascaderProps = { checkStrictly: true, emitPath: false }

/** 从服务端加载用户配置并回填表单；接口不可用时回退到本地（appStore）默认值 */
async function loadSettings(): Promise<void> {
  settingsLoading.value = true
  try {
    const configs = await listSettings()
    // 将配置列表转为键值映射，便于按 configKey 取值
    const map = new Map(configs.map((item) => [item.configKey, item.configValue]))
    preferenceForm.value.currency = map.get('currency') || appStore.preferences.currency
    preferenceForm.value.dateFormat = map.get('dateFormat') || appStore.preferences.dateFormat
    preferenceForm.value.budgetAlert = map.get('budgetAlert') !== 'false'
    const accountId = Number(map.get('defaultAccountId'))
    preferenceForm.value.defaultAccountId =
      Number.isFinite(accountId) && accountId > 0 ? accountId : appStore.preferences.defaultAccountId
    const categoryId = Number(map.get('defaultCategoryId'))
    preferenceForm.value.defaultCategoryId =
      Number.isFinite(categoryId) && categoryId > 0 ? categoryId : appStore.preferences.defaultCategoryId
  } catch {
    // 配置接口不可用时保留本地默认值
  } finally {
    settingsLoading.value = false
  }
}

/** 批量保存记账偏好为 key-value 配置，成功后刷新全局偏好状态 */
async function savePreferences(): Promise<void> {
  preferenceSaving.value = true
  const form = preferenceForm.value
  try {
    await saveSettings([
      { configKey: 'currency', configValue: form.currency },
      {
        configKey: 'defaultAccountId',
        configValue: form.defaultAccountId ? String(form.defaultAccountId) : '',
      },
      {
        configKey: 'defaultCategoryId',
        configValue: form.defaultCategoryId ? String(form.defaultCategoryId) : '',
      },
      { configKey: 'dateFormat', configValue: form.dateFormat },
      { configKey: 'budgetAlert', configValue: form.budgetAlert ? 'true' : 'false' },
    ])
    await appStore.loadPreferences()
    ElMessage.success('记账偏好已保存')
  } catch {
    // 错误提示由请求层统一处理
  } finally {
    preferenceSaving.value = false
  }
}

/* ------------------------------ 外观主题 ------------------------------ */

const themeSaving = ref(false)

/** 切换主题：先本地应用，再持久化到服务端配置 */
async function selectTheme(value: ThemeMode): Promise<void> {
  if (appStore.theme === value || themeSaving.value) return
  appStore.setTheme(value)
  themeSaving.value = true
  try {
    await saveSettings([{ configKey: 'theme', configValue: value }])
    ElMessage.success(value === 'dark' ? '已切换到深色模式' : '已切换到浅色模式')
  } catch {
    // 错误提示由请求层统一处理
  } finally {
    themeSaving.value = false
  }
}

/* ------------------------------ 数据管理 ------------------------------ */

/** 数据管理入口卡片配置 */
interface DataAction {
  title: string
  desc: string
  icon: string
  color: string
}

/** 数据管理入口：导出 / 导入 / 备份，点击均跳转数据管理页 */
const dataActions: DataAction[] = [
  {
    title: '导出',
    desc: '按日期范围导出全部账单为 CSV 文件，便于存档或分析',
    icon: 'Download',
    color: '#3b82f6',
  },
  {
    title: '导入',
    desc: '从 CSV 文件批量导入历史账单，自动匹配账户与分类',
    icon: 'Upload',
    color: '#10b981',
  },
  {
    title: '备份',
    desc: '生成完整数据快照，需要时可恢复到任意备份时间点',
    icon: 'FolderOpened',
    color: '#8b5cf6',
  },
]

/** 跳转数据管理页 */
function goData(): void {
  router.push('/data')
}

/* ------------------------------ 系统信息 ------------------------------ */

/** 系统信息（应用名 / 版本 / 后端框架 / 数据库等）；为 null 时模板展示「—」 */
const systemInfo = ref<SystemInfo | null>(null)
const systemLoading = ref(false)

/** 加载系统信息；失败时置空由模板兜底展示 */
async function loadSystemInfo(): Promise<void> {
  systemLoading.value = true
  try {
    systemInfo.value = await getSystemInfo()
  } catch {
    systemInfo.value = null
  } finally {
    systemLoading.value = false
  }
}

/* ------------------------------ 退出登录 ------------------------------ */

const loggingOut = ref(false)

/** 退出登录：二次确认后清除登录态与字典缓存，跳转登录页 */
async function handleLogout(): Promise<void> {
  try {
    await ElMessageBox.confirm('退出后需要重新登录才能继续使用，本地数据不会丢失。', '退出登录', {
      type: 'warning',
      confirmButtonText: '退出登录',
      cancelButtonText: '取消',
    })
  } catch {
    return
  }
  loggingOut.value = true
  try {
    await userStore.logout()
    dict.reset()
    ElMessage.success('已退出登录')
    await router.replace('/login')
  } finally {
    loggingOut.value = false
  }
}

/* ------------------------------ 初始化 ------------------------------ */

/** 按窗口宽度判断窄屏，动态调整系统信息描述列表列数 */
function syncNarrow(): void {
  narrow.value = window.innerWidth < 760
}

/** 初始化：并行加载字典、用户配置与系统信息，随后拉取最新个人资料 */
onMounted(async () => {
  syncNarrow()
  window.addEventListener('resize', syncNarrow)
  await Promise.all([dict.loadAll(), loadSettings(), loadSystemInfo()])
  await userStore.fetchProfile()
})

/** 卸载时移除窗口尺寸监听 */
onBeforeUnmount(() => {
  window.removeEventListener('resize', syncNarrow)
})
</script>

<template>
  <div class="settings">
    <PageHeader title="系统设置" desc="管理个人资料、记账偏好与界面外观，所有设置都会保存到账号" />

    <div class="settings__grid">
      <!-- 区块：左列 -->
      <div class="settings__col">
        <!-- 区块：个人信息（昵称与头像编辑） -->
        <el-card class="section-card" shadow="never">
          <template #header>
            <div class="section-head">
              <div>
                <div class="section-head__title">个人信息</div>
                <div class="section-head__sub">昵称与头像会展示在侧边栏等位置</div>
              </div>
              <el-tag size="small" type="success" effect="plain" round>已登录</el-tag>
            </div>
          </template>

          <div class="profile">
            <div class="profile__avatar">
              <el-avatar :size="76" :src="avatarUrl" class="profile__avatar-img">
                {{ avatarText }}
              </el-avatar>
              <span class="profile__avatar-hint">支持图片 URL</span>
            </div>

            <div>
              <el-form
                ref="profileFormRef"
                :model="profileForm"
                :rules="profileRules"
                label-position="top"
                class="profile__form"
              >
                <el-form-item label="昵称" prop="nickname">
                  <el-input
                    v-model="profileForm.nickname"
                    maxlength="20"
                    show-word-limit
                    placeholder="请输入昵称"
                  />
                </el-form-item>
                <el-form-item label="头像 URL">
                  <el-input v-model="profileForm.avatar" clearable placeholder="https://example.com/avatar.png" />
                </el-form-item>
                <div class="profile__meta">
                  <span>用户名：{{ userProfile?.username ?? '—' }}</span>
                  <span>账号创建时间：{{ registerTime }}</span>
                </div>
                <div class="form-actions">
                  <el-button type="primary" :loading="profileSaving" @click="saveProfile">保存资料</el-button>
                </div>
              </el-form>
            </div>
          </div>
        </el-card>

        <!-- 区块：修改密码 -->
        <el-card class="section-card" shadow="never">
          <template #header>
            <div class="section-head">
              <div class="section-head__title">修改密码</div>
              <div class="section-head__sub">建议定期更换密码，长度不少于 6 位</div>
            </div>
          </template>

          <el-form
            ref="passwordFormRef"
            :model="passwordForm"
            :rules="passwordRules"
            label-position="top"
          >
            <el-form-item label="原密码" prop="oldPassword">
              <el-input
                v-model="passwordForm.oldPassword"
                type="password"
                show-password
                autocomplete="current-password"
                placeholder="请输入当前密码"
              />
            </el-form-item>
            <div class="form-row">
              <el-form-item label="新密码" prop="newPassword">
                <el-input
                  v-model="passwordForm.newPassword"
                  type="password"
                  show-password
                  autocomplete="new-password"
                  placeholder="至少 6 位"
                />
              </el-form-item>
              <el-form-item label="确认新密码" prop="confirmPassword">
                <el-input
                  v-model="passwordForm.confirmPassword"
                  type="password"
                  show-password
                  autocomplete="new-password"
                  placeholder="再次输入新密码"
                />
              </el-form-item>
            </div>
            <div class="form-actions">
              <el-button type="primary" :loading="passwordSaving" @click="submitPassword">更新密码</el-button>
              <el-button @click="resetPassword">重置</el-button>
            </div>
          </el-form>
        </el-card>

        <!-- 区块：记账偏好（货币 / 日期格式 / 默认账户 / 默认分类 / 预算提醒） -->
        <el-card v-loading="settingsLoading" class="section-card" shadow="never">
          <template #header>
            <div class="section-head">
              <div>
                <div class="section-head__title">记账偏好</div>
                <div class="section-head__sub">新增账单时自动带出的默认值</div>
              </div>
            </div>
          </template>

          <el-form :model="preferenceForm" label-position="top">
            <div class="form-row">
              <el-form-item label="默认货币">
                <el-select v-model="preferenceForm.currency" style="width: 100%">
                  <el-option
                    v-for="item in currencyOptions"
                    :key="item.value"
                    :label="item.label"
                    :value="item.value"
                  />
                </el-select>
              </el-form-item>
              <el-form-item label="日期格式">
                <el-select v-model="preferenceForm.dateFormat" style="width: 100%">
                  <el-option
                    v-for="item in dateFormatOptions"
                    :key="item.value"
                    :label="item.label"
                    :value="item.value"
                  />
                </el-select>
              </el-form-item>
            </div>

            <el-form-item label="默认记账账户">
              <el-select
                v-model="preferenceForm.defaultAccountId"
                clearable
                placeholder="不指定，记账时手动选择"
                style="width: 100%"
              >
                <el-option
                  v-for="account in activeAccounts"
                  :key="account.id"
                  :label="`${account.name}（余额 ¥${formatMoney(account.currentBalance)}）`"
                  :value="account.id"
                />
              </el-select>
            </el-form-item>

            <el-form-item label="默认账单分类">
              <el-cascader
                v-model="preferenceForm.defaultCategoryId"
                :options="categoryOptions"
                :props="cascaderProps"
                clearable
                placeholder="不指定，可按支出分类树选择"
                style="width: 100%"
              />
            </el-form-item>

            <el-form-item label="预算超支提醒">
              <div class="switch-row">
                <el-switch v-model="preferenceForm.budgetAlert" />
                <span class="switch-row__hint">超出预算时在首页与预算页给出醒目提示</span>
              </div>
            </el-form-item>

            <div class="form-actions">
              <el-button type="primary" :loading="preferenceSaving" @click="savePreferences">
                保存偏好
              </el-button>
            </div>
          </el-form>
        </el-card>
      </div>

      <!-- 区块：右列 -->
      <div class="settings__col">
        <!-- 区块：外观主题（浅色 / 深色一键切换） -->
        <el-card class="section-card" shadow="never">
          <template #header>
            <div class="section-head">
              <div>
                <div class="section-head__title">外观主题</div>
                <div class="section-head__sub">点击预览卡片立即切换主题</div>
              </div>
              <el-tag size="small" effect="plain" round>
                {{ isDark ? '深色' : '浅色' }}
              </el-tag>
            </div>
          </template>

          <div class="theme-grid">
            <div
              v-for="item in themeOptions"
              :key="item.value"
              class="theme-card"
              :class="{ 'is-active': currentTheme === item.value, 'is-disabled': themeSaving }"
              role="button"
              tabindex="0"
              @click="selectTheme(item.value)"
              @keydown.enter="selectTheme(item.value)"
              @keydown.space.prevent="selectTheme(item.value)"
            >
              <div class="theme-preview" :class="`theme-preview--${item.value}`">
                <span class="theme-preview__sidebar"></span>
                <span class="theme-preview__body">
                  <i class="theme-preview__bar"></i>
                  <i class="theme-preview__card"></i>
                  <i class="theme-preview__card is-short"></i>
                </span>
              </div>
              <div class="theme-card__foot">
                <span class="theme-card__name">
                  <el-icon><component :is="item.icon" /></el-icon>
                  {{ item.label }}
                </span>
                <el-icon v-if="currentTheme === item.value" class="theme-card__check">
                  <CircleCheckFilled />
                </el-icon>
              </div>
              <p class="theme-card__desc">{{ item.desc }}</p>
            </div>
          </div>

          <p class="section-tip">主题会同时保存到账号配置，下次登录自动应用。</p>
        </el-card>

        <!-- 区块：数据管理（导出 / 导入 / 备份入口） -->
        <el-card class="section-card" shadow="never">
          <template #header>
            <div class="section-head">
              <div>
                <div class="section-head__title">数据管理</div>
                <div class="section-head__sub">导入导出与数据备份</div>
              </div>
              <el-link type="primary" :underline="false" @click="goData">前往数据管理</el-link>
            </div>
          </template>

          <p class="section-desc">
            账单、账户、分类与预算数据都保存在服务器，建议定期导出或备份，换机与重装后可快速恢复。
          </p>

          <div class="data-list">
            <div v-for="item in dataActions" :key="item.title" class="data-item">
              <span
                class="data-item__icon"
                :style="{ color: item.color, background: hexToRgba(item.color, 0.12) }"
              >
                <el-icon :size="18"><component :is="item.icon" /></el-icon>
              </span>
              <div class="data-item__body">
                <div class="data-item__title">{{ item.title }}</div>
                <div class="data-item__desc">{{ item.desc }}</div>
              </div>
              <el-button size="small" @click="goData">去{{ item.title }}</el-button>
            </div>
          </div>
        </el-card>

        <!-- 区块：系统信息（运行环境与版本） -->
        <el-card class="section-card" shadow="never">
          <template #header>
            <div class="section-head">
              <div>
                <div class="section-head__title">系统信息</div>
                <div class="section-head__sub">当前运行环境与版本</div>
              </div>
              <el-button size="small" :loading="systemLoading" @click="loadSystemInfo">
                <el-icon><Refresh /></el-icon>
                <span>刷新</span>
              </el-button>
            </div>
          </template>

          <el-descriptions
            v-loading="systemLoading"
            :column="narrow ? 1 : 2"
            border
            size="small"
            class="system-desc"
          >
            <el-descriptions-item label="应用名称">{{ systemInfo?.appName ?? '—' }}</el-descriptions-item>
            <el-descriptions-item label="版本号">
              {{ systemInfo ? `v${systemInfo.version}` : '—' }}
            </el-descriptions-item>
            <el-descriptions-item label="后端框架">{{ systemInfo?.backend ?? '—' }}</el-descriptions-item>
            <el-descriptions-item label="数据库">{{ systemInfo?.database ?? '—' }}</el-descriptions-item>
            <el-descriptions-item label="Java 版本">{{ systemInfo?.javaVersion ?? '—' }}</el-descriptions-item>
            <el-descriptions-item label="服务端口">{{ systemInfo?.serverPort ?? '—' }}</el-descriptions-item>
            <el-descriptions-item label="服务器时间">{{ systemInfo?.time ?? '—' }}</el-descriptions-item>
            <el-descriptions-item label="前端技术栈">Vue 3 + Vite + Element Plus</el-descriptions-item>
          </el-descriptions>
        </el-card>

        <!-- 区块：账号（退出登录，危险操作样式） -->
        <el-card class="section-card section-card--danger" shadow="never">
          <template #header>
            <div class="section-head__title">账号</div>
          </template>
          <div class="logout">
            <div>
              <div class="logout__title">退出当前账号</div>
              <div class="logout__desc">退出后需要重新登录，本地数据不会丢失。</div>
            </div>
            <el-button type="danger" plain :loading="loggingOut" @click="handleLogout">退出登录</el-button>
          </div>
        </el-card>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.settings {
  max-width: 1280px;
  margin: 0 auto;
}

.settings__grid {
  display: grid;
  grid-template-columns: minmax(0, 1.12fr) minmax(0, 1fr);
  gap: 16px;
  align-items: start;

  @include tablet {
    grid-template-columns: minmax(0, 1fr);
  }
}

.settings__col {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}

.section-card {
  :deep(.el-card__header) {
    padding: 16px 20px;
  }

  :deep(.el-card__body) {
    padding: 18px 20px 20px;
  }

  &--danger {
    border-color: rgba(239, 68, 68, 0.3);

    :deep(.el-card__header) {
      padding-bottom: 12px;
    }
  }
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;

  &__title {
    font-size: 15px;
    font-weight: 600;
    color: var(--mf-text);
  }

  &__sub {
    margin-top: 3px;
    font-size: 12px;
    color: var(--mf-text-muted);
  }
}

.section-desc {
  margin: 0 0 12px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--mf-text-secondary);
}

.section-tip {
  margin: 12px 0 0;
  font-size: 11px;
  color: var(--mf-text-muted);
}

.profile {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  gap: 16px;

  @include mobile {
    grid-template-columns: minmax(0, 1fr);
  }

  &__avatar {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding-top: 4px;
  }

  &__avatar-img {
    background: var(--mf-brand-soft);
    color: var(--mf-brand);
    font-size: 26px;
    font-weight: 600;
    border: 2px solid var(--mf-border);
  }

  &__avatar-hint {
    font-size: 11px;
    color: var(--mf-text-muted);
    text-align: center;
  }

  &__meta {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 18px;
    margin: 2px 0 14px;
    font-size: 12px;
    color: var(--mf-text-muted);
  }
}

.form-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 14px;

  @include mobile {
    grid-template-columns: minmax(0, 1fr);
  }
}

.form-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 2px;
}

.switch-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;

  &__hint {
    font-size: 12px;
    color: var(--mf-text-muted);
  }
}

.theme-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;

  @media (max-width: 420px) {
    grid-template-columns: minmax(0, 1fr);
  }
}

.theme-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px;
  margin: 0;
  border: 1px solid var(--mf-border);
  border-radius: 14px;
  background: var(--mf-panel);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  user-select: none;
  transition: border-color 0.16s ease, box-shadow 0.16s ease, transform 0.16s ease;

  &:hover:not(.is-disabled) {
    border-color: var(--mf-brand);
    transform: translateY(-1px);
  }

  &.is-active {
    border-color: var(--mf-brand);
    box-shadow: 0 0 0 2px var(--mf-brand-soft);
  }

  &.is-disabled {
    cursor: default;
  }

  &__foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--mf-text);
  }

  &__name {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  &__check {
    color: var(--mf-brand);
  }

  &__desc {
    margin: 0;
    font-size: 11px;
    line-height: 1.5;
    color: var(--mf-text-muted);
  }
}

.theme-preview {
  display: flex;
  gap: 6px;
  height: 82px;
  padding: 8px;
  border-radius: 10px;
  border: 1px solid var(--mf-border);
  overflow: hidden;

  &__sidebar {
    width: 22px;
    border-radius: 6px;
    flex-shrink: 0;
  }

  &__body {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  &__bar {
    height: 8px;
    width: 56%;
    border-radius: 4px;
  }

  &__card {
    height: 24px;
    border-radius: 6px;
    border: 1px solid transparent;
  }

  &__card.is-short {
    height: 16px;
    width: 72%;
  }

  &--light {
    background: #f3f5f9;

    .theme-preview__sidebar {
      background: #ffffff;
    }

    .theme-preview__bar {
      background: #e2e8f2;
    }

    .theme-preview__card {
      background: #ffffff;
      border-color: #e9edf4;
    }
  }

  &--dark {
    background: #0d1117;

    .theme-preview__sidebar {
      background: #12161d;
    }

    .theme-preview__bar {
      background: #262d3a;
    }

    .theme-preview__card {
      background: #161b22;
      border-color: #262d3a;
    }
  }
}

.data-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.data-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid var(--mf-border);
  border-radius: 12px;
  background: var(--mf-panel-soft);

  &__icon {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  &__body {
    flex: 1;
    min-width: 0;
  }

  &__title {
    font-size: 13px;
    font-weight: 600;
    color: var(--mf-text);
  }

  &__desc {
    margin-top: 2px;
    font-size: 11px;
    line-height: 1.5;
    color: var(--mf-text-muted);
  }
}

.system-desc {
  :deep(.el-descriptions__label) {
    width: 96px;
    color: var(--mf-text-secondary);
    font-weight: 500;
  }

  :deep(.el-descriptions__content) {
    color: var(--mf-text);
  }
}

.logout {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;

  &__title {
    font-size: 14px;
    font-weight: 600;
    color: var(--mf-text);
  }

  &__desc {
    margin-top: 4px;
    font-size: 12px;
    color: var(--mf-text-muted);
  }
}
</style>

<script setup lang="ts">
/**
 * 登录页（认证入口）
 *
 * 职责：提供用户名/密码登录表单，登录成功后跳转来源页或首页总览；
 * Mock 模式下额外展示演示账号并支持一键填入。
 *
 * 数据来源：userStore.login → POST /api/auth/login，
 * 后端统一返回 {code, message, data} 响应结构。
 *
 * 关键交互：
 * - 表单校验：用户名必填、密码必填且至少 6 位；输入框内回车可直接提交
 * - 登录成功后优先回跳 route.query.redirect（仅允许站内 "/" 开头路径），否则进入 /dashboard
 * - 右上角按钮切换深浅主题
 */
import { computed, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import { useAppStore } from '@/stores/app'
import { useUserStore } from '@/stores/user'

const route = useRoute()
const router = useRouter()
const appStore = useAppStore()
const userStore = useUserStore()

/** el-form 实例引用，用于触发校验 */
const formRef = ref<FormInstance>()
/** 本页提交中标记，与 userStore.loading 合并驱动按钮 loading */
const submitting = ref(false)

/** 登录表单数据 */
const form = reactive({
  username: '',
  password: '',
})

/** 校验规则：用户名必填；密码必填且至少 6 位 */
const rules: FormRules = {
  username: [{ required: true, message: '请输入用户名', trigger: 'blur' }],
  password: [
    { required: true, message: '请输入密码', trigger: 'blur' },
    { min: 6, message: '密码至少 6 位', trigger: 'blur' },
  ],
}

/** 左侧品牌区的产品特性列表（纯展示文案） */
const features = [
  { icon: 'Wallet', title: '多账户管理', desc: '现金、银行卡与支付平台统一记账' },
  { icon: 'Aim', title: '预算与提醒', desc: '按月设定预算，超支时及时预警' },
  { icon: 'TrendCharts', title: '可视化统计', desc: '趋势、分类与账户结构一目了然' },
  { icon: 'Lock', title: '数据本地可控', desc: '随时导出与备份，数据归你所有' },
] as const

/** 是否为 Mock 模式（VITE_USE_MOCK），决定是否展示演示账号提示 */
const isMock = import.meta.env.VITE_USE_MOCK === 'true'
/** 页脚版权年份 */
const year = new Date().getFullYear()
/** 登录按钮 loading：本地提交中或 user store 请求进行中 */
const loading = computed(() => submitting.value || userStore.loading)

/** 一键填入演示账号，并清除已有的校验错误提示 */
function fillDemoAccount(): void {
  form.username = 'admin'
  form.password = 'admin123'
  formRef.value?.clearValidate()
  ElMessage.success('已填入演示账号')
}

/** 提交登录：校验通过后调用 userStore.login，成功后跳转目标页 */
async function handleSubmit(): Promise<void> {
  if (loading.value) return
  const formEl = formRef.value
  if (!formEl) return
  // validate 校验失败时会 reject，这里归一化为 false
  const valid = await formEl.validate().catch(() => false)
  if (!valid) return

  submitting.value = true
  try {
    await userStore.login({ username: form.username.trim(), password: form.password })
    ElMessage.success(`欢迎回来，${userStore.displayName}`)
    // 回跳目标：仅允许站内 "/" 开头的相对路径，防止开放重定向；否则默认回首页
    const redirect = route.query.redirect
    const target = typeof redirect === 'string' && redirect.startsWith('/') ? redirect : '/dashboard'
    await router.replace(target)
  } catch {
    // 请求层已统一提示错误，这里只恢复按钮状态
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="login" :class="{ 'is-dark': appStore.isDark }">
    <!-- 区块：左侧品牌展示区（Logo、标语、产品特性；移动端隐藏） -->
    <section class="login__brand">
      <span class="brand-glow brand-glow--one" />
      <span class="brand-glow brand-glow--two" />
      <span class="brand-grid" />

      <div class="brand-content">
        <div class="brand-logo">
          <span class="brand-logo__mark"><el-icon :size="22"><TrendCharts /></el-icon></span>
          <span class="brand-logo__name">MyFinance</span>
        </div>

        <h1 class="brand-title">记录每一笔收支<br />看清每一分钱</h1>
        <p class="brand-desc">
          为个人打造的轻量记账工具。账户、预算与报表集中管理，让每个月的钱都花得明明白白。
        </p>

        <ul class="brand-features">
          <li v-for="feature in features" :key="feature.title">
            <span class="brand-features__icon">
              <el-icon :size="16"><component :is="feature.icon" /></el-icon>
            </span>
            <div class="brand-features__main">
              <div class="brand-features__title">{{ feature.title }}</div>
              <div class="brand-features__desc">{{ feature.desc }}</div>
            </div>
          </li>
        </ul>
      </div>

      <footer class="brand-footer">© {{ year }} MyFinance · 个人财务管理工具</footer>
    </section>

    <!-- 区块：右侧登录面板 -->
    <section class="login__panel">
      <!-- 深浅主题切换按钮 -->
      <el-tooltip :content="appStore.isDark ? '切换到浅色' : '切换到深色'" placement="left">
        <el-button
          circle
          class="theme-toggle"
          :aria-label="appStore.isDark ? '切换到浅色主题' : '切换到深色主题'"
          @click="appStore.toggleTheme()"
        >
          <el-icon :size="18">
            <component :is="appStore.isDark ? 'Sunny' : 'Moon'" />
          </el-icon>
        </el-button>
      </el-tooltip>

      <!-- 移动端顶部品牌标识（仅小屏显示） -->
      <div class="mobile-brand">
        <span class="mobile-brand__mark"><el-icon :size="17"><TrendCharts /></el-icon></span>
        <span class="mobile-brand__name">MyFinance</span>
      </div>

      <div class="login-card">
        <div class="login-card__logo">
          <el-icon :size="26"><TrendCharts /></el-icon>
        </div>
        <h2 class="login-card__title">欢迎回来</h2>
        <p class="login-card__subtitle">登录后继续管理你的财务</p>

        <!-- 区块：演示账号提示（仅 Mock 模式显示，支持一键填入） -->
        <div v-if="isMock" class="demo-tip">
          <div class="demo-tip__text">
            <el-icon><InfoFilled /></el-icon>
            <span>演示账号 <b>admin</b> / 密码 <b>admin123</b></span>
          </div>
          <el-button link type="primary" @click="fillDemoAccount">一键填入</el-button>
        </div>

        <!-- 区块：登录表单（用户名 + 密码，回车提交） -->
        <el-form
          ref="formRef"
          :model="form"
          :rules="rules"
          label-position="top"
          class="login-form"
          @submit.prevent
        >
          <el-form-item prop="username">
            <el-input
              v-model="form.username"
              size="large"
              placeholder="请输入用户名"
              autocomplete="username"
              clearable
              @keyup.enter="handleSubmit"
            >
              <template #prefix>
                <el-icon><User /></el-icon>
              </template>
            </el-input>
          </el-form-item>

          <el-form-item prop="password">
            <el-input
              v-model="form.password"
              type="password"
              size="large"
              placeholder="请输入密码"
              autocomplete="current-password"
              show-password
              @keyup.enter="handleSubmit"
            >
              <template #prefix>
                <el-icon><Lock /></el-icon>
              </template>
            </el-input>
          </el-form-item>

          <el-button
            type="primary"
            size="large"
            class="login-form__submit"
            :loading="loading"
            @click="handleSubmit"
          >
            {{ loading ? '登录中…' : '登 录' }}
          </el-button>
        </el-form>

        <p class="login-card__foot">数据由你自己掌控，建议定期在「数据管理」中备份。</p>
      </div>
    </section>
  </div>
</template>

<style scoped lang="scss">
.login {
  display: grid;
  grid-template-columns: minmax(0, 1.08fr) minmax(0, 1fr);
  min-height: 100vh;
  background: var(--mf-bg);
  color: var(--mf-text);

  @include mobile {
    grid-template-columns: minmax(0, 1fr);
  }
}

.login__brand {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 40px;
  overflow: hidden;
  padding: 56px 64px 34px;
  color: #f8fafc;
  background:
    radial-gradient(circle at 20% 16%, rgba(96, 165, 250, 0.42), transparent 44%),
    radial-gradient(circle at 86% 84%, rgba(99, 102, 241, 0.4), transparent 48%),
    linear-gradient(145deg, #0b1220 0%, #111c33 48%, #16305c 100%);

  @include tablet {
    padding: 46px 40px 30px;
  }

  @include mobile {
    display: none;
  }
}

.brand-glow {
  position: absolute;
  border-radius: 50%;
  filter: blur(64px);
  opacity: 0.5;
  pointer-events: none;

  &--one {
    top: -130px;
    right: -90px;
    width: 360px;
    height: 360px;
    background: #3b82f6;
    animation: float 16s ease-in-out infinite;
  }

  &--two {
    bottom: -140px;
    left: -70px;
    width: 320px;
    height: 320px;
    background: #6366f1;
    animation: float 20s ease-in-out infinite reverse;
  }
}

.brand-grid {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image:
    linear-gradient(rgba(148, 163, 184, 0.09) 1px, transparent 1px),
    linear-gradient(90deg, rgba(148, 163, 184, 0.09) 1px, transparent 1px);
  background-size: 44px 44px;
  mask-image: radial-gradient(circle at 30% 30%, #000 0%, transparent 72%);
  -webkit-mask-image: radial-gradient(circle at 30% 30%, #000 0%, transparent 72%);
}

.brand-content {
  position: relative;
  z-index: 1;
  max-width: 480px;
}

.brand-logo {
  display: flex;
  align-items: center;
  gap: 12px;

  &__mark {
    width: 42px;
    height: 42px;
    border-radius: 12px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    background: linear-gradient(135deg, #3b82f6, #6366f1);
    box-shadow: 0 10px 24px rgba(59, 130, 246, 0.42);
  }

  &__name {
    font-size: 20px;
    font-weight: 700;
    letter-spacing: 0.2px;
  }
}

.brand-title {
  margin: 48px 0 0;
  font-size: 40px;
  font-weight: 700;
  line-height: 1.28;
  letter-spacing: -0.8px;

  @include tablet {
    margin-top: 40px;
    font-size: 32px;
  }

  @media (max-height: 760px) {
    margin-top: 30px;
    font-size: 32px;
  }
}

.brand-desc {
  max-width: 420px;
  margin: 18px 0 0;
  font-size: 14px;
  line-height: 1.8;
  color: rgba(226, 232, 240, 0.72);

  @media (max-height: 760px) {
    display: none;
  }
}

.brand-features {
  display: grid;
  gap: 18px;
  margin: 38px 0 0;
  padding: 0;
  list-style: none;

  @media (max-height: 760px) {
    gap: 14px;
    margin-top: 26px;
  }

  li {
    display: flex;
    align-items: flex-start;
    gap: 12px;
  }

  &__icon {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    color: #93c5fd;
    background: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(255, 255, 255, 0.12);
  }

  &__title {
    font-size: 14px;
    font-weight: 600;
  }

  &__desc {
    margin-top: 3px;
    font-size: 12px;
    color: rgba(226, 232, 240, 0.58);
    line-height: 1.5;
  }
}

.brand-footer {
  position: relative;
  z-index: 1;
  font-size: 12px;
  color: rgba(226, 232, 240, 0.45);
}

.login__panel {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 56px 28px;
  background:
    radial-gradient(circle at 82% 4%, var(--mf-brand-soft), transparent 55%),
    var(--mf-bg);

  @include mobile {
    align-items: flex-start;
    padding: 88px 18px 40px;
  }
}

.theme-toggle {
  position: absolute;
  top: 22px;
  right: 24px;
  z-index: 2;
  color: var(--mf-text-secondary);
  background: var(--mf-panel);
  border-color: var(--mf-border);
  box-shadow: var(--mf-shadow);

  &:hover {
    color: var(--mf-brand);
    border-color: var(--mf-brand);
  }

  @include mobile {
    top: 20px;
    right: 16px;
  }
}

.mobile-brand {
  display: none;

  @include mobile {
    position: absolute;
    top: 30px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 8px;
  }

  &__mark {
    width: 30px;
    height: 30px;
    border-radius: 9px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    background: linear-gradient(135deg, #3b82f6, #6366f1);
  }

  &__name {
    font-size: 17px;
    font-weight: 700;
  }
}

.login-card {
  width: 100%;
  max-width: 400px;
  padding: 38px 36px 28px;
  border-radius: 22px;
  border: 1px solid var(--mf-border);
  background: var(--mf-panel);
  box-shadow: 0 24px 60px rgba(15, 23, 42, 0.12);
  animation: card-in 0.5s cubic-bezier(0.22, 1, 0.36, 1) both;

  @include mobile {
    max-width: 440px;
    padding: 28px 22px 22px;
  }

  &__logo {
    width: 52px;
    height: 52px;
    margin-bottom: 22px;
    border-radius: 15px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    background: linear-gradient(135deg, #3b82f6, #6366f1);
    box-shadow: 0 10px 22px rgba(59, 130, 246, 0.32);
  }

  &__title {
    margin: 0;
    font-size: 26px;
    font-weight: 700;
    letter-spacing: -0.4px;
  }

  &__subtitle {
    margin: 8px 0 0;
    font-size: 13.5px;
    color: var(--mf-text-secondary);
  }

  &__foot {
    margin: 20px 0 0;
    font-size: 11.5px;
    line-height: 1.6;
    text-align: center;
    color: var(--mf-text-muted);
  }
}

.login.is-dark .login-card {
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
}

.demo-tip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 22px;
  padding: 9px 12px;
  border: 1px dashed rgba(59, 130, 246, 0.42);
  border-radius: 10px;
  background: var(--mf-brand-soft);
  font-size: 12px;
  color: var(--mf-text-secondary);

  &__text {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;

    .el-icon {
      flex-shrink: 0;
      color: var(--mf-brand);
    }
  }

  b {
    font-weight: 600;
    color: var(--mf-text);
    letter-spacing: 0.2px;
  }

  .el-button {
    flex-shrink: 0;
    font-size: 12px;
  }

  @include mobile {
    flex-wrap: wrap;
  }
}

.login-form {
  margin-top: 26px;

  :deep(.el-form-item) {
    margin-bottom: 20px;
  }

  :deep(.el-input__wrapper) {
    padding: 2px 14px;
    border-radius: 10px;
    background: var(--mf-panel-soft);
    box-shadow: 0 0 0 1px var(--mf-border) inset;
    transition: background 0.2s ease, box-shadow 0.2s ease;
  }

  :deep(.el-input__wrapper.is-focus) {
    background: var(--mf-panel);
    box-shadow:
      0 0 0 1px var(--mf-brand) inset,
      0 0 0 4px rgba(59, 130, 246, 0.12);
  }

  :deep(.el-input__prefix) {
    color: var(--mf-text-muted);
  }

  &__submit {
    width: 100%;
    height: 46px;
    margin-top: 4px;
    border-radius: 11px;
    font-size: 15px;
    font-weight: 600;
    letter-spacing: 1px;
    box-shadow: 0 10px 22px rgba(59, 130, 246, 0.28);
    transition: transform 0.18s ease, box-shadow 0.18s ease;

    &:hover {
      transform: translateY(-1px);
      box-shadow: 0 14px 28px rgba(59, 130, 246, 0.34);
    }

    &:active {
      transform: translateY(0);
    }
  }
}

@keyframes card-in {
  from {
    opacity: 0;
    transform: translateY(18px) scale(0.985);
  }

  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

@keyframes float {
  0%,
  100% {
    transform: translate3d(0, 0, 0);
  }

  50% {
    transform: translate3d(18px, -22px, 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .login-card,
  .brand-glow {
    animation: none;
  }
}
</style>

<script setup lang="ts">
/**
 * 主布局
 *
 * 职责：提供登录后的整体页面骨架——
 * 1. 桌面端侧边栏：品牌标识、导航菜单（由 menuRoutes 生成）、折叠切换；
 * 2. 移动端抽屉菜单（视口 < 900px 时以抽屉代替侧边栏）；
 * 3. 顶栏：菜单收起/展开按钮、当前页面标题与日期、「记一笔」入口、
 *    深浅色主题切换、用户菜单（个人设置 / 退出登录）；
 * 4. 路由出口（带 fade-slide 过渡）；
 * 5. 全局「记一笔」快捷弹窗（QuickRecord，由 appStore 控制开关）。
 *
 * 数据来源：
 * - menuRoutes：需要展示在菜单中的路由，来自 router 模块；
 * - appStore：侧边栏折叠状态、主题、快捷记账弹窗、偏好设置；
 * - userStore：用户资料（头像、昵称）、退出登录；
 * - dictStore：进入时加载分类/账户字典，退出登录时重置。
 *
 * 关键交互：监听 window resize 判定移动端/桌面端；退出登录需二次确认。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { menuRoutes } from '@/router'
import { useAppStore } from '@/stores/app'
import { useUserStore } from '@/stores/user'
import { useDictStore } from '@/stores/dict'
import QuickRecord from '@/components/QuickRecord.vue'

const route = useRoute()
const router = useRouter()
/** 应用全局状态：侧边栏折叠、主题、快捷记账弹窗、偏好设置 */
const appStore = useAppStore()
/** 用户状态：资料、退出登录 */
const userStore = useUserStore()
/** 字典状态：分类/账户，登录后加载、退出时重置 */
const dict = useDictStore()

/** 是否移动端视口（< 900px），决定使用侧边栏还是抽屉菜单 */
const isMobile = ref(false)
/** 移动端抽屉导航是否打开 */
const mobileMenuVisible = ref(false)

/** 当前路由路径，用于菜单项高亮 */
const activePath = computed(() => route.path)
/** 顶栏展示的页面标题，取自 route.meta.title */
const currentTitle = computed(() => (route.meta.title as string) || 'MyFinance')
/** 导航菜单列表（需要展示在菜单中的路由，来自 router 模块） */
const menuList = menuRoutes

/** 视口尺寸变化处理：切换移动端/桌面端模式；回到桌面端时自动收起抽屉 */
function handleResize(): void {
  isMobile.value = window.innerWidth < 900
  if (!isMobile.value) mobileMenuVisible.value = false
}

/** 菜单选中导航，同时关闭移动端抽屉 */
function go(path: string): void {
  router.push(path)
  mobileMenuVisible.value = false
}

/**
 * 用户下拉菜单命令处理：
 * - settings：跳转个人设置页；
 * - logout：二次确认后调用退出登录、重置字典并跳转登录页
 */
async function handleUserCommand(command: string): Promise<void> {
  if (command === 'settings') {
    router.push('/settings')
    return
  }
  if (command === 'logout') {
    try {
      await ElMessageBox.confirm('确定要退出登录吗？', '退出登录', {
        type: 'warning',
        confirmButtonText: '退出',
        cancelButtonText: '取消',
      })
    } catch {
      return
    }
    await userStore.logout()
    dict.reset()
    ElMessage.success('已退出登录')
    router.replace('/login')
  }
}

// 挂载时：初始化视口状态并注册 resize 监听；
// 并行加载字典与偏好设置，拉取用户资料（失败不阻塞页面）
onMounted(async () => {
  handleResize()
  window.addEventListener('resize', handleResize)
  await Promise.all([dict.loadAll(), appStore.loadPreferences()])
  userStore.fetchProfile().catch(() => undefined)
})

// 卸载时移除 resize 监听，避免内存泄漏
onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize)
})
</script>

<template>
  <div class="layout">
    <!-- 区块：桌面端侧边栏（品牌标识 + 导航菜单 + 底部提示，可折叠） -->
    <aside v-if="!isMobile" class="sidebar" :class="{ 'is-collapsed': appStore.sidebarCollapsed }">
      <div class="sidebar__brand" @click="go('/dashboard')">
        <div class="sidebar__logo">
          <el-icon :size="20"><TrendCharts /></el-icon>
        </div>
        <span v-show="!appStore.sidebarCollapsed" class="sidebar__name">MyFinance</span>
      </div>

      <el-menu
        :default-active="activePath"
        :collapse="appStore.sidebarCollapsed"
        :collapse-transition="false"
        class="sidebar__menu"
        @select="go"
      >
        <el-menu-item v-for="item in menuList" :key="item.path" :index="item.path">
          <el-icon><component :is="item.icon" /></el-icon>
          <template #title>{{ item.title }}</template>
        </el-menu-item>
      </el-menu>

      <div v-show="!appStore.sidebarCollapsed" class="sidebar__footer">
        <div class="sidebar__tip">
          <el-icon><CircleCheck /></el-icon>
          <span>数据实时保存</span>
        </div>
      </div>
    </aside>

    <!-- 区块：移动端抽屉导航（< 900px 时使用，菜单内容与侧边栏一致） -->
    <el-drawer
      v-model="mobileMenuVisible"
      direction="ltr"
      size="248px"
      :with-header="false"
      class="mobile-drawer"
    >
      <div class="sidebar__brand">
        <div class="sidebar__logo">
          <el-icon :size="20"><TrendCharts /></el-icon>
        </div>
        <span class="sidebar__name">MyFinance</span>
      </div>
      <el-menu :default-active="activePath" class="sidebar__menu" @select="go">
        <el-menu-item v-for="item in menuList" :key="item.path" :index="item.path">
          <el-icon><component :is="item.icon" /></el-icon>
          <template #title>{{ item.title }}</template>
        </el-menu-item>
      </el-menu>
    </el-drawer>

    <div class="layout__main">
      <!-- 区块：顶栏（菜单开关 + 页面标题/日期 ｜ 记一笔 + 主题切换 + 用户菜单） -->
      <header class="header">
        <div class="header__left">
          <el-button
            text
            class="header__icon-btn"
            :title="isMobile ? '菜单' : appStore.sidebarCollapsed ? '展开菜单' : '收起菜单'"
            @click="isMobile ? (mobileMenuVisible = true) : appStore.toggleSidebar()"
          >
            <el-icon :size="18">
              <component :is="isMobile ? 'Menu' : appStore.sidebarCollapsed ? 'Expand' : 'Fold'" />
            </el-icon>
          </el-button>
          <div class="header__title">
            <span class="header__page">{{ currentTitle }}</span>
            <span class="header__date">{{ new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }) }}</span>
          </div>
        </div>

        <div class="header__right">
          <el-button type="primary" class="header__record" @click="appStore.openQuickRecord()">
            <el-icon><Plus /></el-icon>
            <span>记一笔</span>
          </el-button>

          <el-tooltip :content="appStore.isDark ? '切换到浅色' : '切换到深色'" placement="bottom">
            <el-button text class="header__icon-btn" @click="appStore.toggleTheme()">
              <el-icon :size="18">
                <component :is="appStore.isDark ? 'Sunny' : 'Moon'" />
              </el-icon>
            </el-button>
          </el-tooltip>

          <el-dropdown trigger="click" @command="handleUserCommand">
            <div class="header__user">
              <el-avatar :size="32" :src="userStore.profile?.avatar || undefined" class="header__avatar">
                {{ userStore.avatarText }}
              </el-avatar>
              <span class="header__username">{{ userStore.displayName }}</span>
              <el-icon :size="12"><ArrowDown /></el-icon>
            </div>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="settings">
                  <el-icon><Setting /></el-icon>个人设置
                </el-dropdown-item>
                <el-dropdown-item command="logout" divided>
                  <el-icon><SwitchButton /></el-icon>退出登录
                </el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </header>

      <!-- 区块：页面内容区（路由出口，带 fade-slide 切换过渡） -->
      <main class="content">
        <router-view v-slot="{ Component }">
          <transition name="fade-slide" mode="out-in">
            <component :is="Component" />
          </transition>
        </router-view>
      </main>
    </div>

    <!-- 全局「记一笔」快捷弹窗，开关状态由 appStore 控制 -->
    <QuickRecord />
  </div>
</template>

<style scoped lang="scss">
.layout {
  display: flex;
  min-height: 100vh;
  background: var(--mf-bg);
}

.sidebar {
  width: $sidebar-width;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: var(--mf-sidebar-bg);
  border-right: 1px solid var(--mf-border);
  transition: width 0.22s ease;
  position: sticky;
  top: 0;
  height: 100vh;

  &.is-collapsed {
    width: $sidebar-collapsed-width;
  }

  &__brand {
    height: $header-height;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 20px;
    cursor: pointer;
    overflow: hidden;
    flex-shrink: 0;
  }

  &__footer {
    padding: 14px 16px;
    border-top: 1px solid var(--mf-border);
  }

  &__tip {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--mf-text-muted);
  }
}

.sidebar__brand {
  height: $header-height;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 20px;
  overflow: hidden;
  flex-shrink: 0;
}

.sidebar__logo {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  background: linear-gradient(135deg, #3b82f6, #6366f1);
  box-shadow: 0 6px 16px rgba(59, 130, 246, 0.32);
  flex-shrink: 0;
}

.sidebar__name {
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 0.2px;
  white-space: nowrap;
}

.sidebar__menu {
  border-right: none;
  background: transparent;
  padding: 8px 10px;

  :deep(.el-menu-item) {
    height: 44px;
    line-height: 44px;
    border-radius: 10px;
    margin-bottom: 4px;
    color: var(--mf-text-secondary);
    font-weight: 500;

    .el-icon {
      font-size: 17px;
    }

    &:hover {
      background: var(--mf-brand-soft);
      color: var(--mf-brand);
    }

    &.is-active {
      background: var(--mf-brand-soft);
      color: var(--mf-brand);
      font-weight: 600;
    }
  }
}

.sidebar .sidebar__menu {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
}

.layout__main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.header {
  height: $header-height;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 22px;
  position: sticky;
  top: 0;
  z-index: 10;
  background: var(--mf-header-bg);
  backdrop-filter: blur(14px);
  border-bottom: 1px solid var(--mf-border);

  &__left,
  &__right {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  &__title {
    display: flex;
    align-items: baseline;
    gap: 10px;
  }

  &__page {
    font-size: 16px;
    font-weight: 600;
  }

  &__date {
    font-size: 12px;
    color: var(--mf-text-muted);
  }

  &__icon-btn {
    color: var(--mf-text-secondary);
  }

  &__user {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 8px;
    border-radius: 10px;
    cursor: pointer;
    transition: background 0.2s ease;

    &:hover {
      background: var(--mf-brand-soft);
    }
  }

  &__avatar {
    background: linear-gradient(135deg, #3b82f6, #6366f1);
    font-weight: 600;
  }

  &__username {
    font-size: 13px;
    font-weight: 500;
  }

  @include mobile {
    padding: 0 14px;

    &__date,
    &__username {
      display: none;
    }

    &__record span {
      display: none;
    }

    &__record {
      padding: 8px 10px;
    }
  }
}

.content {
  flex: 1;
  padding: 20px 22px 34px;
  min-width: 0;

  @include mobile {
    padding: 14px 14px 90px;
  }
}

.mobile-drawer {
  :deep(.el-drawer__body) {
    padding: 0;
    background: var(--mf-sidebar-bg);
  }

  .sidebar__brand {
    padding: 0 20px;
    height: $header-height;
  }
}
</style>

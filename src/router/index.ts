/**
 * 全局路由配置与导航守卫
 *
 * 路由结构：
 * - /login：公开的登录页（meta.public 标记，无需登录）
 * - /：主布局（需登录），下挂首页总览、收支记账、分类/账户/预算、
 *   财务统计、定期账单、数据管理、系统设置等业务页面，均为懒加载
 * - 其余未匹配路径统一重定向到首页总览
 *
 * 登录守卫（beforeEach）：
 * - 未登录（localStorage 无 token）访问非公开页面 → 跳转 /login，
 *   并携带 redirect 参数，登录成功后可回到原页面
 * - 已登录访问 /login → 直接进入首页总览
 *
 * afterEach：根据路由 meta.title 更新浏览器标签页标题
 */
import { createRouter, createWebHistory } from 'vue-router'
import type { RouteRecordRaw } from 'vue-router'
import { TOKEN_KEY } from '@/api/request'

/** 扩展路由 meta 类型：页面标题、菜单图标、是否公开页（无需登录） */
declare module 'vue-router' {
  interface RouteMeta {
    title?: string
    icon?: string
    public?: boolean
  }
}

/** 菜单元数据，供路由与侧边栏共用 */
export const menuRoutes = [
  { path: '/dashboard', title: '首页总览', icon: 'Odometer', desc: '掌握本月收支全貌' },
  { path: '/bills', title: '收支记账', icon: 'Tickets', desc: '记录与查询每一笔账单' },
  { path: '/categories', title: '分类管理', icon: 'CollectionTag', desc: '维护收入与支出分类' },
  { path: '/accounts', title: '账户管理', icon: 'Wallet', desc: '账户余额与资金流转' },
  { path: '/budgets', title: '预算管理', icon: 'Aim', desc: '设定预算，控制消费节奏' },
  { path: '/reports', title: '财务统计', icon: 'TrendCharts', desc: '图表化复盘收支结构' },
  { path: '/recurring', title: '定期账单', icon: 'Refresh', desc: '自动记录重复性收支' },
  { path: '/data', title: '数据管理', icon: 'FolderOpened', desc: '导入导出与数据备份' },
  { path: '/settings', title: '系统设置', icon: 'Setting', desc: '个人资料与系统偏好' },
] as const

/** 路由表：页面组件均使用动态 import 懒加载，按路由拆分包 */
const routes: RouteRecordRaw[] = [
  // 公开页面：登录
  {
    path: '/login',
    name: 'Login',
    component: () => import('@/views/auth/LoginView.vue'),
    meta: { title: '登录', public: true },
  },
  // 主布局：包含所有需要登录的业务页面，默认重定向到首页总览
  {
    path: '/',
    component: () => import('@/layouts/MainLayout.vue'),
    redirect: '/dashboard',
    children: [
      {
        path: 'dashboard',
        name: 'Dashboard',
        component: () => import('@/views/dashboard/DashboardView.vue'),
        meta: { title: '首页总览', icon: 'Odometer' },
      },
      {
        path: 'bills',
        name: 'Bills',
        component: () => import('@/views/bills/BillsView.vue'),
        meta: { title: '收支记账', icon: 'Tickets' },
      },
      {
        path: 'categories',
        name: 'Categories',
        component: () => import('@/views/categories/CategoriesView.vue'),
        meta: { title: '分类管理', icon: 'CollectionTag' },
      },
      {
        path: 'accounts',
        name: 'Accounts',
        component: () => import('@/views/accounts/AccountsView.vue'),
        meta: { title: '账户管理', icon: 'Wallet' },
      },
      {
        path: 'budgets',
        name: 'Budgets',
        component: () => import('@/views/budgets/BudgetsView.vue'),
        meta: { title: '预算管理', icon: 'Aim' },
      },
      {
        path: 'reports',
        name: 'Reports',
        component: () => import('@/views/reports/ReportsView.vue'),
        meta: { title: '财务统计', icon: 'TrendCharts' },
      },
      {
        path: 'recurring',
        name: 'Recurring',
        component: () => import('@/views/recurring/RecurringView.vue'),
        meta: { title: '定期账单', icon: 'Refresh' },
      },
      {
        path: 'data',
        name: 'DataManage',
        component: () => import('@/views/data/DataView.vue'),
        meta: { title: '数据管理', icon: 'FolderOpened' },
      },
      {
        path: 'settings',
        name: 'Settings',
        component: () => import('@/views/settings/SettingsView.vue'),
        meta: { title: '系统设置', icon: 'Setting' },
      },
    ],
  },
  // 兜底：未匹配到的路径统一重定向到首页总览
  {
    path: '/:pathMatch(.*)*',
    redirect: '/dashboard',
  },
]

/** 创建路由实例：HTML5 history 模式，路由切换后滚动回页面顶部 */
const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior: () => ({ top: 0 }),
})

/** 全局前置守卫：基于 localStorage 中的 token 控制登录态访问 */
router.beforeEach((to) => {
  // 获取token
  const token = localStorage.getItem(TOKEN_KEY)
  // 未登录不能前往其他页面
  if (!token && !to.meta.public) {
    return { path: '/login', query: { redirect: to.fullPath } }
  }
  // 已登录的直接去往首页
  if (token && to.path === '/login') {
    return { path: '/dashboard' }
  }
  return true
})

/** 全局后置钩子：按路由元信息设置页面标题 */
router.afterEach((to) => {
  document.title = to.meta.title ? `${to.meta.title} · MyFinance` : 'MyFinance · 个人财务管理'
})

export default router

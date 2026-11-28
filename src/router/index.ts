import { createRouter, createWebHistory } from 'vue-router'
import type { RouteRecordRaw } from 'vue-router'
import { TOKEN_KEY } from '@/api/request'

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

const routes: RouteRecordRaw[] = [
  {
    path: '/login',
    name: 'Login',
    component: () => import('@/views/auth/LoginView.vue'),
    meta: { title: '登录', public: true },
  },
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
  {
    path: '/:pathMatch(.*)*',
    redirect: '/dashboard',
  },
]

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior: () => ({ top: 0 }),
})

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

router.afterEach((to) => {
  document.title = to.meta.title ? `${to.meta.title} · MyFinance` : 'MyFinance · 个人财务管理'
})

export default router

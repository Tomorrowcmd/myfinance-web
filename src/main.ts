/**
 * 应用入口
 *
 * 创建 Vue 应用实例并依次安装：
 * - Pinia 状态管理
 * - Vue Router 路由
 * - Element Plus（中文语言环境），并将全部 Element Plus 图标注册为全局组件
 *
 * 样式引入：Element Plus 基础样式、暗色主题 CSS 变量、全局 SCSS
 */
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import * as ElementPlusIconsVue from '@element-plus/icons-vue'

import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import '@/styles/index.scss'

import App from './App.vue'
import router from './router'

const app = createApp(App)

// 全量注册 Element Plus 图标为全局组件，模板中可按名称动态使用（<component :is="..." />）
for (const [key, component] of Object.entries(ElementPlusIconsVue)) {
  app.component(key, component)
}

// 安装状态管理、路由与 UI 组件库（中文语言环境）
app.use(createPinia())
app.use(router)
app.use(ElementPlus, { locale: zhCn })

// 挂载到 index.html 的 #app 节点
app.mount('#app')

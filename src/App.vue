<script setup lang="ts">
/**
 * App 根组件
 *
 * 提供 Element Plus 全局配置（中文语言环境、组件尺寸），
 * 并在挂载时初始化明暗主题（应用本地持久化主题或跟随系统偏好），
 * 页面内容由 <router-view /> 按当前路由渲染。
 */
import { computed, onMounted } from 'vue'
import { ElConfigProvider } from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import { useAppStore } from '@/stores/app'

const appStore = useAppStore()
/** Element Plus 全局组件尺寸 */
const size = computed(() => 'default' as const)

// 应用启动时初始化主题（读取 localStorage，必要时跟随系统暗色偏好）
onMounted(() => {
  appStore.initTheme()
})
</script>

<template>
  <el-config-provider :locale="zhCn" :size="size">
    <router-view />
  </el-config-provider>
</template>

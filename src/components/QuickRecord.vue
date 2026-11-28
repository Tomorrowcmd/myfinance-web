<script setup lang="ts">
/**
 * 快速记账组件
 *
 * 全局悬浮的「记一笔」按钮（FAB），点击后打开记账弹窗，挂载在主布局中全局使用。
 * 弹窗显隐由 app store 的 quickRecordVisible 统一管理，
 * 因此顶部导航等其他位置也可以触发同一个弹窗。
 * 无 props / emits；记账弹窗默认类型为支出（default-type="2"）。
 */
import { computed } from 'vue'
import { useAppStore } from '@/stores/app'
import BillFormDialog from './BillFormDialog.vue'

const appStore = useAppStore()

/** 弹窗显隐代理：v-model 读写 app store 中的 quickRecordVisible */
const visible = computed({
  get: () => appStore.quickRecordVisible,
  set: (value: boolean) => {
    if (value) appStore.openQuickRecord()
    else appStore.closeQuickRecord()
  },
})
</script>

<template>
  <button class="quick-fab" type="button" title="快捷记账" @click="appStore.openQuickRecord()">
    <el-icon :size="22"><Plus /></el-icon>
    <span class="quick-fab__text">记一笔</span>
  </button>

  <BillFormDialog v-model="visible" :default-type="2" />
</template>

<style scoped lang="scss">
.quick-fab {
  position: fixed;
  right: 28px;
  bottom: 30px;
  z-index: 20;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 48px;
  padding: 0 20px;
  border: none;
  border-radius: 24px;
  color: #fff;
  background: linear-gradient(135deg, #3b82f6, #2563eb);
  box-shadow: 0 12px 26px rgba(37, 99, 235, 0.38);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: transform 0.2s ease, box-shadow 0.2s ease;

  &:hover {
    transform: translateY(-2px);
    box-shadow: 0 16px 32px rgba(37, 99, 235, 0.45);
  }

  &__text {
    white-space: nowrap;
  }

  @include mobile {
    right: 18px;
    bottom: 18px;
    width: 52px;
    height: 52px;
    padding: 0;
    border-radius: 50%;
    justify-content: center;

    &__text {
      display: none;
    }
  }
}
</style>

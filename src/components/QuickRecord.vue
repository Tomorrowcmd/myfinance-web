<script setup lang="ts">
import { computed } from 'vue'
import { useAppStore } from '@/stores/app'
import BillFormDialog from './BillFormDialog.vue'

const appStore = useAppStore()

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

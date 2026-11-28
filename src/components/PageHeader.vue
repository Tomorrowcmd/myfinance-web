<script setup lang="ts">
/**
 * 页面头部组件
 *
 * 各页面统一的标题栏：左侧为标题与可选描述，右侧通过 actions 具名插槽放置操作按钮。
 *
 * @prop title 页面标题（必填）
 * @prop desc  页面描述（选填）
 * @slot actions 右侧操作按钮区域
 */
defineProps<{
  title: string
  desc?: string
}>()
</script>

<template>
  <div class="page-header">
    <div class="page-header__main">
      <h1 class="page-header__title">{{ title }}</h1>
      <p v-if="desc" class="page-header__desc">{{ desc }}</p>
    </div>
    <div class="page-header__actions">
      <slot name="actions" />
    </div>
  </div>
</template>

<style scoped lang="scss">
.page-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 18px;
  flex-wrap: wrap;

  &__title {
    margin: 0;
    font-size: 22px;
    font-weight: 700;
    letter-spacing: -0.3px;
  }

  &__desc {
    margin: 6px 0 0;
    font-size: 13px;
    color: var(--mf-text-secondary);
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  @include mobile {
    &__title {
      font-size: 19px;
    }
  }
}
</style>

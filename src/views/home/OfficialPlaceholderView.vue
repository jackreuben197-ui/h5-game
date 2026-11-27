<script setup lang="ts">
import { t } from '@/i18n'
import HeaderBack from '@/components/HeaderBack/HeaderBack.vue'

defineProps<{ kind: 'news' | 'friends' }>()
</script>

<template>
  <section class="official-placeholder">
    <HeaderBack :title="t(kind === 'news' ? 'UIOfficialB_News' : 'UILanding_Table2')" />
    <van-empty :description="t('adaptation10105')" />
  </section>
</template>

<style scoped lang="scss">
.official-placeholder { padding: 0 0.3rem; }
</style>

<script setup lang="ts">
import { computed, provide, shallowReactive, watch } from 'vue'
import { RouterView, routeLocationKey, viewDepthKey, type RouteLocationNormalizedLoaded } from 'vue-router'
import { mainTabActiveKey } from '@/composables/useMainTabActive'

const props = defineProps<{ location: RouteLocationNormalizedLoaded; active: boolean }>()
const localRoute = shallowReactive({ ...props.location })
watch(() => props.location, location => Object.assign(localRoute, location), { flush: 'sync' })
provide(routeLocationKey, localRoute)
provide(mainTabActiveKey, computed(() => props.active))
provide(viewDepthKey, computed(() => props.location.matched.length - 1))
</script>

<template>
  <RouterView :route="location" />
</template>

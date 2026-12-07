<script setup lang="ts">
import { computed } from 'vue'
import SafetyGuardPanelContent from '@/components/Dialog/panels/SafetyGuardPanelContent.vue'

const props = defineProps<{
  panelProps?: Record<string, unknown>
  emitPanelEvent: (event: string, payload?: unknown) => void
  closePanel: (reason?: string, payload?: unknown) => void
}>()

function isRecord(raw: unknown): raw is Record<string, unknown> {
  return Boolean(raw) && typeof raw === 'object' && !Array.isArray(raw)
}

const resolvedPanelProps = computed(() => (isRecord(props.panelProps) ? props.panelProps : {}))
</script>

<template>
  <SafetyGuardPanelContent
    :tribe-id="Number(resolvedPanelProps.tribeId || resolvedPanelProps.tribeID) || 0"
    :room-id="Number(resolvedPanelProps.roomId) || 0"
    :self-random-id="Number(resolvedPanelProps.selfRandomId) || 0"
    :report-players="Array.isArray(resolvedPanelProps.reportPlayers) ? resolvedPanelProps.reportPlayers : []"
    :players-error="resolvedPanelProps.playersError === true"
    @tab-change="props.emitPanelEvent('tabChange', $event)"
    @report-submitted="props.closePanel('reportSubmitted')"
  />
</template>

import { handlePartnerFeatureAction } from '@/session/partnerFeatures'
import { watch } from 'vue'
import { useGameStore } from '@/stores/game'
import { pinia } from '@/stores/pinia'
import { buildPartnerModePayload } from '@/session/partnerPolicy'
import {
  onBridgeHandshakeDone,
  sendBridgeMessage,
  subscribeCocosMessages,
} from '../core/cocosBridgeChannel'

export function syncPartnerModeToCocos(): void {
  sendBridgeMessage('syncPartnerMode', buildPartnerModePayload(useGameStore(pinia)))
}

export function setupPartnerModeSync(): () => void {
  const store = useGameStore(pinia)
  const stopWatch = watch(() => buildPartnerModePayload(store), syncPartnerModeToCocos, {
    deep: true,
  })
  const stopHandshake = onBridgeHandshakeDone(syncPartnerModeToCocos)
  const stopMessages = subscribeCocosMessages((message) => {
    if (message.action === 'partnerFeatureAction') {
      const key = (message.payload as { key?: unknown } | undefined)?.key
      if (typeof key === 'string') handlePartnerFeatureAction(key)
    }
    if (message.action === 'ccReady' || message.action === 'ccAck') syncPartnerModeToCocos()
  })
  return () => {
    stopWatch()
    stopHandshake()
    stopMessages()
  }
}

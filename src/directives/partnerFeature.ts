import { watchEffect, type ObjectDirective } from 'vue'
import { useGameStore } from '@/stores/game'
import { pinia } from '@/stores/pinia'
import { handlePartnerFeatureAction } from '@/session/partnerFeatures'

type Binding = string | null | undefined
const bindings = new WeakMap<
  HTMLElement,
  { stop: () => void; key: Binding; display: string; click: (event: Event) => void }
>()
export const partnerFeatureDirective: ObjectDirective<HTMLElement, Binding> = {
  mounted(el, binding) {
    const store = useGameStore(pinia)
    const entry = {
      key: binding.value,
      display: el.style.display,
      stop: () => {},
      click: (event: Event) => {
        if (entry.key && handlePartnerFeatureAction(entry.key)) {
          event.preventDefault()
          event.stopImmediatePropagation()
        }
      },
    }
    const update = () => {
      el.style.display =
        entry.key && store.isPartnerFeatureHidden(entry.key) ? 'none' : entry.display
    }
    entry.stop = watchEffect(update)
    el.addEventListener('click', entry.click, true)
    bindings.set(el, entry)
  },
  updated(el, binding) {
    const entry = bindings.get(el)
    if (entry) {
      entry.key = binding.value
      el.style.display =
        entry.key && useGameStore(pinia).isPartnerFeatureHidden(entry.key) ? 'none' : entry.display
    }
  },
  beforeUnmount(el) {
    const entry = bindings.get(el)
    entry?.stop()
    if (entry) el.removeEventListener('click', entry.click, true)
    bindings.delete(el)
  },
}

import { computed, inject, type InjectionKey, type Ref } from 'vue'

export const mainTabActiveKey: InjectionKey<Readonly<Ref<boolean>>> = Symbol('main-tab-active')

export function useMainTabActive() {
  return inject(mainTabActiveKey, computed(() => true))
}

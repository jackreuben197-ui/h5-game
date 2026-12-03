import { ref } from 'vue'
import { postCmsExtImServiceLinkApi } from '@/api/cmsext'
import { showGameToast } from '@/components/Toast'
import { t, toServerLang } from '@/i18n'
import { requireRealUser } from '@/session/realUserGate'
import { useAppConfigStore } from '@/stores/appConfig'

export function useOfficialSupport() {
  const app = useAppConfigStore()
  const openingSupport = ref(false)

  async function openOfficialSupport(): Promise<void> {
    if (openingSupport.value || !requireRealUser(openOfficialSupport)) return
    const { tribe_id, support_im_rid } = app.officialLink
    if (!tribe_id || !support_im_rid) {
      showGameToast(t('UIGlobalCustomerServiceChat_AdminAgain'))
      return
    }
    openingSupport.value = true
    try {
      const response = await postCmsExtImServiceLinkApi({
        im_service_type: 5,
        tribe_id,
        language: toServerLang(),
      }, { suppressBusinessToast: true })
      if (response.code !== 0) {
        const key = `ServerErrorCode_${response.code}`
        const translated = t(key)
        showGameToast(response.message || (translated !== key ? translated : t('error999')))
        return
      }
      if (app.officialLink.tribe_id !== tribe_id || app.officialLink.support_im_rid !== support_im_rid) return
      let url: URL
      try {
        url = new URL(response.data?.im_link || '')
        if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Invalid support URL')
      } catch {
        showGameToast(t('error999'))
        return
      }
      window.location.assign(url.href)
    } catch {
      // HTTP 层统一提示网络和登录错误。
    } finally {
      openingSupport.value = false
    }
  }

  return { openOfficialSupport, openingSupport }
}

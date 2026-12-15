import type { App } from 'vue'
import { ref } from 'vue'
import i18n from '@silenthill/h5-cc-i18n'
import StorageKey from '@/constants/storageKey'
import { localStore } from '@/utils/localStore'
import { formatTxtMessage, type FormatArg, type FormatArgs } from './parser'
import { createLogger } from '@/utils/logger'
import { isChannelPackageHost } from '@/utils/channelPackage'
import { formatClubCoinText } from './clubCoinText'

const log = createLogger('[i18n]')

// 对外仍沿用 Cocos 历史代码：cn(简中) / zh(繁中) / en / pt；新增语言的 code 与包内 locale 一致。
// 持久化、桥协议、上层组件全部基于这套 code，切勿改动。
export type LocaleCode =
  | 'cn'
  | 'zh'
  | 'en'
  | 'pt'
  | 'de'
  | 'es'
  | 'fr'
  | 'hi'
  | 'it'
  | 'ja'
  | 'ko'
  | 'ru'
  | 'th'
  | 'vi'

const DEFAULT_LOCALE: LocaleCode = 'cn'

export const SUPPORTED_LOCALES: LocaleCode[] = [
  'en',
  'pt',
  'zh',
  'cn',
  'de',
  'es',
  'fr',
  'hi',
  'it',
  'ja',
  'ko',
  'ru',
  'th',
  'vi',
]

// 旧代码 → @silenthill/h5-cc-i18n 包内代码的双向映射。
const LEGACY_TO_PACKAGE: Record<LocaleCode, string> = {
  cn: i18n.LANG_ZH_CN,
  zh: i18n.LANG_ZH_TW,
  en: i18n.LANG_EN,
  pt: i18n.LANG_PT,
  de: i18n.LANG_DE,
  es: i18n.LANG_ES,
  fr: i18n.LANG_FR,
  hi: i18n.LANG_HI,
  it: i18n.LANG_IT,
  ja: i18n.LANG_JA,
  ko: i18n.LANG_KO,
  ru: i18n.LANG_RU,
  th: i18n.LANG_TH,
  vi: i18n.LANG_VI,
}

const currentLocale = ref<LocaleCode>(resolveInitialLocale())
const dictionaryVersion = ref(0)
let pendingLocale: LocaleCode | null = null

// data-locale на <html> позволяет стилям зависеть от языка: у иероглифических
// строк другая плотность, и им нередко нужен свой кегль.
function applyDocumentLocale(locale: LocaleCode): void {
  if (typeof document === 'undefined') return
  document.documentElement.setAttribute('data-locale', locale)
}

// 初始化时把 package 的 locale 拉齐到外部 code，避免 i18n.get 在握手前取到默认值。
applyPackageLocale(currentLocale.value)
applyDocumentLocale(currentLocale.value)
ensureInitialDictionary()

export function getLocale(): LocaleCode {
  return currentLocale.value
}

export function setLocale(locale: string, onApplied?: () => void): void {
  const resolvedLocale = normalizeLocale(locale) ?? DEFAULT_LOCALE

  if (isPackageLocaleReady(resolvedLocale)) {
    pendingLocale = null
    commitLocale(resolvedLocale)
    onApplied?.()
    return
  }

  pendingLocale = resolvedLocale
  loadPackageLocale(resolvedLocale, (ok) => {
    if (pendingLocale !== resolvedLocale) {
      return
    }
    pendingLocale = null
    if (!ok) {
      log.warn('load locale dictionary failed:', resolvedLocale)
      return
    }
    commitLocale(resolvedLocale)
    onApplied?.()
  })
}

function commitLocale(resolvedLocale: LocaleCode): void {
  const previousLocale = currentLocale.value

  // 先切换底层词典，再更新响应式状态。否则依赖 locale 的 computed 可能在
  // 词典仍是旧语言时重新求值，并缓存旧文案。
  applyPackageLocale(resolvedLocale)
  currentLocale.value = resolvedLocale
  applyDocumentLocale(resolvedLocale)

  // 语言持久化键与 Cocos 对齐：dzpk_Language。
  localStore.setItem(StorageKey.Language, resolvedLocale)
  if (previousLocale !== resolvedLocale) {
    notifyLocaleChangedToCocos(resolvedLocale)
  }
}

// 切换语言直接更新响应式词典与持久化状态，保持平滑无刷新的单页交互。
export function setLocaleAndReload(locale: string): void {
  setLocale(locale)
}


// 对外 LocaleCode -> 服务端 lang 字符串（zh_CN / en_US / ru_RU ...）。
const LOCALE_TO_SERVER_LANG: Record<LocaleCode, string> = {
  cn: 'zh_CN',
  zh: 'zh_TW',
  en: 'en_US',
  pt: 'pt_BR',
  de: 'de_DE',
  es: 'es_ES',
  fr: 'fr_FR',
  hi: 'hi_IN',
  it: 'it_IT',
  ja: 'ja_JP',
  ko: 'ko_KR',
  ru: 'ru_RU',
  th: 'th_TH',
  vi: 'vi_VN',
}

const LOCALE_TO_INTL_LOCALE: Record<LocaleCode, string> = {
  cn: 'zh-CN',
  zh: 'zh-TW',
  en: 'en-US',
  pt: 'pt-BR',
  de: 'de-DE',
  es: 'es-ES',
  fr: 'fr-FR',
  hi: 'hi-IN',
  it: 'it-IT',
  ja: 'ja-JP',
  ko: 'ko-KR',
  ru: 'ru-RU',
  th: 'th-TH',
  vi: 'vi-VN',
}

export function toIntlLocale(locale: LocaleCode = currentLocale.value): string {
  return LOCALE_TO_INTL_LOCALE[locale] ?? 'en-US'
}

// 服务端还没有配置某个语言的内容时统一回落到英文。
export const FALLBACK_SERVER_LANG = 'en_US'

export function toServerLang(locale: LocaleCode = currentLocale.value): string {
  return LOCALE_TO_SERVER_LANG[locale] ?? 'zh_TW'
}

const LOCALE_TO_SERVER_LANG_ID: Partial<Record<LocaleCode, number>> = {
  cn: 0,
  en: 1,
  zh: 2,
  pt: 3,
}

export function toServerLangId(locale: LocaleCode = currentLocale.value): number {
  return LOCALE_TO_SERVER_LANG_ID[locale] ?? 1
}

// Fallback entries for keys added in upstream dev_refactor_1208 that are not yet
// published in the pinned @silenthill/h5-cc-i18n package. Package values win when present.
const UPSTREAM_I18N_FALLBACK: Record<string, { cn: string; zh: string; en: string; pt: string }> = {
  UIMineFeedback_AttachLogs: { cn: '附上诊断日志', zh: '附上診斷日誌', en: 'Attach diagnostic logs', pt: 'Anexar registros de diagnóstico' },
  UIMineFeedback_LogDetails: { cn: '包含近 48 小时的设备环境、牌局阶段、网络状态和错误记录，用于排查白屏等问题。', zh: '包含近 48 小時的裝置環境、牌局階段、網路狀態及錯誤記錄，用於排查白屏等問題。', en: 'Includes device details, hand stages, network status and errors from the last 48 hours to investigate issues such as blank screens.', pt: 'Inclui dados do dispositivo, fases do jogo, estado da rede e erros das últimas 48 horas para investigar problemas como a tela em branco.' },
  UIPlayerInfo_TotalDuration: { cn: '总时长', zh: '總時長', en: 'Total duration', pt: 'Duração total' },
  UIPlayerInfo_LongVpipRate: { cn: '长牌入池率', zh: '長牌入池率', en: 'Full-deck VPIP', pt: 'VPIP do baralho completo' },
  UIPlayerInfo_ShortVpipRate: { cn: '短牌入池率', zh: '短牌入池率', en: 'Short-deck VPIP', pt: 'VPIP de baralho curto' },
  UIPlayerInfo_FoldRate: { cn: '弃牌率', zh: '棄牌率', en: 'Fold rate', pt: 'Taxa de fold' },
  UIInstallGuide_ViewTutorial: { cn: '点击查看安装教程', zh: '點擊查看安裝教學', en: 'View installation guide', pt: 'Ver guia de instalação' },
  UIInstallGuide_ShortcutTitle: { cn: '添加到主屏幕按下面4步操作', zh: '依照以下4個步驟加入主畫面', en: 'Add to Home Screen in 4 steps', pt: 'Adicione à Tela de Início em 4 passos' },
  UIInstallGuide_ProfileTitle: { cn: 'iOS应用下载安装教程', zh: 'iOS應用下載安裝教學', en: 'iOS installation guide', pt: 'Guia de instalação no iOS' },
  UIInstallGuide_ProfileHint: { cn: '精简版：下载后请先安装描述文件', zh: '精簡版：下載後請先安裝描述檔', en: 'After downloading, install the configuration profile first.', pt: 'Após o download, instale primeiro o perfil de configuração.' },
  UIInstallGuide_ShortcutStep1: { cn: '点击浏览器底部的“…”菜单。', zh: '點擊瀏覽器底部的「…」選單。', en: 'Tap the “…” menu at the bottom of your browser.', pt: 'Toque no menu “…” na parte inferior do navegador.' },
  UIInstallGuide_ShortcutStep2: { cn: '选择“分享”。', zh: '選擇「分享」。', en: 'Select “Share”.', pt: 'Selecione “Compartilhar”.' },
  UIInstallGuide_ShortcutStep3: { cn: '选择“添加到主屏幕”。', zh: '選擇「加入主畫面」。', en: 'Select “Add to Home Screen”.', pt: 'Selecione “Adicionar à Tela de Início”.' },
  UIInstallGuide_ShortcutStep4: { cn: '点击“添加”，即可从主屏幕打开网页。', zh: '點擊「新增」，即可從主畫面開啟網頁。', en: 'Tap “Add” to open the website from your Home Screen.', pt: 'Toque em “Adicionar” para abrir o site pela Tela de Início.' },
  UIInstallGuide_ProfileStep1: { cn: '打开系统“设置”，进入“通用”。', zh: '開啟系統「設定」，進入「一般」。', en: 'Open Settings, then select General.', pt: 'Abra Ajustes e selecione Geral.' },
  UIInstallGuide_ProfileStep2: { cn: '选择“VPN与设备管理”。', zh: '選擇「VPN與裝置管理」。', en: 'Select “VPN & Device Management”.', pt: 'Selecione “VPN e Gerenciamento de Dispositivo”.' },
  UIInstallGuide_ProfileStep3: { cn: '打开已下载的描述文件。', zh: '開啟已下載的描述檔。', en: 'Open the downloaded configuration profile.', pt: 'Abra o perfil de configuração baixado.' },
  UIInstallGuide_ProfileStep4: { cn: '点击“安装”，按照系统提示完成安装。', zh: '點擊「安裝」，依照系統提示完成安裝。', en: 'Tap “Install” and follow the system instructions.', pt: 'Toque em “Instalar” e siga as instruções do sistema.' },
  UITribeReport_SelectPlayers: { cn: '选择举报对象', zh: '選擇舉報對象', en: 'Select players to report', pt: 'Selecionar jogadores' },
  UITribeReport_IncludeLeft: { cn: '可多选，含已离桌玩家', zh: '可多選，含已離桌玩家', en: 'Select multiple, including players who left', pt: 'Seleção múltipla, incluindo quem saiu' },
  UITribeReport_TotalPlayers: { cn: '共 {0} 人', zh: '共 {0} 人', en: '{0} players', pt: '{0} jogadores' },
  UITribeReport_OnTable: { cn: '在桌', zh: '在桌', en: 'At table', pt: 'Na mesa' },
  UITribeReport_LeftTable: { cn: '已离桌', zh: '已離桌', en: 'Left table', pt: 'Saiu da mesa' },
  UITribeReport_ScrollMore: { cn: '上下滑动查看更多', zh: '上下滑動查看更多', en: 'Scroll to see more', pt: 'Deslize para ver mais' },
  UITribeReport_Description: { cn: '情况说明', zh: '情況說明', en: 'Description', pt: 'Descrição' },
  UITribeReport_Optional: { cn: '选填', zh: '選填', en: 'Optional', pt: 'Opcional' },
  UITribeReport_RemarkPlaceholder: { cn: '请描述相关牌局或玩家行为…', zh: '請描述相關牌局或玩家行為…', en: 'Describe the game or player behavior…', pt: 'Descreva o jogo ou o comportamento do jogador…' },
  UITribeReport_OptionalHint: { cn: '不填写备注也可提交。', zh: '不填寫備註也可提交。', en: 'You can submit without a note.', pt: 'Pode enviar sem observações.' },
  UITribeReport_Submit: { cn: '提交举报', zh: '提交舉報', en: 'Submit report', pt: 'Enviar denúncia' },
  UITribeReport_History: { cn: '举报记录', zh: '舉報記錄', en: 'Report history', pt: 'Histórico de denúncias' },
  UITribeReport_Verifying: { cn: '核实中', zh: '核實中', en: 'Under review', pt: 'Em análise' },
  UITribeReport_NoAbnormality: { cn: '无异常', zh: '無異常', en: 'No abnormality', pt: 'Sem anomalias' },
  UITribeReport_Compensated: { cn: '已补偿', zh: '已補償', en: 'Compensated', pt: 'Compensado' },
  UITribeReport_Target: { cn: '被举报人', zh: '被舉報人', en: 'Reported player', pt: 'Jogador denunciado' },
  UITribeReport_MissingIdentity: { cn: '玩家身份信息尚未就绪，请稍后重试', zh: '玩家身分資訊尚未就緒，請稍後重試', en: 'Player identity is not ready. Please try again later.', pt: 'A identidade do jogador ainda não está disponível. Tente novamente.' },
  UITribeReport_OpponentsHint: { cn: '仅显示本桌与你对弈过的玩家，可多选。', zh: '僅顯示本桌與你對弈過的玩家，可多選。', en: 'Only opponents you have played against at this table are shown. Select multiple players.', pt: 'Apenas adversários com quem jogou nesta mesa. Pode selecionar vários.' },
  UITribeReport_NoOpponents: { cn: '暂无可举报的玩家', zh: '暫無可舉報的玩家', en: 'No players to report', pt: 'Nenhum jogador para denunciar' },
  UITribeReport_NoOpponentsHint: { cn: '你还没有与本桌玩家对弈。', zh: '你還沒有與本桌玩家對弈。', en: 'You have not played against anyone at this table yet.', pt: 'Ainda não jogou contra ninguém nesta mesa.' },
}

export function t(key: string, ...args: FormatArg[] | [FormatArgs]): string {
  // 读 ref 以便组件在 setLocale 时自动重渲染。
  const locale = currentLocale.value
  void dictionaryVersion.value
  // H5 是语言状态来源；读取时保证页面级词典与 H5 当前状态一致，
  // setLocale 产生的变化会通过 syncLanguage 同步给 Cocos。
  applyPackageLocale(locale)
  const raw = i18n.get(key, key)
  const fallback = UPSTREAM_I18N_FALLBACK[key]
  let message =
    (raw && raw !== key ? raw : fallback?.[locale as 'cn' | 'zh' | 'en' | 'pt'] ?? fallback?.en) ||
    key
  if (message !== key && isChannelPackageHost()) {
    message = formatClubCoinText(message, i18n.get('UICommon_Coin', 'UICommon_Coin'))
  }
  return formatTxtMessage(message, args)
}

const NO_SEPARATOR_LOCALES = new Set<LocaleCode>(['cn', 'zh', 'ja'])

export function tJoin(...parts: (string | number | null | undefined)[]): string {
  const separator = NO_SEPARATOR_LOCALES.has(currentLocale.value) ? '' : ' '
  return parts
    .map((part) => (part === null || part === undefined ? '' : String(part).trim()))
    .filter((part) => part.length > 0)
    .join(separator)
}

export function ruPlural(count: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.trunc(count)) % 100
  const last = abs % 10
  if (abs > 10 && abs < 20) return many
  if (last === 1) return one
  if (last >= 2 && last <= 4) return few
  return many
}

export function tColon(label: string): string {
  return NO_SEPARATOR_LOCALES.has(currentLocale.value) ? `${label}：` : `${label}: `
}

export function ucLabel(): string {
  if (isChannelPackageHost()) return t('UICommon_Coin')
  const locale = currentLocale.value
  if (locale === 'cn') return '联盟币'
  if (locale === 'zh') return '聯盟幣'
  return 'UC'
}

export const SUPPORTED_LOCALES_OPTIONS: { label: string; value: LocaleCode }[] = [
  { label: '简体中文', value: 'cn' },
  { label: '繁體中文', value: 'zh' },
  { label: 'English', value: 'en' },
  { label: 'Português', value: 'pt' },
  { label: 'Deutsch', value: 'de' },
  { label: 'Español', value: 'es' },
  { label: 'Français', value: 'fr' },
  { label: 'हिन्दी', value: 'hi' },
  { label: 'Italiano', value: 'it' },
  { label: '日本語', value: 'ja' },
  { label: '한국어', value: 'ko' },
  { label: 'Русский', value: 'ru' },
  { label: 'ไทย', value: 'th' },
  { label: 'Tiếng Việt', value: 'vi' },
]

export const textI18n = {
  locale: currentLocale,
  tJoin,
  ucLabel,
  supportedLocales: SUPPORTED_LOCALES,
  getLocale,
  setLocale,
  t,
}

export const textI18nPlugin = {
  install(app: App): void {
    app.config.globalProperties.$txt = t
    // 启动时将初始 locale 同步给 Cocos；forwardLanguageChangedToCocos 内部会等 Bridge 握手完成后再发送。
    notifyLocaleChangedToCocos(currentLocale.value)
  },
}

function applyPackageLocale(locale: LocaleCode): void {
  const target = LEGACY_TO_PACKAGE[locale]
  if (!target) {
    return
  }
  try {
    i18n.setLocale(target)
  } catch (error) {
    log.warn('i18n.setLocale failed:', error)
  }
}

function isPackageLocaleReady(locale: LocaleCode): boolean {
  const target = LEGACY_TO_PACKAGE[locale]
  if (!target || typeof i18n.hasLocale !== 'function') {
    return true
  }
  return i18n.hasLocale(target)
}

function loadPackageLocale(locale: LocaleCode, done: (ok: boolean) => void): void {
  const target = LEGACY_TO_PACKAGE[locale]
  if (!target || typeof i18n.loadLocale !== 'function') {
    done(true)
    return
  }
  i18n.loadLocale(target, done)
}

function ensureInitialDictionary(): void {
  const locale = currentLocale.value
  if (isPackageLocaleReady(locale)) {
    return
  }
  loadPackageLocale(locale, (ok) => {
    if (!ok) {
      log.warn('load locale dictionary failed:', locale)
      return
    }
    applyPackageLocale(currentLocale.value)
    dictionaryVersion.value += 1
  })
}

function resolveInitialLocale(): LocaleCode {
  if (typeof window === 'undefined') {
    return DEFAULT_LOCALE
  }

  // 优先读取本地持久化语言；不存在再走浏览器语言。
  const saved = localStore.getItem<string>(StorageKey.Language, '')
  const savedLocale = normalizeLocale(saved)
  if (savedLocale) {
    return savedLocale
  }

  const browserLocale = normalizeLocale(window.navigator.language)
  return browserLocale ?? DEFAULT_LOCALE
}

function normalizeLocale(input: string | null | undefined): LocaleCode | null {
  if (!input) {
    return null
  }

  const normalized = input.toLowerCase().replace(/_/g, '-')
  if (
    normalized === 'tw' ||
    normalized === 'hk' ||
    normalized === 'zh-hant' ||
    normalized.startsWith('zh-tw') ||
    normalized.startsWith('zh-hk')
  ) {
    return 'zh'
  }
  if (
    normalized === 'cn' ||
    normalized === 'zh-cn' ||
    normalized === 'zh-hans' ||
    normalized.startsWith('zh-cn')
  ) {
    return 'cn'
  }
  if (normalized === 'zh') {
    return 'zh'
  }
  if (normalized.startsWith('zh')) {
    return 'cn'
  }
  if (normalized === 'br' || normalized.startsWith('pt')) {
    return 'pt'
  }
  if (normalized === 'us' || normalized.startsWith('en')) {
    return 'en'
  }
  const primary = normalized.split('-')[0] as LocaleCode
  if (SUPPORTED_LOCALES.includes(primary)) {
    return primary
  }
  return null
}

function notifyLocaleChangedToCocos(locale: LocaleCode): void {
  // 避免 i18n 与 bridge 在模块初始化阶段产生强耦合循环引用。
  void import('@/bridge/sync')
    .then(({ forwardLanguageChangedToCocos }) => {
      forwardLanguageChangedToCocos(locale)
    })
    .catch((error) => {
      log.warn('notify locale to cocos failed:', error)
    })
}

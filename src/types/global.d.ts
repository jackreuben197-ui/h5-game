export {}

declare global {
  const __H5_DEV_CONSOLE__: boolean
  const __APP_INFO__: { pkg: { version: string }; lastBuildTime: string }
  type BridgeReceiveFn = (
    type: string,
    payload?: unknown,
    msgtype?: number,
    requestId?: string,
    timestamp?: number,
    source?: string,
  ) => void

  interface Window {
    CocosBridge?: {
      sendMessage?: BridgeReceiveFn
      onMessgeRecv?: BridgeReceiveFn
      onMessageRecv?: BridgeReceiveFn
      postMessage?: (raw: unknown) => void
    }
    H5Bridge?: {
      onMessgeRecv?: BridgeReceiveFn
      onMessageRecv?: BridgeReceiveFn
    }
    webkit?: {
      messageHandlers?: {
        cocosBridge?: {
          postMessage?: (raw: unknown) => void
        }
      }
    }
    onMessgeRecv?: BridgeReceiveFn
    onMessageRecv?: BridgeReceiveFn
    __H5_GAME_ON_COCOS_MESSAGE__?: (incoming: unknown) => void
    __H5_START_COCOS__?: () => void
    __H5_FIRST_PAINT_DONE__?: boolean
    __H5_READY__?: boolean
    __CC_READY__?: boolean
    __H5_VISIBLE__?: boolean
    H5LobbyHost?: {
      mount?: (container?: string) => void
      unmount?: () => void
    }
    __H5_DEBUG_CONSOLE__?: {
      open?: () => void
      close?: () => void
      clear?: () => void
      copy?: () => string
    }
    __H5_TG_MINI_APP__?: boolean
    __H5_TG_INIT_DATA__?: string
    __H5_SAFE_AREA_TOP__?: number
    __H5_SAFE_AREA_LEFT__?: number
    __H5_SAFE_AREA_RIGHT__?: number
    __H5_SAFE_AREA_BOTTOM__?: number
    Telegram?: {
      WebApp?: {
        initData?: string
        initDataUnsafe?: {
          start_param?: string
          [key: string]: unknown
        }
        colorScheme?: 'light' | 'dark'
        platform?: string
        ready?: () => void
        expand?: () => void
        openLink?: (url: string, options?: { try_instant_view?: boolean; try_browser?: string }) => void
        isExpanded?: boolean
        viewportHeight?: number
        viewportStableHeight?: number
        isVersionAtLeast?: (version: string) => boolean
        downloadFile?: (
          params: { url: string; file_name: string },
          callback?: (accepted: boolean) => void,
        ) => void
        onEvent?: (eventType: string, callback: () => void) => void
        offEvent?: (eventType: string, callback: () => void) => void
      }
    }
  }
}

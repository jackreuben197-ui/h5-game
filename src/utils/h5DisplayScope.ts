import type { MiscH5DisplayResponseData } from '@/api/models/misc'

function isVisibleItem<T extends { display_scope?: number }>(
  item: T | null | undefined,
  entryScope: 1 | 2,
): item is T {
  if (!item || typeof item !== 'object' || Array.isArray(item) || !Object.keys(item).length) {
    return false
  }
  const scope = Number(item.display_scope ?? 0)
  return scope === 0 || scope === entryScope
}

// 按访问入口逐条过滤，保留公告原有顺序；旧配置缺少 display_scope 时两端均可展示。
export function filterH5DisplayByScope(
  data: MiscH5DisplayResponseData | null | undefined,
  isClubEntry: boolean,
): MiscH5DisplayResponseData {
  const raw = data ?? {}
  const entryScope = isClubEntry ? 2 : 1
  return {
    download_app: isVisibleItem(raw.download_app, entryScope) ? raw.download_app : undefined,
    popup_notices: Array.isArray(raw.popup_notices)
      ? raw.popup_notices.filter((item) => isVisibleItem(item, entryScope))
      : [],
    find_us: isVisibleItem(raw.find_us, entryScope) ? raw.find_us : undefined,
  }
}

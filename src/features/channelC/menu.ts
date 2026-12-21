export type ChannelMenuVersion = 1 | 2 | 3 | 4

/** 服务端 H5 菜单枚举：1=B，2=A，3=C，4=D；未配置时使用版本 A。 */
export function resolveChannelMenu(club: { h5_menu?: unknown } | null): ChannelMenuVersion {
  const menu = Number(club?.h5_menu)
  return menu === 1 || menu === 3 || menu === 4 ? menu : 2
}

export function isChannelCOrDMenu(menu: unknown): boolean {
  const value = Number(menu)
  return value === 3 || value === 4
}

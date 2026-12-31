// 兼容旧模板传来的图标名，保留一份实际资源。
import nexGame from '/icons/NEX-GAME.png?url'

export function getIcon(name: string) {
  if (name === 'NEX-GAME') return nexGame
  if (name === 'icon_chip_red' || name === 'wallet/ic_coins') name = 'icon_chips'
  if (name === 'ic_diamond_balance') name = 'icon_diamond'
  if (name === 'game_zone_entertainment_vector') name = 'game_zone_mtt_vector'
  return new URL(`../../assets/icons/${name}.png`, import.meta.url).href
}

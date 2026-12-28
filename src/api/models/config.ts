// 多语言模板项：用于把房间名 key 映射为不同语种文案。
export interface MultiLanguageTemplateRecord {
  template_id: string
  cn_name?: string
  us_name?: string
  br_name?: string
  ar_name?: string
  [key: string]: unknown
}

// /config/global/config 请求参数。
export interface GlobalConfigRequest {
  [key: string]: unknown
}

// /config/diamond/config 请求参数。
export interface DiamondConfigRequest {
  [key: string]: unknown
}

export interface HomeAnnouncementConfig {
  h5?: string
  tg?: string
  [key: string]: unknown
}

// /config/global/config 响应 data。
export interface GlobalConfigData {
  // 平台域名配置 JSON：domain_type=1 二维码域名，2 主域名，3 官网版域名。
  plat_domain_qrcode_info?: string | Record<string, unknown>
  plat_domain_main_info?: string | Record<string, unknown>
  plat_domain_home_config_info?: string | Record<string, unknown>
  extend_live_wins_info?: string | Record<string, unknown>
  extend_live_wins_rotation_interval?: number
  plat_domain_official_info?: string | Record<string, unknown>
  support_email?: string
  // 官方联系方式 JSON 字符串，结构如 {"telegram":"https://t.me/...","facebook":"...","instagram":"...","youtube":"...","twitter":"..."}
  official_contact_address?: string
  scoreboard_club_price?: string
  scoreboard_friend_price?: string
  user_modify_name_price?: string
  // MTT 记录费配置（JSON 字符串，需解析为 MttRecordFeeConfig）
  record_fee_mtt_uc?: string
  record_fee_mtt_gc?: string
  record_fee_mtt_diamond?: string
  record_fee_mtt_scoreboard?: string
  create_club_price?: string
  // 首页公告 JSON：{"h5":"H5公告","tg":"Telegram公告"}
  home_announcement_config?: string | HomeAnnouncementConfig
  // 官方 H5 首页 A/B 版本：0=旧主页，1=新主页；渠道包继续使用 h5_menu。
  h5_home_version?: number | string
  // 赛事列表是否展示平台创建的 MTT/SNG（1 展示，对齐 Unity club_display_platform_mtt）
  club_display_platform_mtt?: number | string
  // 平台数据统计使用的时区，对齐 Unity GameCache._platformTimeZone。
  platform_role_time_zone?: number | string
  // 私域 UC 的加时档位数、每日免费加时次数；均来自原全局配置接口。
  private_game_delay_times?: number | string
  private_free_addtime_daily_times?: number | string
  // 私域查看公共牌规则：{"view_type":1|2,"free_count":number}。
  private_view_public_cards?: string | {
    view_type?: number | string
    free_count?: number | string
  }
  [key: string]: unknown
}

// /config/diamond/config 原始响应 data（data 字段为配置项数组）。
export interface DiamondConfigData {
  data?: Array<Record<string, unknown>>
  [key: string]: unknown
}

export interface PrivateUcConfigRow {
  id: number
  fee_type: number
  tribe_id: number
  config_kind: number
  config_key: string
  value: number
  desc: string
  str_value: string
  value_type: number
  config_type: number
  type_ext: number
  setting: string
  status: number
  start_date: string
  end_date: string
  start_time: number
  end_time: number
  op_id: number
  create_time: string
  update_time: string
}

// /config/private/uc/config 的服务端响应 data，严格对齐接口文档。
export interface PrivateUcConfigData {
  club_id: number
  data: PrivateUcConfigRow[]
  gold_type: number
  tribe_id: number
  unit_scale: number
}

export interface DiamondSetting {
  sb: number
  blind_type: number
  price: number
  discount_price: number
  discount: number
  record_floor?: number
  record_ratio?: number
  decimal_type?: number
}

export interface DiamondConfigItem {
  id?: number
  config_type: number
  status: number
  type_ext: number
  start_date?: string
  end_date?: string
  start_time: number
  end_time: number
  setting: DiamondSetting[]
}

// 转换后的收费配置结构：{ [config_type]: { [type_ext]: DiamondConfigItem } }
export type DiamondConfigMap = Record<number, Record<number, DiamondConfigItem>>

// MTT 记录费配置（对齐 Unity UIMttBuyInComponent.RecordFeeData）。
export interface MttRecordFeeConfig {
  // 1 开启，2 关闭
  status: number
  // 保底收取钻石数
  floor_price: number
  // 收取比例（记录费 = 带入积分 * ratio）
  ratio: number
  // 小数取整类型：1 floor，2 ceil，3 round
  decimal_type: number
  // 折扣（< 1 表示有折扣，>= 1 表示无折扣）
  discount: number
  start_time: number
  end_time: number
}

// /config/base/config/combine 请求参数。
export interface BaseConfigCombineRequest {
  data_types?: number[]
  config_types?: string[]
  last_update_time?: number
  [key: string]: unknown
}

// /config/base/config/combine 响应 data。
export interface BaseConfigCombineData {
  // 实际配置内容在 data 字段内（对应 ConfigBaseConfigCombine.ResponseData）。
  data?: {
    user_subscriptions?: unknown[]
    user_whitelist_info?: unknown
    [key: string]: unknown
  }
  [key: string]: unknown
}

// /config/before/login/config 请求单项。
export interface BeforeLoginConfigRequestItem {
  last_update_time?: number
}

export interface BeforeLoginBannerListRequestItem extends BeforeLoginConfigRequestItem {
  club_id?: number
}

// /config/before/login/config 请求参数。
export interface BeforeLoginConfigRequest {
  official_channel?: string
  no_auth_api_list?: number[]
  global_config_req?: BeforeLoginConfigRequestItem
  small_blind_ante_req?: BeforeLoginConfigRequestItem
  get_diamond_configs_req?: BeforeLoginConfigRequestItem
  multi_language_req?: BeforeLoginConfigRequestItem
  user_subscription_config_req?: BeforeLoginConfigRequestItem
  popup_list_req?: BeforeLoginConfigRequestItem
  banner_list_req?: BeforeLoginBannerListRequestItem
  club_subscription_config_list_req?: BeforeLoginConfigRequestItem
  room_template_list_req?: BeforeLoginConfigRequestItem
  maintenance_info_req?: BeforeLoginConfigRequestItem
  chat_shop_prop_price_req?: BeforeLoginConfigRequestItem
  geme_prop_list_req?: BeforeLoginConfigRequestItem
  club_level_benefit_req?: BeforeLoginConfigRequestItem
  [key: string]: unknown
}

// /config/before/login/config 响应 data。
export interface BeforeLoginConfigData {
  official_link?: OfficialLinkConfig
  // before login 聚合返回，结构由服务端按请求项组合。
  data?: Record<string, unknown>
  [key: string]: unknown
}

export interface OfficialLinkConfig {
  version: 'A' | 'B'
  desktop_name: string
  desktop_icon: string
  lobby_icon: string
  app_download_url: string
  tribe_id: number
  club_id: number
  lobby_wallet_tribe_id: number
  lobby_wallet_club_id: number
  lobby_wallet_club_random_id: number
  lobby_wallet_club_name: string
  activity_title: string
  activity_content: string
  activity_links: string[]
  activity_switch: 1 | 2
  support_im_rid: string
  support_user_id: number
}

// /config/maintenance 响应 data。
export interface MaintenanceData {
  on?: boolean
  start_time?: number
  end_time?: number
  start_time_str?: string
  end_time_str?: string
  msg?: string
  [key: string]: unknown
}

// /config/maintenance_tf 响应 data。
export interface MaintenanceTfData {
  on?: boolean
  start_time?: number
  end_time?: number
  start_time_str?: string
  end_time_str?: string
  version?: string
  msg?: string
  [key: string]: unknown
}

// /config/register/area 单项结构。
export interface RegisterAreaRecord {
  // 国家区号（cocos Data 未声明 code 字段，兼容保留）。
  code?: string
  area?: string
  country?: string
  [key: string]: unknown
}

// /config/register/area 响应 data（ConfigRegisterArea.ResponseData）。
export interface RegisterAreaData {
  // cocos 中字段名是 data，内层为区域列表。
  data?: RegisterAreaRecord[]
  [key: string]: unknown
}

// /config/user/whitelist/info 请求参数。
export interface UserWhitelistInfoRequest {
  [key: string]: unknown
}

// /config/user/whitelist/info 白名单能力项（ConfigUserWhitelistInfo.UserWhiteListInfo）。
export interface UserWhitelistInfoFlags {
  cowboy?: number
  mahjong?: number
  mahjong_blood_river?: number
  mahjong_push_down?: number
  fantasy?: number
  room_jackpot?: number
  guandan?: number
  room_bringin_input?: number
  room_bringin_equal?: number
  room_min_chip?: number
  room_bringin_limit?: number
  room_random_seat?: number
  room_force_show_card?: number
  room_look_hand_card?: number
  room_check_pool_rate?: number
  room_only_ios?: number
  room_calltime?: number
  room_encrypt_cards?: number
  room_critical_hit?: number
  room_random_ante?: number
  room_limit_hand?: number
  sng?: number
  random_enter_unlimit?: number
  [key: string]: unknown
}

// /config/user/whitelist/info data 内层。
export interface UserWhitelistInfoInnerData {
  user_whitelist_info?: UserWhitelistInfoFlags
  [key: string]: unknown
}

// /config/user/whitelist/info 响应 data。
export interface UserWhitelistInfoData {
  data?: UserWhitelistInfoInnerData
  [key: string]: unknown
}

// /config/online_withdraw_type_list 单项。
export interface OnlineWithdrawTypeItem {
  id?: number
  name?: string
  image?: string
  type?: number           // 1-数字钱包 2-API 3-手动
  usdt_rate?: number      // 1 USDT 可兑换的 UC 数量
  fee_rate?: number
  fee_type?: number       // 0-无 1-俱乐部出 2-玩家出
  account_type?: number   // 1=银行卡 3=alipay 0=客服
  action_type?: number    // 1=在线 0=客服
  status?: number         // 1=激活
  user_withdraw_min?: number  // 最小提现额，单位分
  user_withdraw_max?: number  // 最大提现额，单位分
  weight?: number         // 排序权重，降序
  /** 通道说明（模板）；玩家保存的地址见 user_description */
  description?: string
  /** 玩家已保存的提现地址（服务端返回） */
  user_description?: string
  /** 个别环境字段名拼写 */
  user_decription?: string
  [key: string]: unknown
}

// /config/online_withdraw_type_list 响应 data。
export interface OnlineWithdrawTypeListData {
  list?: OnlineWithdrawTypeItem[]
  [key: string]: unknown
}

export interface OnlineWithdrawDescriptionRequest {
  withdraw_type_id?: number
  description?: string
  club_id?: number
  [key: string]: unknown
}

export interface OnlineWithdrawDescriptionData {
  id?: number
  name?: string
  [key: string]: unknown
}

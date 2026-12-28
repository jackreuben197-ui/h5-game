import http, { type HttpRequestOptionsExt } from '@/api/http'
import { isAxiosError, type AxiosRequestConfig } from 'axios'
import type { ApiResponse } from '@/api/models/common'
import type {
  AllMttSngIdsData,
  AllMttSngIdsRequest,
  GuestAllMttSngIdsRequest,
  MttBuyInData,
  MttBuyInRequest,
  MttRebuyRequest,
  MttUserWalletData,
  MttListData,
  MttListRequest,
  RoomDetailData,
  RoomDetailRequest,
  GuestRoomDetailRequest,
  RoomcenterInvitationRoomData,
  RoomcenterInvitationRoomRequest,
  RoomIdsData,
  RoomcenterGuestRoomIdsRequest,
  RoomcenterFriendRoomApplyAuditData,
  RoomcenterFriendRoomApplyAuditRequest,
  RoomcenterFriendRoomApplyListData,
  RoomcenterFriendRoomApplyListRequest,
  RoomcenterFriendRoomsData,
  RoomcenterFriendRoomsRequest,
  RoomcenterGroupsRecord,
  RoomcenterGroupsRequest,
  RoomcenterMttDetailData,
  RoomcenterMttDetailRequest,
  RoomcenterMttHunterRanksData,
  RoomcenterMttHunterRanksRequest,
  RoomcenterMttListData,
  RoomcenterMttListRequest,
  RoomcenterMttRanksData,
  RoomcenterMttRanksRequest,
  RoomcenterMttMyawardData,
  RoomcenterMttMyRankData,
  RoomcenterMttRealPrize,
  RoomcenterMttRealPrizeRequest,
  RoomcenterMttRegistrationRestrictions,
  RoomcenterMttRoomsData,
  RoomcenterMttRoomsRequest,
  RoomcenterRandomEnterData,
  RoomcenterRandomEnterRequest,
  RoomcenterRoomBlindsData,
  RoomcenterRoomBlindsRequest,
  RoomcenterRoomInfoData,
  RoomcenterRoomInfoRequest,
  RoomcenterRoomsAndMttListData,
  RoomcenterRoomsAndMttListRequest,
  RoomcenterRoomsData,
  RoomcenterRoomsRequest,
  RoomcenterUserAllRoomsData,
  RoomcenterUserAllRoomsRequest,
  RoomcenterGuestAllRoomsRequest,
  RoomcenterUserContrastRoomsData,
  RoomcenterUserContrastRoomsRequest,
  RoomcenterGuestContrastRoomsRequest,
  ClubRoomSitApplyRecordsRequest,
  ClubRoomSitApplyRecordsResponseData,
  ClubDelayAuditRequest,
  ClubDelayAuditResponseData,
  ClubDelayListRequest,
  ClubDelayListResponseData,
  UserRoomSitApplyRecordsRequest,
  UserRoomSitApplyRecordsResponseData,
  RoomClubApplyAuditRequest,
  RoomClubApplyAuditResponseData,
  RoomCenterUserMatchListRequest,
  RoomCenterUserMatchListResponseData,
  RoomCenterGuestMatchListRequest,
} from '@/api/models/roomcenter'
import { forwardRoomsListToCocos } from '@/bridge/sync'
import { resolveGameToastMessage, showGameToast } from '@/components/Toast'
import { t } from '@/i18n'

export interface RoomcenterRequestOptions extends AxiosRequestConfig {
  suppressBusinessToast?: boolean
  suppressBusinessCodes?: number[]
}

// 对齐 cocos WebRoomCenterGroups.API。
export async function postRoomcenterGroupsApi(
  payload: RoomcenterGroupsRequest = {},
): Promise<ApiResponse<RoomcenterGroupsRecord[]>> {
  const response = await http.post<ApiResponse<RoomcenterGroupsRecord[]>>('/roomcenter/groups', payload)
  return response.data
}

// 对齐 cocos WebRoomCenterRoomsBlinds.API。
export async function postRoomcenterRoomBlindsApi(
  payload: RoomcenterRoomBlindsRequest,
): Promise<ApiResponse<RoomcenterRoomBlindsData>> {
  const response = await http.post<ApiResponse<RoomcenterRoomBlindsData>>(
    '/roomcenter/room_blinds',
    payload,
  )
  return response.data
}

// 对齐 cocos WebRoomCenterRooms.API。
export async function postRoomcenterRoomsApi(
  payload: RoomcenterRoomsRequest,
): Promise<ApiResponse<RoomcenterRoomsData>> {
  const response = await http.post<ApiResponse<RoomcenterRoomsData>>('/roomcenter/rooms', payload)
  return response.data
}

// 对齐 cocos /api/roomcenter/friend/rooms。
export async function postRoomcenterFriendRoomsApi(
  payload: RoomcenterFriendRoomsRequest = {},
): Promise<ApiResponse<RoomcenterFriendRoomsData>> {
  const response = await http.post<ApiResponse<RoomcenterFriendRoomsData>>(
    '/roomcenter/friend/rooms',
    payload,
  )
  return response.data
}

// 对齐 cocos /api/roomcenter/invitation/room（根据邀请码获取房间详情）。
export async function postRoomcenterInvitationRoomApi(
  payload: RoomcenterInvitationRoomRequest,
): Promise<ApiResponse<RoomcenterInvitationRoomData>> {
  const response = await http.post<ApiResponse<RoomcenterInvitationRoomData>>(
    '/roomcenter/invitation/room',
    payload,
  )
  return response.data
}

// 对齐 cocos /api/roomcenter/friend/room/apply/list。
export async function postRoomcenterFriendRoomApplyListApi(
  payload: RoomcenterFriendRoomApplyListRequest,
): Promise<ApiResponse<RoomcenterFriendRoomApplyListData>> {
  const response = await http.post<ApiResponse<RoomcenterFriendRoomApplyListData>>(
    '/roomcenter/friend/room/apply/list',
    payload,
  )
  return response.data
}

// 对齐 cocos /api/roomcenter/friend/room/apply/audit。
export async function postRoomcenterFriendRoomApplyAuditApi(
  payload: RoomcenterFriendRoomApplyAuditRequest,
): Promise<ApiResponse<RoomcenterFriendRoomApplyAuditData>> {
  const response = await http.post<ApiResponse<RoomcenterFriendRoomApplyAuditData>>(
    '/roomcenter/friend/room/apply/audit',
    payload,
  )
  return response.data
}

// 对齐 cocos /api/roomcenter/room/info。
export async function postRoomcenterRoomInfoApi(
  payload: RoomcenterRoomInfoRequest,
): Promise<ApiResponse<RoomcenterRoomInfoData>> {
  const response = await http.post<ApiResponse<RoomcenterRoomInfoData>>('/roomcenter/room/info', payload)
  return response.data
}

// 对齐 cocos /api/roomcenter/mtt/list。
export async function postRoomcenterMttListApi(
  payload: RoomcenterMttListRequest = {},
): Promise<ApiResponse<RoomcenterMttListData>> {
  const response = await http.post<ApiResponse<RoomcenterMttListData>>('/roomcenter/mtt/list', payload)
  return response.data
}

// 对齐 cocos /api/roomcenter/rooms_and_mtt/list。
export async function postRoomcenterRoomsAndMttListApi(
  payload: RoomcenterRoomsAndMttListRequest = {},
): Promise<ApiResponse<RoomcenterRoomsAndMttListData>> {
  const response = await http.post<ApiResponse<RoomcenterRoomsAndMttListData>>(
    '/roomcenter/rooms_and_mtt/list',
    payload,
  )
  return response.data
}

// 对齐 cocos /api/roomcenter/random_enter。
export async function postRoomcenterRandomEnterApi(
  payload: RoomcenterRandomEnterRequest,
): Promise<ApiResponse<RoomcenterRandomEnterData>> {
  const response = await http.post<ApiResponse<RoomcenterRandomEnterData>>(
    '/roomcenter/random_enter',
    payload,
  )
  return response.data
}

// 对齐 cocos /api/roomcenter/mtt/{id}/detail。
export async function getRoomcenterMttDetailApi(
  mttId: number | string,
  payload: RoomcenterMttDetailRequest = {},
): Promise<ApiResponse<RoomcenterMttDetailData>> {
  const endpoint = `/roomcenter/mtt/${mttId}/detail`
  const response = await http.post<ApiResponse<RoomcenterMttDetailData>>(endpoint, payload)
  return response.data
}

export async function getRoomcenterMttRegistrationRestrictionsApi(
  mttId: number | string,
): Promise<ApiResponse<RoomcenterMttRegistrationRestrictions | null>> {
  const { data: result } = await http.post<
    ApiResponse<(RoomcenterMttRegistrationRestrictions & { mtt?: RoomcenterMttRegistrationRestrictions }) | null>
  >(`/roomcenter/mtt/${mttId}`, {})
  const { data } = result
  if (!data) return result
  return {
    ...result,
    data: {
      limit_gps: data.mtt?.limit_gps ?? data.limit_gps,
      limit_gps_on: data.mtt?.limit_gps_on ?? data.limit_gps_on,
      limit_gps_distance: data.mtt?.limit_gps_distance ?? data.limit_gps_distance,
      limit_ip: data.mtt?.limit_ip ?? data.limit_ip,
    },
  }
}

// 对齐 cocos /api/roomcenter/mtt/{id}/myrank。
export async function getRoomcenterMttMyRankApi(
  mttId: number | string,
): Promise<ApiResponse<RoomcenterMttMyRankData>> {
  const endpoint = `/roomcenter/mtt/${mttId}/myrank`
  const response = await http.get<ApiResponse<RoomcenterMttMyRankData>>(endpoint)
  return response.data
}

// 对齐 cocos /api/roomcenter/mtt/{id}/ranks。
export async function postRoomcenterMttRanksApi(
  mttId: number | string,
  payload: RoomcenterMttRanksRequest = {},
  requestOptions: RoomcenterRequestOptions = {},
): Promise<ApiResponse<RoomcenterMttRanksData>> {
  const endpoint = `/roomcenter/mtt/${mttId}/ranks`
  const response = await http.post<ApiResponse<RoomcenterMttRanksData>>(endpoint, payload, requestOptions)
  return response.data
}

// 对齐 cocos /api/roomcenter/mtt/{id}/hranks。
export async function postRoomcenterMttHunterRanksApi(
  mttId: number | string,
  payload: RoomcenterMttHunterRanksRequest = {},
  requestOptions: RoomcenterRequestOptions = {},
): Promise<ApiResponse<RoomcenterMttHunterRanksData>> {
  const endpoint = `/roomcenter/mtt/${mttId}/hranks`
  const response = await http.post<ApiResponse<RoomcenterMttHunterRanksData>>(endpoint, payload, requestOptions)
  return response.data
}

// 对齐 cocos /api/roomcenter/mtt/{id}/real_prize。
export async function postRoomcenterMttRealPrizeApi(
  mttId: number | string,
  payload: RoomcenterMttRealPrizeRequest = {},
): Promise<ApiResponse<RoomcenterMttRealPrize>> {
  const endpoint = `/roomcenter/mtt/${mttId}/real_prize`
  const response = await http.post<ApiResponse<RoomcenterMttRealPrize>>(endpoint, payload)
  return response.data
}

// 对齐 cocos /api/roomcenter/mtt/{id}/myaward。轮询期间屏蔽业务错误 toast。
export async function getRoomcenterMttMyawardApi(
  mttId: number | string,
  requestOptions: RoomcenterRequestOptions = {},
): Promise<ApiResponse<RoomcenterMttMyawardData>> {
  const endpoint = `/roomcenter/mtt/${mttId}/myaward`
  const response = await http.post<ApiResponse<RoomcenterMttMyawardData>>(
    endpoint,
    {},
    {
      suppressBusinessToast: true,
      ...requestOptions,
    },
  )
  return response.data
}

// 对齐 cocos /api/roomcenter/mtt/{id}/rooms。
export async function postRoomcenterMttRoomsApi(
  mttId: number | string,
  payload: RoomcenterMttRoomsRequest = {},
  requestOptions: RoomcenterRequestOptions = {},
): Promise<ApiResponse<RoomcenterMttRoomsData>> {
  const endpoint = `/roomcenter/mtt/${mttId}/rooms`
  const response = await http.post<ApiResponse<RoomcenterMttRoomsData>>(endpoint, payload, requestOptions)
  return response.data
}

// 对齐 cocos /api/roomcenter/user/all/rooms。
export async function postRoomcenterUserAllRoomsApi(
  payload: RoomcenterUserAllRoomsRequest = {},
): Promise<ApiResponse<RoomcenterUserAllRoomsData>> {
  const response = await http.post<ApiResponse<RoomcenterUserAllRoomsData>>(
    '/roomcenter/user/all/rooms',
    payload,
  )
  return response.data
}
export async function postRoomcenterGuestAllRoomsApi(
  payload: RoomcenterGuestAllRoomsRequest = {},
): Promise<ApiResponse<RoomcenterUserAllRoomsData>> {
  const response = await http.post<ApiResponse<RoomcenterUserAllRoomsData>>(
    '/roomcenter/guest/all/rooms',
    payload,
  )
  return response.data
}

// 请求所有可见牌桌 ID。
export async function getRoomIdsApi(payload: Record<string, unknown>, options?: HttpRequestOptionsExt): Promise<ApiResponse<RoomIdsData>> {
  const response = await http.post<ApiResponse<RoomIdsData>>('/roomcenter/user/all/room/ids', payload, options)
  return response.data
}
export async function getGuestRoomIdsApi(payload: RoomcenterGuestRoomIdsRequest = {}, options?: HttpRequestOptionsExt): Promise<ApiResponse<RoomIdsData>> {
  const response = await http.post<ApiResponse<RoomIdsData>>('/roomcenter/guest/all/room/ids', payload, options)
  return response.data
}

// 对齐 Unity HttpRoomCenterContrastRoomsProtocol.API（/api/roomcenter/user/contrast/rooms）。
// 传 { room_ids: 本地已知 rid 列表, last_time: 上次 WS 同步时间戳 } 拿增量数据。
export async function postRoomcenterUserContrastRoomsApi(
  payload: RoomcenterUserContrastRoomsRequest,
  options?: HttpRequestOptionsExt,
): Promise<ApiResponse<RoomcenterUserContrastRoomsData>> {
  const response = await http.post<ApiResponse<RoomcenterUserContrastRoomsData>>(
    '/roomcenter/user/contrast/rooms',
    payload,
    options,
  )
  return response.data
}
export async function postRoomcenterGuestContrastRoomsApi(
  payload: RoomcenterGuestContrastRoomsRequest,
): Promise<ApiResponse<RoomcenterUserContrastRoomsData>> {
  const response = await http.post<ApiResponse<RoomcenterUserContrastRoomsData>>(
    '/roomcenter/guest/contrast/rooms',
    payload,
  )
  return response.data
}

// 根据房间 ID 批量请求牌桌详情。
export async function getRoomsDetailApi(payload: RoomDetailRequest, options?: HttpRequestOptionsExt): Promise<ApiResponse<RoomDetailData>> {
  const response = await http.post<ApiResponse<RoomDetailData>>('/roomcenter/user/rooms/list', payload, options)
  const body = response.data
  // 把 rooms/list 请求结果转发给 Cocos（msgtype=1）。
  forwardRoomsListToCocos(payload, body)
  return body
}
export async function getGuestRoomsDetailApi(payload: GuestRoomDetailRequest, options?: HttpRequestOptionsExt): Promise<ApiResponse<RoomDetailData>> {
  const response = await http.post<ApiResponse<RoomDetailData>>('/roomcenter/guest/rooms/list', payload, options)
  const body = response.data
  return body
}

// MTT 列表：用于首页 MTT 入口统计。
export async function getMttListApi(payload: MttListRequest): Promise<ApiResponse<MttListData>> {
  const response = await http.post<ApiResponse<MttListData>>('/roomcenter/mtt/list', payload)
  return response.data
}

// 玩家可见的 MTT/SNG ID 与系列信息（与 Unity UpdateDataSource 对齐）。
export async function getAllMttSngIdsApi(
  payload: AllMttSngIdsRequest = {},
  options?: HttpRequestOptionsExt,
): Promise<ApiResponse<AllMttSngIdsData>> {
  const response = await http.post<ApiResponse<AllMttSngIdsData>>(
    '/roomcenter/user/all/mtt/sng/ids',
    payload,
    options,
  )
  return response.data
}
export async function getGuestAllMttSngIdsApi(
  payload: GuestAllMttSngIdsRequest = {},
  options?: HttpRequestOptionsExt,
): Promise<ApiResponse<AllMttSngIdsData>> {
  const response = await http.post<ApiResponse<AllMttSngIdsData>>(
    '/roomcenter/guest/all/mtt/sng/ids',
    payload,
    options,
  )
  return response.data
}

// 对齐 Unity HttpMTTUserWalletProtocol.API。
export async function getMttUserWalletApi(
  mttId: number | string,
  clubId?: number,
): Promise<ApiResponse<MttUserWalletData>> {
  const response = await http.post<ApiResponse<MttUserWalletData>>(
    `/roomcenter/mtt/${mttId}/user_wallet`,
    clubId ? { club_id: clubId } : {},
  )
  return response.data
}

const MTT_BUY_IN_GPS_DISTANCE = 10024
const mttBuyInRestrictionCodes = [10023, MTT_BUY_IN_GPS_DISTANCE, 10025, 10026]
type MttBuyInResponse = ApiResponse<MttBuyInData | null>

// 对齐 cocos /api/roomcenter/mtt/{id}/buyin。
export async function mttBuyInApi(
  mttId: number | string,
  payload: MttBuyInRequest = {},
  gpsDistance?: number,
): Promise<MttBuyInResponse> {
  let result: MttBuyInResponse
  try {
    const response = await http.post<MttBuyInResponse>(`/roomcenter/mtt/${mttId}/buyin`, payload, {
      suppressBusinessToast: true,
      suppressBusinessCodes: mttBuyInRestrictionCodes,
    })
    result = response.data
  } catch (error) {
    const body = isAxiosError<MttBuyInResponse>(error) ? error.response?.data : undefined
    if (!body || !mttBuyInRestrictionCodes.includes(body.code)) throw error
    result = body
  }

  if (result.code === MTT_BUY_IN_GPS_DISTANCE) {
    const distance = [result.data?.limit_gps_distance, gpsDistance].find(
      (value) => value != null && Number.isFinite(value) && value > 0,
    )
    showGameToast(
      distance === undefined
        ? t('MttApplyGpsTooClose')
        : t(`ServerErrorCode_${result.code}`, { distance }),
    )
  } else if (result.code !== 0) {
    const message = resolveGameToastMessage(`ServerErrorCode_${result.code}`)
    showGameToast(message || result.message)
  }
  return result
}

// 对齐 cocos /api/roomcenter/mtt/{id}/quit。
export async function mttQuitApi(mttId: number | string): Promise<ApiResponse<unknown>> {
  const response = await http.post<ApiResponse<unknown>>(`/roomcenter/mtt/${mttId}/quit`, {})
  return response.data
}

// 对齐 cocos /api/roomcenter/mtt/{id}/rebuy。
export async function mttRebuyApi(
  mttId: number | string,
  payload: MttRebuyRequest = {},
): Promise<ApiResponse<unknown>> {
  const response = await http.post<ApiResponse<unknown>>(`/roomcenter/mtt/${mttId}/rebuy`, payload)
  return response.data
}

// 对齐 cocos WebClubRoomSitApplyRecords.API
export async function postClubRoomSitApplyRecordsApi(
  payload: ClubRoomSitApplyRecordsRequest = {} as ClubRoomSitApplyRecordsRequest
): Promise<ApiResponse<ClubRoomSitApplyRecordsResponseData>> {
  const response = await http.post<ApiResponse<ClubRoomSitApplyRecordsResponseData>>('/roomcenter/club/room/apply/list', payload)
  return response.data
}

// 对齐 cocos WebClubDelayAudit.API
export async function postClubDelayAuditApi(
  payload: ClubDelayAuditRequest = {} as ClubDelayAuditRequest
): Promise<ApiResponse<ClubDelayAuditResponseData>> {
  const response = await http.post<ApiResponse<ClubDelayAuditResponseData>>('/roomcenter/club/room/apply/delay/audit', payload)
  return response.data
}

// 对齐 cocos WebClubDelayList.API
export async function postClubDelayListApi(
  payload: ClubDelayListRequest = {} as ClubDelayListRequest
): Promise<ApiResponse<ClubDelayListResponseData>> {
  const response = await http.post<ApiResponse<ClubDelayListResponseData>>('/roomcenter/club/room/apply/delay/all/list', payload)
  return response.data
}

// 对齐 cocos WebUserRoomSitApplyRecords.API
export async function postUserRoomSitApplyRecordsApi(
  payload: UserRoomSitApplyRecordsRequest = {} as UserRoomSitApplyRecordsRequest
): Promise<ApiResponse<UserRoomSitApplyRecordsResponseData>> {
  const response = await http.post<ApiResponse<UserRoomSitApplyRecordsResponseData>>('/roomcenter/user/apply/list', payload)
  return response.data
}

// 对齐 cocos WebRoomClubApplyAudit.API
export async function postRoomClubApplyAuditApi(
  payload: RoomClubApplyAuditRequest = {} as RoomClubApplyAuditRequest
): Promise<ApiResponse<RoomClubApplyAuditResponseData>> {
  const response = await http.post<ApiResponse<RoomClubApplyAuditResponseData>>('/roomcenter/club/room/apply/audit', payload)
  return response.data
}

// 对齐 cocos WebRoomCenterUserMatchList.API
export async function postRoomCenterUserMatchListApi(
  payload: RoomCenterUserMatchListRequest = {} as RoomCenterUserMatchListRequest,
  options?: HttpRequestOptionsExt,
): Promise<ApiResponse<RoomCenterUserMatchListResponseData>> {
  const response = await http.post<ApiResponse<RoomCenterUserMatchListResponseData>>('/roomcenter/user/mtt/sng/rooms/list', payload, options)
  return response.data
}

export async function postRoomCenterGuestMatchListApi(
  payload: RoomCenterGuestMatchListRequest = {} as RoomCenterGuestMatchListRequest,
  options?: HttpRequestOptionsExt,
): Promise<ApiResponse<RoomCenterUserMatchListResponseData>> {
  const response = await http.post<ApiResponse<RoomCenterUserMatchListResponseData>>('/roomcenter/guest/mtt/sng/rooms/list', payload, options)
  return response.data
}

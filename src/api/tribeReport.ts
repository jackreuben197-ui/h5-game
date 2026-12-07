import http from '@/api/http'
import type { HttpRequestOptionsExt } from '@/api/http'
import type { ApiResponse } from '@/api/models/common'

export interface ReportSubmission {
  room_id: number
  target_user_ids: number[]
  request_id: string
  remark?: string
}
export interface ClubReportRecord {
  id: number
  room_id: number
  room_name?: string
  target_user_id: number
  target_random_id?: number
  target_name?: string
  status: 1 | 3 | 4
  create_time: number
  date: string
}
export class ReportBusinessError extends Error {
  code: number
  constructor(code: number, message: string) { super(message); this.code = code }
}
async function postReportApi<T>(url: string, data: unknown, options: HttpRequestOptionsExt = {}): Promise<T> {
  const requestOptions: HttpRequestOptionsExt = {
    suppressBusinessToast: true,
    suppressErrorToast: true,
    ...options,
  }
  const response = await http.post<ApiResponse<T>>(url, data, requestOptions)
  if (response.data.code !== 0) throw new ReportBusinessError(response.data.code, response.data.message)
  return response.data.data
}
export const submitTribeReport = (data: ReportSubmission) =>
  postReportApi<{ ids: number[] }>('/org/tribe/report/submit', data)

// The existing public-profile contract exposes both IDs (HttpMiscCombine.UserPublicInfo).
export async function resolveReportUserIds(randomIds: number[]): Promise<Map<number, number>> {
  const data = await postReportApi<{ user_info_by_rid_resp?: Array<{ random_num: number; user_id: number }> }>(
    '/misc/combine', { api_list: [24], user_info_by_rid_req: { user_random_id: randomIds } },
  )
  return new Map((data.user_info_by_rid_resp || [])
    .filter((row) => Number.isSafeInteger(row.user_id) && row.user_id > 0)
    .map((row) => [row.random_num, row.user_id]))
}
export const getClubReportHistory = (data: { club_id: number; limit: number; offset: number }) =>
  postReportApi<{ items: ClubReportRecord[]; total: number; limit: number; offset: number }>(
    '/org/club/report/history', data, { xClub: data.club_id },
  )

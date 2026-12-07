import http from '@/api/http'
import type { HttpRequestOptionsExt } from '@/api/http'
import type { ApiResponse } from '@/api/models/common'

export interface ReportSubmission {
  room_id: number
  target_user_ids: number[]
  request_id: string
  remark?: string
}
export interface ReportCandidate {
  user_id: number
  random_id: number
  name: string
  club_id?: number
  is_seated: boolean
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
export const submitTribeReport = (data: ReportSubmission, options: HttpRequestOptionsExt = {}) =>
  postReportApi<{ ids: number[] }>('/org/tribe/report/submit', data, options)

export const getTribeReportCandidates = (data: { room_id: number }, options: HttpRequestOptionsExt = {}) =>
  postReportApi<{ items: ReportCandidate[]; total: number }>('/org/tribe/report/candidates', data, options)
export const getClubReportHistory = (data: { club_id: number; limit: number; offset: number }) =>
  postReportApi<{ items: ClubReportRecord[]; total: number; limit: number; offset: number }>(
    '/org/club/report/history', data, { xClub: data.club_id },
  )

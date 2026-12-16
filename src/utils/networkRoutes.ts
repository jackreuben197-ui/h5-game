// Static H5 and DX endpoint templates only. New or user-controlled paths fall back to /other.
const routes = new Set(`
/chat/club/inform/template/del /chat/club/inform/template/list /chat/club/inform/template/set
/chat/club/messages /chat/club/messages/new_count /chat/club/send_messages /chat/message/report
/chat/room/message/sync /chat/support/channel/list /chat/support/message/list /chat/support/message/read
/chat/support/message/send
/chromedp/qrcode/video_file
/cmsext/activity/club/add /cmsext/activity/club/admin_list /cmsext/activity/club/info
/cmsext/activity/club/my_list /cmsext/activity/club/update /cmsext/club/notice /cmsext/club/notice_get
/cmsext/club/notice_update /cmsext/club/share/apply/list /cmsext/club/share/approve/list
/cmsext/club/share/audit /cmsext/club/share/pending/list /cmsext/club/user/notice_ignore
/cmsext/exchange/ticket/create /cmsext/hot_update/template/list /cmsext/im/service/link
/cmsext/im/service/list /cmsext/mini_game/club/config/create /cmsext/mini_game/config/create
/cmsext/mini_game/tribe/config/create /cmsext/mtt/config/create /cmsext/mtt/create /cmsext/mtt/template/create
/cmsext/mtt/template/list /cmsext/mtt/template/update /cmsext/mtt/template/week_switch/update
/cmsext/room/club/batch/create /cmsext/room/club/config/create /cmsext/room/config/create /cmsext/room/create
/cmsext/room/fixed/config /cmsext/room/small_blind/ante /cmsext/room/template/create
/cmsext/room/template/delete /cmsext/room/template/list /cmsext/room/template/status
/cmsext/room/template/update /cmsext/room/tribe/config/create /cmsext/room/user/batch/create
/cmsext/room/user/template/list /cmsext/sng/club/config/create /cmsext/sng/config/create
/cmsext/sng/tribe/config/create /cmsext/user/complaint/report /cmsext/wheel/template/list
/config/base/config/combine /config/before/login/config /config/diamond/config /config/global/config
/config/maintenance /config/maintenance_tf /config/multi_language/template /config/online_withdraw_description
/config/online_withdraw_type_list /config/private/uc/config /config/register/area /config/user/whitelist/info
/extend/extend/enter/join/game /extend/extend/game/club/list /extend/extend/game/record/list
/extend/extend/game/record/list/home /extend/extend/game/record/list/popular
/extend/extend/game/record/list/popular/home /extend/extend/game/record/list/popular/main
/extend/extend/game/record/list/popular/main/home
/gc/cowboy/room/list
/imoss/game_client/upload/audio /imoss/game_client/upload/image
/misc/agora/token /misc/article/info /misc/article/list /misc/article/num/set /misc/article/push/list
/misc/banner/list /misc/banner_lobby /misc/combine /misc/currency_description/info /misc/currency_exchage_rate
/misc/currency_exchage_rate/list /misc/face/detect /misc/face/liveness/multi_photo /misc/face/recog
/misc/face/recog/check /misc/face/recog/confirm /misc/face/recog/request /misc/face/recog/result
/misc/face/recog/room_last /misc/face/save /misc/face/save/limit /misc/face/seat_cancel_recog
/misc/face/seat_recog /misc/game/get_round_status /misc/game/record_round /misc/game/remove_round
/misc/game/round/list /misc/game/round/list/data_by_room /misc/game_description/info /misc/h5/display
/misc/popup/newer /misc/report/feedback_question /misc/translate
/msg/message/clear_unread /msg/message/list /msg/message/read /msg/message/red_num
/msg/message/system/broadcast/num /msg/message/todo /msg/message/todo/all_info /msg/message/unread
/order/club/audit/member_order /order/club/exchange /order/club/exchange_rate /order/club/member/grant
/order/club/member_order/list /order/club/order/detail /order/club/order_list /order/club/recharge
/order/club/withdraw /order/tribe/order/audit /order/tribe/order_list /order/tribe/recharge
/order/tribe/recharge_gold /order/tribe/transfer_diamond/to_tribe /order/tribe/transfer_diamond/to_user
/order/tribe/withdraw /order/user/club_order/cancel /order/user/exchange /order/user/order_records
/order/user/recharge /order/user/recharge_no /order/user/usdt/order/list /order/user/usdt/recharge
/order/user/withdraw
/org/club/admin/add_admin /org/club/admin/create_room_switch /org/club/admin/del_admin
/org/club/admin/delele/user /org/club/admin/has /org/club/admin/list /org/club/admin/lock/user
/org/club/admin/permission_switch /org/club/admin/unlock/user /org/club/agent/credit/balance
/org/club/agent/credit/limit /org/club/agent/invitation /org/club/agent/list /org/club/agent/ratio/info
/org/club/agent/ratio/update /org/club/agent/user_list /org/club/agent/user_list_cover /org/club/clone/apply
/org/club/club_user/wallet /org/club/club_wallet/stats /org/club/create /org/club/create/is_first
/org/club/credit/balance /org/club/credit/limit /org/club/credit/log /org/club/default
/org/club/delay_room_audit_switch/update /org/club/disband /org/club/fund/detail
/org/club/fund/gold_change/log /org/club/info /org/club/invitation /org/club/jackpot/recharge
/org/club/jackpot/template/create /org/club/jackpot/template/del /org/club/jackpot/template/list
/org/club/jackpot/template/update /org/club/jackpot/withdraw /org/club/join/list /org/club/level_benefit
/org/club/level_cost /org/club/level_info /org/club/level_up /org/club/list /org/club/master/slave_club/list
/org/club/master/slave_club/ratio /org/club/master/slave_club/remark /org/club/member/list
/org/club/member/ordinary_list /org/club/member/rake_back /org/club/modify/club_desc
/org/club/modify/club_info /org/club/modify/digital_wallet_address /org/club/my_create_clubs
/org/club/report/history /org/club/role_change /org/club/search_info /org/club/set/time_zone
/org/club/set/user/uc_advance /org/club/subscription/buy /org/club/subscription/list /org/club/user/add_agent
/org/club/user/admin/has /org/club/user/del_agent /org/club/user/info /org/club/user/join/apply
/org/club/user/join/audit /org/club/user/join/cancel /org/club/user/join/list /org/club/user/page/active
/org/club/user/quit /org/club/user/quit/log /org/club/user/update /org/club/user/wallet/relation/grant
/org/club/user/wallet/relation/list /org/club/user_club /org/jackpot/template/info /org/tribe/apply_list
/org/tribe/apply_upgrade /org/tribe/audit/apply /org/tribe/black/user/list /org/tribe/check_upgrade
/org/tribe/club/fund/gold_change/log /org/tribe/club/join/apply /org/tribe/club/join/apply_list
/org/tribe/club/join/cancel_apply /org/tribe/club/kickout /org/tribe/club/list /org/tribe/club/list/all
/org/tribe/club/lock /org/tribe/club/remark /org/tribe/club/remark/list /org/tribe/club/unlock
/org/tribe/create /org/tribe/create/is_first /org/tribe/fund/gold_change/log /org/tribe/info
/org/tribe/info_by_club /org/tribe/list /org/tribe/report/candidates /org/tribe/report/submit
/org/tribe/room_permissions /org/tribe/set/time_zone /org/tribe/setting/club_profit_ratio /org/tribe/wallet
/org/user/admin/favorite /org/user/check/org /org/user/club/admin/list /org/user/new_label/read
/org/user/new_label/read/num /org/user/self_profit/bill_notify/confim /org/user/self_profit/bill_unnotify
/org/user/self_profit/unpay_records /org/user/tribe/admin/list
/oss/upload/audio /oss/upload/avatar /oss/upload/chat_audio /oss/upload/image /oss/upload/log
/pay/apple/order/recharge /pay/cpay/pay/info/create /pay/cpay/pay/info/list /pay/cpay/pay/info/update
/pay/order/info
/prop/buy /prop/chat/prop/list /prop/chat/prop/used /prop/gold/price/list /prop/list /prop/mall/goods/buy
/prop/mall/goods/detail /prop/mall/goods/list /prop/mall/pretty_id/buy /prop/mall/pretty_id/list
/prop/mall/pretty_id/total /prop/share/content /prop/share/done /prop/share/usable
/prop/shopping/apple/verifyreceipt /prop/shopping/goods_buy /prop/shopping/goods_list
/prop/shopping/google/verifyorder /prop/sign_in/activity/detail /prop/sign_in/activity/sign_in
/prop/task/task_list /prop/task/task_receive /prop/test/sign_in/activity/reset /prop/tribe/reward/info
/prop/tribe_gold/price/list /prop/user/buy_inner_prop /prop/user/check_prop_info /prop/user/offline_tickets
/prop/user/offline_tickets/gain /prop/user/offline_tickets/transfer /prop/user/prop_info
/prop/user_prop/current_pendant_list /prop/user_prop/group/list /prop/user_prop/list /prop/user_prop/mtt/list
/prop/user_prop/pendant_down /prop/user_prop/pendant_list /prop/user_prop/pendant_up /prop/user_prop/used
/prop/wheel/lottery /prop/wheel/lottery/list /prop/wheel/user/handnum
/roomcenter/club/room/apply/audit /roomcenter/club/room/apply/delay/all/list
/roomcenter/club/room/apply/delay/audit /roomcenter/club/room/apply/list /roomcenter/friend/room/apply/audit
/roomcenter/friend/room/apply/list /roomcenter/friend/rooms /roomcenter/game/watch /roomcenter/game/watch/num
/roomcenter/groups /roomcenter/guest/all/mtt/sng/ids /roomcenter/guest/all/room/ids
/roomcenter/guest/all/rooms /roomcenter/guest/contrast/rooms /roomcenter/guest/mtt/sng/rooms/list
/roomcenter/guest/rooms/list /roomcenter/history/:id/:id /roomcenter/history/view_public_cards
/roomcenter/history/view_public_cards/free_count /roomcenter/invitation/room /roomcenter/mtt/:id
/roomcenter/mtt/:id/:id /roomcenter/mtt/:id/buyin /roomcenter/mtt/:id/detail /roomcenter/mtt/:id/hranks
/roomcenter/mtt/:id/myaward /roomcenter/mtt/:id/myrank /roomcenter/mtt/:id/quit /roomcenter/mtt/:id/ranks
/roomcenter/mtt/:id/real_prize /roomcenter/mtt/:id/rebuy /roomcenter/mtt/:id/rooms
/roomcenter/mtt/:id/user_wallet /roomcenter/mtt/list /roomcenter/random_enter /roomcenter/room/info
/roomcenter/room/user_leave /roomcenter/room/user_stand_up /roomcenter/room_blinds /roomcenter/rooms
/roomcenter/rooms_and_mtt/list /roomcenter/user/all/mtt/sng/ids /roomcenter/user/all/room/ids
/roomcenter/user/all/rooms /roomcenter/user/apply/list /roomcenter/user/contrast/rooms
/roomcenter/user/mtt/sng/rooms/list /roomcenter/user/rooms/list
/stats/client/click/log /stats/club/agent/friend_data /stats/club/agent/friend_info /stats/club/profit
/stats/club/user/info /stats/club/user_profit /stats/club_data_stats/data /stats/club_data_stats/data_detail
/stats/club_data_stats/data_detail/download /stats/club_data_stats/data_detail_info
/stats/club_data_stats/data_info /stats/club_data_stats/user_detail /stats/club_data_stats/vip_game
/stats/club_data_stats/vip_user /stats/club_data_stats/weekly_report /stats/cowboy/history/room/detail
/stats/friend_room_stats /stats/friend_room_stats/data /stats/friend_room_stats/data_detail
/stats/friend_room_stats/data_detail_info /stats/friend_room_stats/data_info
/stats/friend_room_stats/user/room_detail/list /stats/friend_room_stats/user/room_id/list
/stats/friend_room_stats/user/room_stats/list /stats/friend_stats/data /stats/jackpot/award_logs
/stats/jackpot/gold_change_logs /stats/mtt/history/list /stats/mtt/history/list/data_by_date
/stats/other_user_stats/:id /stats/profit_data_stats/data_by_date /stats/profit_data_stats/data_info
/stats/profit_data_stats/user_by_date /stats/room/history/list /stats/room/insurance_data
/stats/room/insurance_info /stats/tribe/stats/current /stats/tribe/stats/data_by_date
/stats/tribe/stats/data_detail /stats/tribe/stats/data_detail_info /stats/tribe/stats/data_info
/stats/tribe/stats/download /stats/user/game/record/list /stats/user/room/match/id/list
/stats/user/room/match/list /stats/user/standings /stats/user_stats /stats/user_stats/all
/stats/user_stats/allin /stats/user_stats/card_type /stats/user_stats/rival_room_stats
/user/:id/info /user/agent/diamonds/grant /user/agent/gold/grant /user/bind_email /user/bind_phone
/user/bind_status /user/bind_third_party /user/check_email /user/check_nickname /user/check_phone
/user/club/creator/grant /user/delete /user/diamond/send /user/experience/login /user/freeze/public/list
/user/get_avatars /user/gold_change/log /user/info /user/invite_register /user/login /user/login2
/user/login_third_party /user/logout /user/modify/bringin/password/switch /user/modify/password
/user/modify/password/qk /user/modify/quick/login/switch /user/modify/user_info /user/mute /user/mute/list
/user/my_wallets /user/quick/register /user/quick_password/modify /user/quick_password/verify /user/refresh
/user/register /user/room/:id /user/room/bringin/:id /user/room_settle/detail/:id /user/send_email_code
/user/send_info /user/send_verify_code /user/sendcode /user/set_video_mask /user/trader/apply
/user/trader/apply/list /user/trader/apply/read /user/user_diamonds_wallet /user/wallet_total
/user/wallets_log /user/ws
/userproxy/im/auth/user_token
`.trim().split(/\s+/))

export function apiLabel(path: string) {
  const route = path.replace(/^\/api\//, '/').replace(/\/\d+(?=\/|$)/g, '/:id').replace(/\/$/, '')
  return routes.has(route) ? route : '/other'
}

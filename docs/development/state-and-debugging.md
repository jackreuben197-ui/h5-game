# 缓存与日志开发参考

返回 [开发入口](../../README.md) · [渠道 C 产品说明](../channel-c.md)

## 1. 日志系统

### 牌桌内大厅缓存

收到 h5Hide 即暂停房间和赛事列表的常规缓存写入，已开始的事务允许结束。Socket 仍更新内存，房间排序延后。h5Show 恢复时合并提交，房间表只保存更换过的记录，房间索引、账号参与状态和同步时间戳与房间更新在同一事务提交。修改房间字段应替换对象，原地修改不会触发增量保存。退桌前意外终止时，重启使用上次已提交的同步时间戳重新对比。切号和登出不向新账号补写旧缓存。

### 牌桌诊断日志

普通事件累积 100 条或 10 秒提交。发牌、结算、清桌处理完成或异常、页面隐藏、白屏及关键错误优先提交。未持久化的普通事件在进程异常终止时可能丢失。独立 Worker 处理批量写入、清理、导出和压缩。Worker 不可用时复用同一数据库和主键在页面异步重试，页面禁用 IndexedDB 时仍可发送留言正文。启动和每隔至少 10 分钟的下一次写入清理过期记录，导出始终限定 48 小时。每批在事务内校验总条数，避免多标签页同时写入超过上限。

前台每 30 秒、进退桌或导出时汇总存储活动，空闲大厅跳过。字节数为序列化估算，不能用于推断设备物理写盘量。验证时可在隔离的本地生产预览运行 `node tests/fixtures/verify-table-diagnostics.mjs`。


真实账号确认身份后，异常和每日任务共用同一上传额度。在同一浏览器存储区、同一站点和同一账号下，每滚动 24 小时最多自动发起一批。多标签页共享额度，跨设备、跨域和清除站点数据后的全局限频需要服务端支持。每批只包含当前账号保留的诊断事件，不附联系方式、设备名称或玩家留言。

| 入口 | 触发时机 | 后台记录与清理 |
| --- | --- | --- |
| 异常 | 同标签页前台中断、跨窗口残留、持续渲染异常、网络重连耗尽，按此顺序优先选标题。共用每日额度，首次可提前提交 | H5游戏日志(异常中断)、H5游戏日志(跨窗口残留)、H5游戏日志(渲染异常)、H5游戏日志(网络异常) |
| 每日 | 没有待提交异常时按每日计划执行。首次从最早可用记录起算，之后与异常共用 24 小时间隔 | H5游戏日志(每日) |
| 主动留言 | 真实账号在「我的 → 留言板」填写反馈并提交，无需等待自动任务 | 沿用留言标题。提交留言不清理本地记录，不改变自动上报时间 |

异常标记来自前台检查点恢复（`table.interrupted`、`table.orphan`）、`screen.persistent` 或重连耗尽（`ws.failed` 原因 1 或 2）。标题指示本批最优先的信号，不能证明浏览器崩溃。普通刷新、后台中断、短暂渲染告警、单次慢请求和正常离桌不单独触发异常上传。容量清理时优先保留对应异常前 15 分钟的记录，仍受 48 小时及 20,000 条上限约束。同源多窗口通过 IndexedDB 事务按账号、检查点时间与文档标识去重，保留 48 小时内最近 64 个标识，上传后继续生效。存储不可用时无法保证去重。

仅在前台联网、身份已确认、未进桌且恢复检查已完成时，延迟 5 秒检查。退桌、回前台或恢复网络后重新检查。IndexedDB 的 delivery 表按账号保存调度时间和两分钟互斥租约。按每批 256 条导出，支持时使用 gzip。发出文件请求前先持久化 24 小时限额，文件上传或后台登记失败均保留本地记录，等下一窗口重新导出。只有网络请求前的本地准备失败才可在 5 分钟后重试。两步均成功后原子清理本次快照，上传期间新增的记录保留。旧版记录沿用已有截止时间，旧版待登记文件不单独补发，保留本地日志。使用本地生产预览执行 `node tests/fixtures/verify-diagnostic-delivery.mjs` 验证调度、去重、旧版迁移及手动提交，所有请求均在隔离环境模拟。

独立 H5 记录牌桌可见状态和 WS 收包，同页 DX 通过 `dx:table-diagnostic` 发送处理阶段及采样数据，网络诊断使用 `dx:network`。只接收白名单事件及限定范围的数字，网络事件另允许主机名和固定接口模板。禁止记录控制台日志、异常原文、完整请求地址、请求内容、令牌、牌面、音视频内容或玩家输入。H5 统一写入 IndexedDB 的 `h5-table-diagnostics` 库，按账号导出。保留最近 48 小时，同站点所有账号合计最多 20,000 条，先达到的限制生效。强制终止可能丢失未完成的写入。

提交时将当前账号最近 48 小时内的记录作为 `file` 发往 `/api/oss/upload/log`，再将返回地址作为 `log_url` 随 `/api/misc/report/feedback_question` 发送。日志读取或上传失败时仍提交文字，后台可根据 `log_url` 判断是否收到附件。留言提交失败时保留草稿。文件名为 `h5-dx-v1-<时间戳>.gz`，不支持压缩流时为 `.txt`。解压后每行一个 JSON 对象。按 `session` 区分会话，按 `seq` 查看先后顺序，`time` 是 Unix 毫秒时间戳。

#### 游戏场景加载失败

先按 session 查 scene.blocked，判断点击时是仍在加载、已有失败，还是已挂载但尚未完成握手。再看同会话的 scene.failed、scene.step 和 scene.bridge。启动早于账号确认时，只在内存暂存最多 12 条启动记录，并使用原始时间写入首个真实账号。未确认账号就关闭页面可能没有日志。只有异常和入桌拦截会要求立即刷写这些启动记录，上传仍沿用每日及留言机制。

| 事件 | values 从左到右，耗时单位毫秒 |
| --- | --- |
| scene.start | 构建号高 32 位、低 32 位、样式表数量、启动时 performance.now、环境位 |
| scene.step | 刚进入的阶段、上一阶段耗时、启动累计耗时、环境位 |
| scene.failed | 失败阶段、错误类别、阶段耗时、累计耗时、CSS 文件序号（从 0 开始，其他为 -1）、资源 HTTP 状态（0 未知）、环境位、构建号高位、低位 |
| scene.script | JS 导入失败时最多四条。asset 仅含本版本清单中的脚本相对文件名。数值依次为来源（1 入口、2 报错指向、3 HTTP 异常候选、4 堆栈涉及、5 仅加载过）、HTTP 状态、耗时毫秒、传输字节、解码后字节、错误类别。-1 表示不可得，0 不足以判断 HTTP 失败。来源 4 和 5 仅供对照，不单独认定故障 |
| scene.bridge | 0 H5 就绪、1 首次由 ccReady 完成握手、2 首次由 ccAck 完成握手。随后为距 H5 就绪毫秒、当前阶段、距 DX 启动毫秒、环境位。无起点时为 -1 |
| scene.blocked | 1 普通桌或 2 赛事桌、是否弹刷新框、距 H5 就绪毫秒、当前阶段、停留毫秒、错误类别、环境位、构建号高位、低位 |

阶段 0 无 DX 启动记录、1 样式组、2 JS 入口导入、3 运行时配置、4 挂载、5 挂载完成。握手可在挂载期间完成。错误类别 0 未捕获失败、1 样式加载错误、2 其他、3 TypeError、4 SyntaxError、5 NetworkError、6 SecurityError、7 AbortError、8 ReferenceError。脚本导入的 TypeError 可能源自依赖模块、网络或执行错误。HTTP 状态仅为浏览器能提供的目标资源状态，不能据此推断依赖文件的状态。

环境位按位相加，1 离线、2 后台、4 已设 CC_READY、8 存在 CocosBridge、16 存在 H5Bridge。scene.start 只含前两位。构建号分高低两段，各转为 8 位十六进制补零后拼接，对照 web-mobile/version.json 的 buildId。开发入口无发布号，两段均为 0。未保存异常原文、资源完整地址、Token 或桌号。

#### 网络与卡顿

优先按玩家反馈时间和 session 查看同一分钟的记录。时间单位为毫秒。host 只含主机名，不含协议、端口、路径或查询参数。route 为去掉 /api 前缀的已知接口模板，数字 ID 替换为 :id，未收录的接口统一为 /other。新增业务接口时同步维护 src/utils/networkRoutes.ts。来源 1 网页、2 H5 API、3 DX API、4 WebSocket。请求耗时含客户端处理、网络和服务端等待，不能直接归为服务器耗时。

| event | values 从左到右 |
| --- | --- |
| net.host | 来源。登录、进桌和主机变化时记录，实际地址看 host |
| api.sample | 来源、非取消请求数、平均、最大、≥800 数、失败数、取消数、被限频的明细数、是否在桌、>300 数、≥1500 数、>3000 数。各档为累计数 |
| api.issue | 来源、耗时、HTTP 状态（未取得为 0）、结果。0 成功、1 HTTP 错误、2 超时、3 网络或传输错误、4 主动取消（只汇总）、5 业务错误、6 DX 响应解析错误 |
| ws.connect | 本次建立连接耗时、是否重连、从断开到恢复的耗时 |
| ws.rtt | 可配对数、平均、最大、P95、未回心跳峰值、重连成功次数、未计时回复数、≥800 数、是否在桌。没有有效样本时不可把 0 当成低延迟 |
| ws.high / ws.backlog | 单次心跳耗时 ≥800 / 同时未回的心跳数 ≥2。无序号时重叠心跳只计积压，全部回复或重连后才恢复配对 |
| net.action | 操作编号（1 弃牌、2 过牌、3 跟注、4 加注、5 全下、6 Straddle）、命令进入到发起请求、发起请求到回执处理完成、结果（0 成功、1 失败、4 取消）。包含自动操作，准备阶段可能在等钱包接口 |
| net.render | 0、样本数、平均、最大、≥300 数。首位为 1 时第二位是单次慢渲染耗时。统计所有玩家的操作广播从到达 DX 到本次同步视图更新完成，不代表屏幕实际呈现，也不假设紧随本人的操作回执 |
| ui.pause | 1 定时器额外延迟或 2 牌桌动画帧等待、耗时、是否在桌。首位为 0 是汇总，随后为异常采样数、平均、最大、≥1000 数、是否在桌。每 250ms 抽样，≥300 才记，两个信号可能来自同一次停顿 |

真实账号前台采样，每分钟、进退桌、切后台、切换账号和导出时汇总，跨后台或跨账号的计时不纳入延迟。API 失败或 ≥800ms 才单列，按来源、域名、接口及结果去重。异常明细同类间隔 5 秒，每分钟共享 20 条预算，另保留每分钟最多 60 条成功操作。日志上传、反馈请求不参与统计。无额外测速请求，不触发异常上传。

对比同一时间的 ws.rtt、ws.sample、net.action、net.render 和 ui.pause。主线程阻塞也可能推迟心跳回调。只有操作慢时先看准备阶段与回执，再结合服务器日志。白屏诊断字段如下。

| event | values 的顺序或事件含义 |
| --- | --- |
| boot | 独立运行、导航为 reload、屏幕宽和高、系统（1 iOS、2 Android、0 其他）、系统主次版本、getTimezoneOffset 分钟值、H5 构建时间戳 |
| table.enter / table.exit | H5 观察到的牌桌激活和退出。退出附本次激活至今秒数（含后台）、DX 成功处理的新手牌局数，不含入桌快照 |
| table.interrupted | 同一标签页及账号发现未关闭的牌桌标记。距上次标记毫秒数、标记时入桌秒数、已处理手数、当时是否后台 |
| winner / clear / deal | WS 代理收到结算、清桌、开始发牌消息，不能证明动画已完成 |
| dx.deal / dx.winner / dx.clear | DX 开局、结算及清桌消息处理，0 开始、1 同步处理完成、2 忽略、3 失败。清桌完成不代表系统已回收内存 |
| dx.cards / dx.payout | RoundMotion 手牌飞入和派彩按批次记录状态、耗时毫秒。0 开始、1 完成、2 跳过（例如降载）、3 失败、4 取消。未使用 RoundMotion 的皮肤不发送这些事件 |
| dx.release | 牌桌视图销毁，0 开始、1 完成 |
| sample | canvas 数量、总像素、video、audio、img 数量、入桌秒数、已处理手数、原因（0 前台入桌、1 前台每 30 秒、2 DX 成功清桌后、3 退出前、4 清桌消息处理前） |
| dx.sample | 布局（1 初代、2 经典、3 均衡、4 竞技）、桌布 ID（0 纯色）、降载、音视频房、已加入音视频、麦克风有效、RoundMotion 动画数、待执行定时器数、播放中的音效和音乐数、音频缓存条目数。DX 首次渲染及收到 h5:table-sample 时采样 |
| dx.perf | 前台采样时长 ms、平均 FPS × 10、最长帧间隔 ms、长任务数、最长任务 ms、收包数、最长本地收包等待 ms（含解码，和网络往返耗时分开看）、最长状态处理 ms、最长同步渲染 ms、标志位（1 采样结束时已入座，2 支持长任务统计，4 连续两个 5 秒窗口低于 20 FPS）。缺少标志 2 时不能据零值断定没有长任务 |
| dx.countdown | 跳秒前后显示秒数、两次更新间隔 ms、系统时钟与单调时钟的差值绝对值 ms、操作按钮标志（0 头像）、留座标志、已入座标志。同手同座同截止时间才比较，恢复前台最初 2 秒忽略，同一账号 2 秒内重复跳秒只记一次 |
| stall | 前台两秒定时器额外延迟至少两秒后记录延迟毫秒、入桌秒数、手数。只反映调度延迟，完全卡死期间无法写日志 |
| ws.close / ws.retry | 关闭代码或重连次数。ws.open、ws.error、ws.restored、ws.failed 记录连接阶段。ws.failed 首位 0 鉴权失败，1 重连总超时，2 重连次数耗尽 |
| error / rejection | 错误类型编号（0 Error、1 TypeError、2 RangeError、3 ReferenceError、4 SyntaxError、5 DOMException、-1 未知），error 另有行列号 |
| resource | 资源元素编号（0 IMG、1 SCRIPT、2 LINK、3 AUDIO、4 VIDEO、-1 其他） |
| pagehide / pageshow | 事件的 persisted 标记。hidden、visible、offline、online、contextlost、contextrestored 和 mount.failed 记录环境变化 |
| table.request / dx.load | H5 隐藏至牌桌激活、DX 预加载。状态和耗时毫秒。0 开始、1 成功、2 请求结束未激活或预加载失败 |
| dx.build / dx.asset | 前者记录 DX 构建时间戳。后者记录资源类型（1 图片、2 音频、3 Spine 图集、4 开场静图、5 开场特效）及原因（1 超时、2 加载异常、3 解码失败） |
| dx.board / dx.bet / dx.fold / dx.collect | 公共牌、下注、弃牌、收池动画，状态和耗时同 dx.cards。一次动画批次只出一个结束结果 |
| dx.cancel | 动画种类（1 手牌、2 公共牌、3 下注、4 弃牌、5 收池、6 派彩），原因（1 手牌或房间重置、2 同步、3 切后台、4 销毁、5 通用取消、6 动画任务中断） |
| dx.sound | 1 结算或 2 收池、触发时音效开启且页面可见。无法证明设备实际出声 |
| dx.resources | 时点、图片数与估算 KiB、缓存的表情类 Spine 图集数与估算 KiB、当前已跟踪纹理数与估算 KiB、音效缓存条目与解码 PCM KiB、当前 Spine 画布数 |
| dx.scene | 时点、活动 Spine 数、牌桌子节点数、飞行元素数、本地轨道、远端音频和视频轨道、RoundMotion 动画和定时器、活动声音数 |
| dom.sample | 文档元素数、首个牌桌内元素数、飞行元素数、媒体标签数、媒体标签关联的存活轨道数、牌桌根数量 |
| ws.sample / ws.slow | 窗口收包数、距末包毫秒、Blob 转换中数量及峰值、最大事件调度等待和同步处理耗时、关键消息等待渲染毫秒。慢处理另记耗时（≥250ms）及转换中数量。非服务器 RTT |
| screen.sample | 阶段、距 DX 渲染通知和抽查帧回调的毫秒数、可疑位、已确认位。时钟未建立时为 0 |
| screen.fault / screen.recovered | 异常位、阶段、距帧回调、距渲染通知、距收包、关键消息等待毫秒。恢复仅记录先前异常位 |
| screen.persistent | 异常位、阶段、持续毫秒。前台同一症状连续确认后再持续 30 秒才升级，加载沿用已有前台 30 秒门槛。关键消息等待仅计算 DX 当前桌接受并即将应用的发牌、行动、结算和清桌消息，原始收包计数仍包含其他桌 |
| table.orphan / table.last | 前者与 table.interrupted 同格式，但只有跨标签页弱证据。后者为上次检查点的入桌秒数、手数、后台标记、阶段、最近动画种类及状态、距渲染、帧回调、收包的毫秒数、异常位 |
| table.context | 上次检查点的玩法标志加 16、布局、桌布编号、降载、四种特效阶段、弹窗位、页面、进桌来源页面、离桌原因、最近重连状态。玩法为 0 表示未收到新版 DX 数据，16 才表示普通桌 |
| dx.mode | 可组合的玩法位。鱿鱼 1、蘑菇 2、暴击 4、赛事 8，0 为普通桌。布局、桌布和降载沿用 dx.sample |
| dx.special | 特效（1 鱿鱼开场、2 鱿鱼结算、3 蘑菇移动、4 暴击开场）、实现（1 图片、2 Spine、3 界面动画）、阶段（1 触发、2 就绪、3 开播、4 完成、5 取消、6 失败、7 释放）、本次触发以来的毫秒数 |
| dx.panels | 同时打开的弹窗位。第 0 至 16 位依次为战绩、牌谱、资料、战绩内资料、聊天、个性设置、带入、鱿鱼结算、鱿鱼介绍、保险、二套牌、确认、赛事战绩、牌局配置、表情、带出、菜单。未覆盖的外部浮层不会置位 |
| dx.entry | 1 H5 牌桌请求、2 H5 赛事请求、3 DX 尝试恢复在座房间。请求来源不能证明玩家点击或进桌成功 |
| dx.leave | 原因、协议离桌码。1 主动离桌、2 强制离桌、3 游戏结束、4 其他服务端通知、5 客户端进桌或同步错误退出、6 账号或凭据变化、7 宿主退出指令、8 赛事流程退出。强制离桌不能识别具体操作者 |
| dx.link / table.depart | 重连状态为 0 未记录、1 重连成功、2 重连失败。table.depart 依次记录结束时的离桌原因和最近重连状态，原因 0 表示未知。仅重连失败不会记为离桌 |
| page.view | 上一页面、当前页面、是否仍在牌桌。0 未知、1 首页、2 渠道桌、3 朋友桌、4 俱乐部、5 消息、6 我的、7 赛事、8 赛事详情、9 结束页、10 留言、11 俱乐部子页、12 其他 H5、13 牌桌加载、14 牌桌。按前台路由与 H5 根节点显示状态判断，不保存路径或查询参数 |
| restart | 0 普通刷新、1 同标签页前台中断、2 本地残留前台标记，间隔不超过 5 分钟的连续次数、距上次毫秒数。普通刷新单独不会触发异常提交 |
| stack | 来源（1 脚本异常、2 Promise、3 挂载），最多三组同源文件名指纹、行号、列号。对相同构建产物的文件名逐字符计算无符号 32 位 hash = hash × 31 + 字符码，初值为 0。排除查询串及错误原文 |
| storage.sample | 在桌标志、房间通知数、成功提交批次、房间行数、房间含索引 JSON 字节、最长提交毫秒、赛事缓存写入次数、缓存失败次数、延后请求数 |
| storage.logs | 在桌标志、已完成的日志批次、日志条数、日志 JSON 字节、最长写入毫秒、降级任务数 |
| log.health | 账号本次累计写入失败条数、队列丢弃条数、本窗口最慢写入毫秒及队列峰值、本次采样耗时及最长检查点写耗时（毫秒） |

**排查顺序**

1. 对照反馈时间按 session、seq 找到 screen.fault 或重启前最后一条记录。前台每 5 秒覆盖检查点，正常离桌、换号和 pagehide 清除。没有标签页记录时，同账号本地前台标记连续 16 秒未更新才推断为 table.orphan，此间暂缓自动提交。页面被挂起、多开或强退也可能留下标记。换号也能产生 boot。
2. 阶段的十位 1 至 5 依次为加载、发牌、结算、清桌、释放，个位取对应事件状态。对照收包、DX 处理、动画和下一次渲染通知。动画开始可以早于同步处理完成。旧 DX 没有渲染通知时不推断收包后停绘。
3. 前台每 5 秒检查，连续两次命中同一位才报告。1 根消失、2 尺寸为零、4 不可见、8 加载至少 30 秒、16 帧回调至少 9 秒未到、32 关键消息后至少 8 秒未收到渲染通知。入桌请求未激活时单独计前台 30 秒超时。页面完全卡死时只能在恢复或重启后分析。DOM 与回调正常也不能排除合成层白屏。
4. 资源时点 0 首次渲染、1 H5 常规完整采样、2 第 10、50 及每 100 手清桌后、3 和 4 视图销毁前后。普通清桌前后仅轻量采样。比较同一布局与降载模式下的稳定趋势，先排除预热。图片及纹理按宽 × 高 × 4 估算，可能重复，模块缓存可跨桌保留。销毁后视图内计数不能证明系统已回收资源。确认 iOS 内存终止仍需同一时段系统日志。

用 `H5_AUDIT_BASE` 指向本机生产预览后运行 `node tests/fixtures/verify-table-diagnostics.mjs`，接口及牌桌消息均使用模拟数据。

### 开发控制台

位置：`src/utils/logger.ts`

统一封装 `console.log/info/warn/error`，支持全局 level 控制和单 logger 独立开关。

### 1.1 Level 说明

| Level | 输出内容 |
|-------|---------|
| `debug` | debug / info / warn / error |
| `info` | info / warn / error |
| `warn` | warn / error |
| `error` | error |
| `silent` | 全部静默 |

开发环境默认 `debug`，生产环境默认 `warn`（可被 `VITE_DROP_CONSOLE=true` 在构建时彻底抹除）。
内置 LOG 面板仅在 Vite 开发服务器上加载。所有构建包均移除面板、内存日志缓存和控制台调试接口，旧的 `VITE_DEBUG_CONSOLE` 与 `h5_debug` 设置不再生效。发布环境继续使用独立的持久化诊断日志。

### 1.2 在模块中使用

```ts
import { createLogger } from '@/utils/logger'

const log = createLogger('[myModule]')

log.debug('详细数据', { key: value })  // 仅 debug level 输出
log.info('状态变更')
log.warn('异常降级:', error)
log.error('致命错误:', error)
```

同 tag 多次调用 `createLogger` 返回同一实例（注册表单例）。

### 1.3 已注册的 logger 及职责

| Tag | 文件 | 职责 |
|-----|------|------|
| `[ws]` | `bridge/ws/wsProxy.ts` | WS 连接状态、重连、鉴权 |
| `[wsSend]` | `bridge/ws/wsProxy.ts` | WS 发包（每个 packet 详情） |
| `[wsRecv]` | `bridge/ws/wsProxy.ts` | WS 收包（每个 packet 详情） |
| `[bridge][h5->cc]` | `bridge/core/cocosBridgeChannel.ts` | H5 发给 Cocos 的非转发消息 |
| `[bridge][cc->h5]` | `bridge/core/cocosBridgeChannel.ts` | Cocos 发给 H5 的非转发消息 |
| `[bridge]` | `bridge/channels/uiChannel.ts` | navigate / visibility 等 bridge UI 事件 |
| `[roomList]` | `stores/roomList.ts` | 房间列表拉取与 WS 推送 |
| `[mttList]` | `stores/mttList.ts` | MTT 列表拉取与 WS 推送 |
| `[i18n]` | `i18n/index.ts` / `utils/multiLanguageTemplate.ts` | 语言包加载 |
| `[h5]` | `main.ts` | 应用挂载 |

### 1.4 运行时动态控制

仅本地开发时可在浏览器控制台通过 `window.__log` 调用以下方法。

```js
// 查看所有 logger 及当前 level
__log.list()

// 全局静默 debug/info（常用：关掉 WS/Bridge 刷屏）
__log.setGlobalLevel('warn')

// 单独控制某个 logger
__log.setLevel('[wsSend]', 'silent')      // 关掉 WS 发包日志
__log.setLevel('[wsRecv]', 'silent')      // 关掉 WS 收包日志
__log.setLevel('[bridge][h5->cc]', 'silent')  // 关掉 H5→Cocos 消息
__log.setLevel('[bridge][cc->h5]', 'silent')  // 关掉 Cocos→H5 消息

// 恢复某个 logger 跟随全局
__log.setLevel('[wsSend]', null)

// 公告富文本外链默认使用浏览器跳转
__log.getIframeMode()       // false

// 开启 iframe 模式（仅影响公告富文本中的第三方链接）
__log.setIframeMode(true)

// 恢复默认浏览器跳转模式
__log.setIframeMode(false)
```

也可以在页面的 `LOG` 调试面板中，通过“公告链接”一栏的按钮直接切换。

### 1.5 在组件生命周期中临时调试

需要调试某个页面时，在生命周期内临时提升特定 logger 的 level，离开时恢复：

```ts
import { setLoggerLevel } from '@/utils/logger'
import { onMounted, onUnmounted } from 'vue'

onMounted(() => {
  setLoggerLevel('[ws]', 'debug')
  setLoggerLevel('[wsSend]', 'debug')
})
onUnmounted(() => {
  setLoggerLevel('[ws]', null)    // null = 恢复跟随全局
  setLoggerLevel('[wsSend]', null)
})
```

### 中断前的特效和返回大厅判断

先按同一账号、会话和时间对应上次的 `table.last`、`table.context` 与紧随其后的 `table.interrupted` 或 `table.orphan`。原检查点的 4 项、12 项格式继续读取，旧版没有新增上下文。新版 22 项格式将 10 个上下文数字放在原有计数与末尾文档标识之间。沿用原定时检查点，特殊动画触发、开播、结束清理和弹窗变化等关键节点在状态变化时补写。没有新增定时器或上传请求。

特效阶段从个位到千位依次对应鱿鱼开场、鱿鱼结算、蘑菇移动、暴击开场。各位独立记录最近一次状态，0 未观测，1 至 6 同 `dx.special`，7、8、9 分别为正常、取消、失败后释放。例如 1003 表示暴击刚触发，鱿鱼开场已开播。图片开播依据加载回调，结束依据配置时长。结算淡入完成后弹窗仍可见，关闭才释放。已释放的值会保留到下一次触发，不能当作仍在播放或显存已归还的证据。

同一会话有 `table.depart`、`table.exit` 和大厅页面事件时，可追溯正常退出路径。新会话先恢复中断检查点、再出现大厅页面事件时，支持重新启动后回到大厅的判断。仅有大厅 API 请求不能证明页面可见。缺少终止事件可能源于日志未及时落盘，不能据此认定某段动画导致系统终止。

## 2. 用户级本地缓存（IndexedDB）

### 2.1 目标

- **切换用户天然隔离**：A 账号登出后 B 账号登录，互相看不到对方的缓存。
- **不卡加载**：首屏先用本地缓存渲染，后台静默 fetch 覆盖更新。
- **按"用户 → 俱乐部"分层扩展**：后续要缓存某 club 的成员列表、房间列表等不需要重新设计存储结构。
- **H5 与 Cocos 共用一份库**：cocos 不再开自己的 `cc_cache_user_*`，所有持久化经 bridge 委托给 H5（详见 [Bridge 持久化代理](../../src/bridge/README.md#10-持久化代理storage-bridge)）。

官网 A/B 活动公告保存到公共库 `public_cache.official_activity`，按访问 `origin + official_channel` 分桶，仅缓存联盟 ID、标题、正文及链接，不缓存 A/B 版本和品牌配置。打开弹窗先展示内存或本地公告，并行请求最新配置；刷新不显示加载或失败提示，失败时保留旧内容。服务端清空公告或链接改绑后，以成功响应覆盖当前内容和对应缓存；迟到的缓存读取或其他链接的响应不得覆盖当前公告。

### 2.2 整体布局

```
浏览器 IndexedDB（per origin）
├── public_cache                  ← 全用户共享（多语言模板、全局配置等）
│   ├── multi_language_template
│   ├── app_config
│   ├── diamond_config
│   └── official_activity           ← 按 origin + official_channel 隔离的官网公告
│
├── user_cache_1001               ← 用户 1001 的私有 db（H5 + Cocos 共用）
│   ├── club_list                 ← h5 自己的：用户 1001 的俱乐部列表
│   │   ├── (key: clubId)
│   │   └── ...
│   ├── table_user_base_info      ← cocos 通过 bridge 写：牌桌内玩家公共信息
│   ├── table_user_data_info      ← cocos 通过 bridge 写：牌桌内玩家战绩
│   └── game_replays              ← cocos 通过 bridge 写：局内牌谱
│
├── user_cache_1002
│   └── ...
│
└── ...
```

**db 命名**：`user_cache_${userId}`，H5 与 Cocos 共用同一份；cocos 端通过 `ccStorageOp` 把读写转发到 H5 进程。

**为什么 per-user 一个 db**：

- 退出登录 / GDPR 类清理可一次 `indexedDB.deleteDatabase(name)` 干净抹除。
- 一个用户的 schema 升级不影响其他用户。
- DevTools 调试时按用户一目了然。
- 浏览器存储配额是 per-origin 而不是 per-db，多 db 不额外吃配额。

### 2.3 公共 API：`userCache(userId)`

源码：`src/utils/userCache.ts`

```ts
const cache = userCache(userId)

// 读
await cache.get<T>(storeName, key)
await cache.getAll<T>(storeName, range?)

// 写
await cache.put(storeName, key, value)
await cache.bulkReplace(storeName, entries, range?)

// 删
await cache.delete(storeName, keyOrRange)
await cache.clear(storeName)
```

**约定：**

- 所有 op 异常都被吞掉并 `log.warn`，只返回 fallback（读：`null` / `[]`；写：静默）。缓存层失败不应阻塞业务。
- `userId` 为空时所有 op 直接 no-op，调用方不用每次自己判空。
- 同一个 `userId` 的 db 连接被缓存，重复调用 `userCache(uid)` 不会重复 `indexedDB.open`。

#### `bulkReplace` 的两种用法

```ts
// 1. 整表替换（用户级数据，如 club_list）
await cache.bulkReplace('club_list', clubs.map(c => [c.club_id, c]))

// 2. 范围替换（俱乐部级数据，只替换某个 club 的分片）
await cache.bulkReplace(
  'club_members',
  members.map(m => [[clubId, m.user_id] as [string, string], m]),
  IDBKeyRange.bound([clubId], [clubId, []]),
)
```

### 2.4 键策略

| 场景               | 推荐 key                | 范围查询                                              |
| ------------------ | ----------------------- | ----------------------------------------------------- |
| 用户级数据         | 简单 key（如 `clubId`） | `getAll()`                                            |
| 俱乐部级数据       | `[clubId, subId]`       | `IDBKeyRange.bound([clubId], [clubId, []])`           |
| 用户 + 房间        | `[roomId]`              | `getAll()`                                            |

**为什么用复合键 `[clubId, subId]` 而不是字符串拼接 `"${clubId}_${subId}"`：**

- 范围查询是 IndexedDB 原生能力，毫秒级；字符串前缀方案要游标遍历过滤。
- 删除一个 club 全部数据：`store.delete(IDBKeyRange.bound([clubId], [clubId, []]))` 一次完成。
- 类型清晰：`[number, number]` vs 容易拼错的字符串。

### 2.5 新增一个缓存类型的步骤

以"缓存某 club 的成员列表"为例：

#### 1. 在 `src/utils/indexedDB.ts` 注册 store

```ts
export const USER_STORE_CLUB_LIST = 'club_list'
export const USER_STORE_CLUB_MEMBERS = 'club_members'   // ← 新增

export type UserCacheStoreName =
  | typeof USER_STORE_CLUB_LIST
  | typeof USER_STORE_CLUB_MEMBERS                       // ← 加入 union

const USER_CACHE_STORES: UserCacheStoreName[] = [
  USER_STORE_CLUB_LIST,
  USER_STORE_CLUB_MEMBERS,                               // ← 加入数组
]
```

#### 2. bump db 版本

```ts
const USER_CACHE_DB_VERSION = 2   // 1 → 2
```

老用户下次 `open` 时会触发 `onupgradeneeded`，自动补建新 store；老 store 数据保留。

#### 3. 写薄壳模块

```ts
// src/utils/clubMembersCache.ts
import type { ClubMember } from '@/types/club'
import { USER_STORE_CLUB_MEMBERS } from '@/utils/indexedDB'
import { userCache } from '@/utils/userCache'

export async function readClubMembers(
  userId: string | number,
  clubId: string | number,
): Promise<ClubMember[]> {
  const id = String(clubId)
  return userCache(userId).getAll<ClubMember>(
    USER_STORE_CLUB_MEMBERS,
    IDBKeyRange.bound([id], [id, []]),
  )
}

export async function writeClubMembers(
  userId: string | number,
  clubId: string | number,
  members: ClubMember[],
): Promise<void> {
  const id = String(clubId)
  const entries = members
    .filter((m) => m?.user_id != null)
    .map((m) => [[id, String(m.user_id)] as [string, string], m] as [
      [string, string],
      ClubMember,
    ])
  await userCache(userId).bulkReplace(
    USER_STORE_CLUB_MEMBERS,
    entries,
    IDBKeyRange.bound([id], [id, []]),   // 只替换这个 club 的分片
  )
}
```

#### 4. 在调用点使用

```ts
// 拉成员列表前先 hydrate
const cached = await readClubMembers(uid, clubId)
if (cached.length) store.setMembers(cached)

// 拉回后落地 + 更新 store
const list = await fetchClubMembersApi(clubId)
store.setMembers(list)
void writeClubMembers(uid, clubId, list)
```

### 2.6 调用约定（强烈建议遵循）

#### 写缓存

> **不要 await。** 缓存只是加速，不应阻塞主流程。

```ts
// ✅
userInfoStore.setClubList(list)
void writeClubListCache(userId, list)

// ❌
await writeClubListCache(userId, list)
userInfoStore.setClubList(list)
```

#### 读缓存

> **UI 初始化时 hydrate → 不阻塞 fetch → fetch 回来覆盖。** 有缓存时不显示 loading；fetch 失败时若已有缓存内容就不弹错。

```ts
// 1. 缓存填充（无网即可显示）
if (!store.list.length) {
  const cached = await readClubListCache(userId)
  if (cached.length) store.setList(cached)
}

const hasInitial = store.list.length > 0
if (!hasInitial) loading.value = true

// 2. 静默 fetch + 落地
try {
  const list = await fetchApi()
  store.setList(list)
  void writeClubListCache(userId, list)
} catch (error) {
  if (!hasInitial) showFailToast('加载失败')
  else console.warn('[xxx] 静默刷新失败', error)
} finally {
  loading.value = false
}
```

### 2.7 与 `public_cache` 的关系

| 维度              | `public_cache`                | `user_cache_${uid}`                     |
| ----------------- | ----------------------------- | --------------------------------------- |
| 作用域            | 全用户共享                    | 单用户私有（H5 + Cocos 共用）           |
| 典型数据          | 多语言模板、全局配置、钻石档位 | 俱乐部列表、牌桌玩家信息、牌谱…         |
| 隔离              | 否                            | 切换用户天然隔离                        |
| 清理              | 升级版本时由 `onupgradeneeded` 处理 | 退出账号无需清理，下次同账号秒开 |
| API               | `readPublicCache` / `writePublicCache` | `userCache(uid).get/put/...`（H5）/ `cocosCache().get/put/...`（CC，bridge 转发） |

### 2.8 与 cocos 端的对应

H5 与 Cocos 共用同一个 `user_cache_${uid}`，cocos 通过 bridge 把读写委托给 H5（协议见 [Bridge 持久化代理](../../src/bridge/README.md#10-持久化代理storage-bridge)）：

| 维度       | h5                                       | cocos                                                |
| ---------- | ---------------------------------------- | ---------------------------------------------------- |
| db 命名    | `user_cache_${uid}`                      | `user_cache_${uid}`（与 H5 同一份，bridge 转发）      |
| 用户切换   | Map 缓存多个 db 连接                     | 由 H5 端按当前登录态决定 uid                          |
| API 形态   | `userCache(uid).get/put/...`             | `cocosCache().get/put/...`（uid 隐式，内部走 bridge） |
| 已有 store | `club_list`                              | `table_user_base_info` / `table_user_data_info` / `game_replays` |
| TTL        | 不内置；wrapper 自行决定                 | wrapper 用 `CacheRecord<T> = {data, updatedAt}` 包一层 |

两端共用 db 但 store 名严格区分：H5 自有 store（如 `club_list`）只在 H5 进程内访问；cocos 写入的 store 必须在 `CC_CACHE_STORES` 白名单中，否则 `ccStorageProxy` 会拒绝。

### 2.9 已落地的缓存清单

| Store                     | 写入方  | Key                | 数据                  | 调用方                                                       |
| ------------------------- | ------- | ------------------ | --------------------- | ------------------------------------------------------------ |
| `club_list`               | H5      | `clubId`           | `ClubInfo`            | `src/utils/userClubListCache.ts`                             |
| `official_news`           | H5      | 服务端语言码       | 资讯推送组、offset、finished | `src/composables/useOfficialNews.ts`                     |
| `table_user_base_info`    | Cocos   | `userRandomId`     | `CacheRecord<info>`   | `pokerqueen/assets/script/tools/PlayerInfoCacheDB.ts`        |
| `table_user_data_info`    | Cocos   | 复合（含 game/poker/origin/gold type） | `CacheRecord<stats>` | 同上                                                         |
| `game_replays`            | Cocos   | `userId_roomId_handNum` 或 `userId_m{matchId}_handNum` | 牌谱 | `pokerqueen/assets/script/tools/ReplayCacheDB.ts`            |

更新此表请同步本节。新增 cocos 写入的 store 时同时更新 `src/utils/indexedDB.ts` 的 `CC_CACHE_STORES`（白名单）与 `USER_CACHE_DB_VERSION`。

### 2.10 FAQ

**Q：为什么不放一个 db、用 key 前缀区分用户？**

A：清理某个用户的数据要游标遍历前缀匹配，没有 `deleteDatabase` 干净；schema 升级要全员一起。per-user db 是最低心智负担的选择。

**Q：为什么不在每个用户 db 内部再按 club 拆 store（`user_xx_club_yy_data`）？**

A：IndexedDB 创建 object store 必须在 `onupgradeneeded` 里、要 bump version。每加入一个新 club 就升级 schema 不现实。复合键 `[clubId, subId]` 才是 IndexedDB 的官方姿势。

**Q：为什么 H5 与 Cocos 共用一个 db？**

A：早期 H5 / Cocos 各自开 `h5_cache_user_*` 和 `cc_cache_user_*`，配额、清理、调试都要看两份。改成共用 `user_cache_${uid}` 后：清账号一次 `deleteDatabase` 就干净；DevTools 看一张表；Cocos 不再有本地落盘，所有数据出口都汇聚到 H5（详见 [Bridge 持久化代理](../../src/bridge/README.md#10-持久化代理storage-bridge)）。

**Q：缓存陈旧怎么办？**

A：当前不做 TTL — fetch 回来直接覆盖即可。如果未来需要"超过 N 分钟才强刷"之类策略，把 value 包成 `{ data, updatedAt }`、把 `USER_CACHE_DB_VERSION` 加一、迁移老数据即可，外层 API 不变。（cocos 那边已经是这种用法，见 `PlayerInfoCacheDB.ts`。）

**Q：多 tab 怎么办？**

A：当前 H5 在 Cocos WebView 里基本单 tab。如果以后出现并发场景，可在 `userCache.ts` 给 db 连接加 `onversionchange` 监听，触发时关闭并从 `_dbCache` 剔除。

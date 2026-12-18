# LiuLianWEB API 參考

本文件記錄 `website-part` 目前由程式碼實作的對外 API。HTTP 路由的註冊入口是
`website-part/src/app.js`；如未特別註明，所有 JSON API 都使用同源的 session cookie
作身份驗證，請求 body 使用 `Content-Type: application/json`。

文件範圍是網站的 HTTP、WebSocket 及 Socket.IO API。Discord prefix/slash commands
是使用者介面，不是 HTTP API；其清單請參考 LiuLianBot 文件的 Discord 指令章節。

## 通用規則

- API 根路徑是 `/api`。
- 成功回應通常是 JSON；無內容成功回應使用 `204 No Content`。
- 錯誤通常是 `{ "error": "訊息" }`。前端 `requestJSON` 亦會讀取可選的
  `{ "code": "代碼" }`。
- 未登入一般回應 `401`；沒有管理員或遠端權限回應 `403`；找不到資源回應 `404`；
  輸入驗證通常回應 `400`；重複或狀態衝突通常回應 `409`。
- `POST /api/auth/login` 和 `POST /api/auth/register` 有專用 rate limit；`login`
  另外按資料庫查到的帳號 ID 累計失敗次數；大小寫及重音等同拼法共用限額，
  同一帳號連續失敗會回傳 `429` 及 `Retry-After`。
- 所有 `/api` 的非安全方法（`POST`／`PUT`／`PATCH`／`DELETE`）會檢查 `Origin`
  與 `Sec-Fetch-Site`；跨站請求回應 `403 { error: "Cross-site request blocked" }`，
  但公開分享的唯讀 `POST /api/files/shared/{list,download,archive,archive-all}`
  以分享碼授權，允許經反向代理提交的原生下載表單。
  不帶瀏覽器來源標頭的原生／伺服器請求則不受影響。
- 第一方回應都會帶上 `Content-Security-Policy`、`X-Content-Type-Options`、
  `X-Frame-Options`、`Referrer-Policy`、`Permissions-Policy` 等安全標頭；
  `/connect/` 保留受信任上游的 CSP，但移除網站層級的政策、CORS 及 service worker 授權標頭，並禁止快取。
- Discord ID（guild、channel、user）必須是 15 至 20 位數字字串。

### 健康檢查

| 方法 | 路徑 | 權限 | 成功回應 |
| --- | --- | --- | --- |
| `GET` | `/healthz` | 公開 | 可連線資料庫時 `200 { status: "ok" }`；否則 `503 { status: "unavailable" }` |

健康檢查不需要 session，也不回傳任何設定細節。

## 認證及帳戶

### 公開／session API

| 方法 | 路徑 | 權限 | 請求 | 成功回應 |
| --- | --- | --- | --- | --- |
| `POST` | `/api/auth/register` | 公開 | `{ username, password, termsAccepted }` | `200 { success: true, user: { id, username }, termsRequired: false }` |
| `POST` | `/api/auth/login` | 公開 | `{ username, password, remember? }`；`remember` 必須是 boolean | `200 { success: true, user: { id, username }, termsRequired }` |
| `POST` | `/api/auth/logout` | 公開 | 無 | `200 { success: true }` |
| `GET` | `/api/auth/terms-status` | 公開 | 無 | `{ required, version }` |
| `POST` | `/api/auth/terms` | 已登入 | `{ termsAccepted: true }` | `200 { success: true }` |
| `GET` | `/api/auth/me` | 公開 | 無 | 未登入 `{ loggedIn: false }`；已登入回傳 `{ loggedIn: true, user: { id, username, role, termsAccepted, remoteAvailable } }` |

username 長度是 3 至 20 個字元。註冊及改密碼要求密碼至少 8 個字元、最多
72 UTF-8 bytes，避免 bcrypt 靜默截斷；中文等字元可能佔多個 bytes，常見密碼也會被拒絕。
Terms required 時，註冊必須傳入 `termsAccepted: true`。登入的
`remember: true` 會將 session 最長保存 30 日；登入端點沿用既有帳號，因此仍接受
較短或較長的舊 bcrypt 密碼。

修改密碼會增加帳戶 Session 版本並保留目前登入，其他版本的 Session 在讀取、
延長或儲存時均失效，較早發出的並行請求無法重新建立已撤銷的 Session。

### 帳戶管理（需登入）

| 方法 | 路徑 | 請求 | 成功回應 |
| --- | --- | --- | --- |
| `GET` | `/api/auth/devices` | 無 | `{ devices: [{ id, current, device, last_active_at }] }`。`device` 係瀏覽器／作業系統，舊登入未有資料時可為 `null`。時間為 UTC，`id` 為 64 位十六進制公開識別碼。 |
| `DELETE` | `/api/auth/devices/:id` | 無 | `204`。只限本人其他有效登入。目前裝置回應 `409`，未知識別碼回應 `404`。 |
| `GET` | `/api/auth/discord-link` | 無 | `{ linked, discordUserId }` |
| `POST` | `/api/auth/discord-link` | 無 | `201 { code, expiresAt }`；代碼為一次性、10 分鐘有效 |
| `DELETE` | `/api/auth/discord-link` | 無 | `{ success: true }` |
| `PUT` | `/api/auth/username` | `{ username, currentPassword }` | `{ success: true, user: { id, username } }` |
| `PUT` | `/api/auth/password` | `{ currentPassword, newPassword, confirmPassword }` | `{ success: true }` |

Discord link code 會由 Bot 消費；網站本身不提供以 code 直接完成連結的 HTTP
端點。

## R6 Roller

以下端點不要求登入，資料來源是 `shared/r6/operatorlist.json` 及
`shared/r6/maplist.json`。

| 方法 | 路徑 | 查詢參數 | 成功回應 |
| --- | --- | --- | --- |
| `GET` | `/api/roller/operator` | `side=att` 或 `side=def`；省略代表兩方 | `{ name, icon, side, primary, secondary, gadget }` |
| `GET` | `/api/roller/map` | 無 | `{ name, location, playlist, gameMode }` |
| `GET` | `/api/roller/operators` | 無 | 原始 Attacker/Defender operator 資料物件 |

資料為隨機選取；沒有可用資料時回應 `404`。

## 活動

`/api/events` 下所有端點都需要登入；建立活動另外需要管理員身份及已連結
Discord 帳戶。

| 方法 | 路徑 | 請求／查詢 | 成功回應 |
| --- | --- | --- | --- |
| `GET` | `/api/events` | 可選 `guildId` | `{ events: [...] }`；事件包含資料庫欄位及 `guild_name`, `creator_username`, `participant_count`, `joined`, `waitlist_count`, `waitlist_position`, `promoted` |
| `POST` | `/api/events` | `{ guildId, channelId?, title, description?, mode?, startAt, maxPlayers? }` | `201 { event }` |
| `GET` | `/api/events/:id/participants` | 無 | `{ participants: [{ id, username, discord_user_id }] }` |
| `POST` | `/api/events/:id/join` | 無 | 正選 `{ joined: true, alreadyJoined }` 或候補 `{ joined: false, waitlist_position }` |
| `POST` | `/api/events/:id/leave` | 無 | `{ left }` |

輸入限制：`title` 最長 100、`description` 最長 500、`maxPlayers` 預設 10 且必須
介乎 2 至 99；`startAt` 必須是未來時間；`channelId` 可省略或傳 `null`。只有
可見、狀態為 `open` 且尚未開始的事件會被一般使用者讀取及操作。額滿時會回傳候補名次，首位是 1。重複報名會保留原有位置。正選退出時按候補先後補位，已連結 Discord 的會員會收到私人通知。補位後活動列表的 `promoted` 表示已確認名額。

## FnOS 檔案及分享

`/api/files` 由 `website-part/src/routes/files.js` 提供。所有回應都加上
`Cache-Control: no-store` 及 `Referrer-Policy: no-referrer`，每個 IP 每分鐘最多
60 次請求。除 `GET`／`HEAD` 外，必須帶 `X-Files-Request: 1`，所以跨站表單無法
觸發任何檔案變更。

檔案存取權由 migration `018` 建立的 `website_file_permissions` 決定，
`FILES_OWNER_USER_ID` 綁定嘅擁有者擁有全部權限。`read` 可瀏覽及下載，`write`
需要 `read`，`share` 亦需要 `read`；一般管理員身份不會帶來檔案權限。路徑一律
相對 `/vol*/1000`，根目錄 `path=` 列出可用磁碟。

### 公開分享（毋須登入）

`GET /api/files/status` 公開回應 `{ status }`。值可以係 `available`、`unavailable` 或 `unknown`（未設定主機或探測名額已滿）。狀態探測只開啟已驗證主機指紋嘅 SFTP channel，結果共用三十秒。會員登入與 `/healthz` 獨立運作。FnOS 失聯時，檔案 API 提供 `FILES_UNAVAILABLE` 錯誤代碼，要求 HTML 嘅瀏覽器下載則收到附登入連結嘅 HTTP 503 維護頁。

| 方法 | 路徑 | 請求 | 成功回應 |
| --- | --- | --- | --- |
| `POST` | `/api/files/shared/list` | `{ code, path? }`；`code` 為 32 位小寫十六進位 | `{ name, directory, path, expiresAt, entries }` |
| `POST` | `/api/files/shared/download` | `{ code, path? }` | 檔案串流（`Content-Disposition: attachment`） |
| `POST` | `/api/files/shared/archive` | `{ code, paths }`；`paths` 可重複，最多 50 個 | ZIP 串流（`Content-Disposition: attachment`） |

分享碼放在 POST body，避免出現在 access log URL。碼無效、已撤銷或已過期回應
`404 { error: "分享碼無效或已過期" }`；單檔分享帶非空 `path` 回應 `403`。分享碼
只保存 SHA-256 雜湊，建立時只顯示一次。

### 需登入的檔案 API

| 方法 | 路徑 | 權限 | 請求 | 成功回應 |
| --- | --- | --- | --- | --- |
| `GET` | `/api/files/access` | 登入 | 無 | `{ owner, userId, read, write, share, requested }` |
| `POST` | `/api/files/access/request` | 登入 | 無 | `204` |
| `GET` | `/api/files/list` | `read` | `path`（query，可空） | `{ path, entries: [{ name, directory, size, modified }] }` |
| `GET` | `/api/files/download` | `read` | `path`（query） | 檔案串流 |
| `POST` | `/api/files/archive` | `read` | `{ paths: [...], name? }`；最多 50 個路徑，選填 `name` 為建議檔名 | ZIP 串流（`Content-Disposition: attachment`） |
| `GET` | `/api/files/permissions` | 擁有者 | 無 | `{ users: [{ user_id, username, can_read, can_write, can_share, requested_at }] }` |
| `PUT` | `/api/files/permissions` | 擁有者 | `{ username, read, write, share }` | `204` |
| `GET` | `/api/files/shares` | `share` | 無 | `{ shares: [{ id, name, is_directory, expires_at, created_at }] }`；擁有者看到全部 |
| `POST` | `/api/files/shares` | `share` | `{ path, hours }`；`hours` 為 1 至 168 整數 | `201 { id, code, name, expiresAt }` |
| `DELETE` | `/api/files/shares/:id` | `share` | 無 | `204`；擁有者可撤銷任何分享 |
| `POST` | `/api/files/folder` | `write` | `{ path }` | `201` |
| `POST` | `/api/files/rename` | `write` | `{ from, to }`；同一磁碟內 | `204` |
| `DELETE` | `/api/files/entry` | `write` | `{ path }` | `204`；資料夾必須為空 |
| `PUT` | `/api/files/upload` | `write` | `path`（query）＋ `Content-Type: application/octet-stream` body | `201` |

沒有登入回應 `401`，權限不足回應 `403`，找不到項目回應 `404`，名稱重複、資料夾
非空或空間不足回應 `409`，上傳超過 1 GiB 回應 `413`，SFTP 不可用回應 `502`，
`FILES_OWNER_USER_ID` 或 SFTP 設定缺漏回應 `503`。上傳採排他建立
（`flags: wx`），不會覆蓋既有檔案；路徑跳脫、符號連結及特殊裝置檔案一律拒絕。

`/api/files/archive` 把選取的路徑打包成單一 ZIP 並直接串流，Router 不暫存整份內容。
它同樣是 `POST`，所以要帶 `X-Files-Request: 1`。單次最多 50 個選取項目、2000 個
壓縮項目，未壓縮總大小上限 4 GiB；超限回應 `413`。目錄會遞迴展開（含空目錄），
已壓縮的影音與壓縮檔副檔名以原樣存放，各種符號連結在列舉時會被略過。前端若已先
開啟儲存位置，會一併帶上建議檔名（`name`）；伺服器只取檔名部分、要求 `.zip`
結尾且不接受控制字元，否則改用預設名稱。

`/api/files/shared/archive` 提供相同功能給公開分享：`paths` 是分享根目錄內的相對
路徑（表單可重複同名字段送出），伺服器會以分享的 `source_path` 為界重新解析，因此
無法存取分享以外的內容。單一檔案分享回應 `400`，空選取或超過 50 個項目亦為 `400`，
分享碼無效、已撤銷或過期回應 `404`。

## 網站連線及代理

### 使用者連線清單

| 方法 | 路徑 | 權限 | 成功回應 |
| --- | --- | --- | --- |
| `GET` | `/api/connections` | 已登入 | `{ connections: [{ id, name, slug, description }] }` |
| `GET` | `/api/mobile/connect/:slug` | 已登入 | `302` 重新導向至 `/connect/:slug/` |

連線清單只包含來源列於 `PROXY_TRUSTED_ORIGINS`、已啟用、非 hidden，且使用者透過 admin、指定 group 或指定 user
取得權限的項目。不存在的項目回應 `404`，沒有存取權回應 `403`。

### 管理員連線設定

以下端點都需要管理員身份。`role_ids` 是正整數陣列，`user_ids` 是符合
`[A-Za-z0-9_-]{1,36}` 的網站使用者 ID 陣列。

| 方法 | 路徑 | 請求 | 成功回應 |
| --- | --- | --- | --- |
| `GET` | `/api/admin/connections` | 無 | `{ connections: [...] }`；每項含 `id, name, slug, target_url, description, enabled, hidden, legacy_proxy_routing, created_at, updated_at, roles, users` |
| `POST` | `/api/admin/connections` | `{ name, slug, target_url, description?, enabled?, hidden?, legacy_proxy_routing?, role_ids?, user_ids? }` | `201 { success: true, id }` |
| `PUT` | `/api/admin/connections/:id` | 同上，會完整取代存取名單 | `{ success: true }` |
| `DELETE` | `/api/admin/connections/:id` | 無 | `{ success: true }` |

`target_url` 必須是 `http://` 或 `https://` 絕對 URL，不可含帳密、query 或
fragment，並會標準化為以 `/` 結尾。`slug` 只接受小寫英數字及連字符，長度 1 至
50。啟用連線時，來源未列於 `PROXY_TRUSTED_ORIGINS` 會回應 `400`。

### 代理路徑

`/connect/:slug/` 只代理 `PROXY_TRUSTED_ORIGINS` 列出的來源，未列出時回應 `404`。
瀏覽器的 HTTP 請求及 WebSocket upgrade 必須同源，否則回應 `403`。必須
使用有效登入 session，並通過該連線的 user/group/admin 存取檢查。未登入為 `401`、
找不到 slug 為 `404`、沒有權限為 `403`。target 的 HTML、Location、cookie 會由
代理改寫以配合 `/connect/:slug/` 路徑。事件串流、下載及分段回應隨上游傳送，完整 HTML 頁面才會緩衝並改寫連結。撤銷登入會關閉該登入開啟嘅代理、SSH、WebRDP 及 Chromium 連線。

## 管理員 API

`/api/admin/*` 下列端點全部需要管理員身份。

### 管理操作紀錄

`GET /api/admin/audit` 按新至舊回傳 `{ entries, next }`，每頁最多 50 筆。`search` 可傳入完整用戶名稱、操作者或對象 ID、頁面識別碼。`before` 接受上頁 `next` 的十進制字串，`next: null` 代表已到最後一頁。

每筆包含 `id`、`actor_id`、`actor_name`、`action`、`target`、`member_name`、UTC `created_at` 同 `outcome`。操作包括 `password_reset`、`user_groups`、`group_create`、`group_update`、`group_delete` 同 `page_visibility`。結果為 `success`、`rejected` 或 `failed`。成功紀錄與設定變更在同一筆交易寫入。

### 使用者及群組

| 方法 | 路徑 | 請求 | 成功回應 |
| --- | --- | --- | --- |
| `GET` | `/api/admin/users` | 無 | `{ users: [{ id, username, created_at, role_id, role_name, role_ids, roles }] }` |
| `PUT` | `/api/admin/users/:id` | `{ role_ids: [number, ...] }` | `{ success: true, user }` |
| `PUT` | `/api/admin/users/:id/password` | `{ newPassword, confirmPassword }` | `{ success: true }` |
| `DELETE` | `/api/admin/users/:id` | 無 | `{ success: true }` |
| `GET` | `/api/admin/groups` | 無 | `{ groups: [...] }`；群組包含 `id, name, description, user_count` |
| `POST` | `/api/admin/groups` | `{ name, description? }` | `{ success: true, group: { id, name, description } }` |
| `PUT` | `/api/admin/groups/:id` | `{ name, description? }` | `{ success: true, group: { id, name, description } }` |
| `DELETE` | `/api/admin/groups/:id` | 無 | `{ success: true }` |

管理員不能移除自己的 admin 群組或刪除自己的帳戶；內建 `admin` 群組不能改名或
刪除；仍有使用者被指派的群組不能刪除。

管理員可重設其他會員的網站密碼。新密碼須符合現有密碼規則，兩次輸入一致，並與舊密碼不同。成功後該會員的所有網站登入均失效。若密碼在處理期間已被更改，端點回傳 `409`。管理員更改自己的密碼時，使用帳戶設定中的 `PUT /api/auth/password`。

### Discord 伺服器、統計及活動管理

| 方法 | 路徑 | 成功回應 |
| --- | --- | --- |
| `GET` | `/api/admin/guilds` | `{ guilds: [...] }`；包含 guild 名稱、語言、管理員數、log/roller channel 及 private voice 數量 |
| `GET` | `/api/admin/guilds/:id` | `{ guild }`；包含 channel、admin IDs 及 `voice_channels` 詳情 |
| `GET` | `/api/admin/stats` | `{ stats: [{ guild_id, command_count, voice_joins, last_day }] }`；統計最近 30 日 |
| `GET` | `/api/admin/events` | `{ events: [...] }`；包含隱藏及非 open 活動 |
| `PUT` | `/api/admin/events/:id/visibility` | body `{ visible: boolean }`；回應 `{ success: true, visible }` |

### 公告

| 方法 | 路徑 | 請求／成功回應 |
| --- | --- | --- |
| `GET` | `/api/admin/announcement-targets` | `{ guilds: [{ guild_id, guild_name, channels: [{ channel_id, channel_name }] }] }` |
| `GET` | `/api/admin/announcements` | `{ announcements: [...] }`；最多 100 筆，優先列出待核對公告 |
| `POST` | `/api/admin/announcements` | `{ guildId, channelId, content, scheduledAt }`；`201 { announcement: { id } }` |
| `PUT` | `/api/admin/announcements/:id/review` | 先核對 Discord，再提交 `{ decision: "delivered" }` 確認送達或 `{ decision: "not_delivered" }` 重新排程。只接受 `review` 狀態，成功回傳 `{ success: true }`。 |
| `DELETE` | `/api/admin/announcements/:id` | `{ success: true }` |

公告內容長度是 1 至 2000；`scheduledAt` 必須是未來時間，且 `channelId` 必須屬於
指定 Discord server。刪除操作實際上會將尚未發送的公告標記為 `cancelled`。

### 頁面可見度

| 方法 | 路徑 | 權限 | 請求／成功回應 |
| --- | --- | --- | --- |
| `GET` | `/api/page-visibility` | 公開 | `{ pages: { roller, events, account, remote, chromium, vless-tunnel } }`；值會按訪客或 session 計算 |
| `GET` | `/api/admin/page-visibility` | 管理員 | `{ pages, groups, users }`；`pages` 包含設定及指定 roles/users |
| `PUT` | `/api/admin/page-visibility/:pageKey` | 管理員 | `{ public_access, authenticated_access, role_ids?, user_ids? }`；回應 `{ success: true, page_key }` |

可用 `pageKey` 是 `roller`、`events`、`account`、`remote`、`chromium`、`vless-tunnel`。admin 使用者
會看到所有頁面；`remote` 頁面即使可見，仍須通過遠端群組及條款檢查。

### Interim VLESS Tunnel

| 方法 | 路徑 | 權限 | 請求／成功回應 |
| --- | --- | --- | --- |
| `POST` | `/api/vless-tunnel/generate` | 登入及頁面可見度 | body `{ format: "vless" 或 "clash", source: string }`；回應 `{ id, format, config, interim: { name, url, internalTarget, generatedAt, expiresAt, expiresInSeconds } }` |

`vless` format 的 `source` 是每行一個 `vless://` 位址；回應 `config` 會以換行
保留原有位址並加入 interim 位址。`clash` format 的 `source` 是 Clash /
Mihomo YAML；回應會保留原有 YAML、加入 `proxies` 節點，並把 interim 節點加入
所有現有 proxy groups。產生功能需要設定 `VLESS_TUNNEL_ADDRESS` 及有效的
`VLESS_TUNNEL_UUID`；網站只產生設定，實際內部網絡路由由外部 VLESS listener
負責。原有設定不會由網站 API 保存。

Clash YAML 不接受 anchors 或 aliases，最多 5000 個解析節點；合併後 UTF-8
輸出上限為 256 KiB，超限回應 `400`。

`VLESS_TUNNEL_SECURITY=reality` 時，還需要設定
`VLESS_TUNNEL_REALITY_PUBLIC_KEY` 及 `VLESS_TUNNEL_REALITY_SHORT_ID`。
VLESS URI 使用 `pbk`、`sid`、`fp`；Clash/Mihomo 使用 `reality-opts`、
`client-fingerprint`，並保留 `flow`（例如 `xtls-rprx-vision`）。

## 遠端功能

遠端 HTTP API 需要登入、接受目前條款，並屬於 `REMOTE_ALLOWED_GROUPS` 指定的網站
群組（預設 `admin`）。功能亦受 `REMOTE_SSH_ENABLED` 及 `REMOTE_RDP_ENABLED` 控制。

### 遠端 profile

| 方法 | 路徑 | 成功回應／請求 |
| --- | --- | --- |
| `GET` | `/api/remote-profile` | `{ serverStorageAvailable, features: { ssh, rdp }, profile: object 或 null }` |
| `PUT` | `/api/remote-profile` | body `{ ssh: object 或 null, rdp: object 或 null }`；SSH object 欄位為 `host, port?, username, privateKey?`，RDP object 欄位為 `host, port?, username, domain?`；成功 `204` |
| `DELETE` | `/api/remote-profile` | 成功 `204` |

SSH profile 預設 port 是 22，RDP 是 3389；host、username 及其他欄位會作字元和
長度驗證。沒有設定 `REMOTE_CREDENTIAL_ENCRYPTION_KEY` 時，GET 仍會回報功能狀態，
但不能儲存 server profile，PUT 回應 `503`。server profile 會以 AES-256-GCM
加密儲存；通過權限檢查的 GET 會回傳已儲存的 SSH private key，方便前端重新載入
設定。WebRDP password 不屬於 profile，不會被儲存。

### RDP 檔案

`POST /api/rdp/download` 需要遠端權限，body 為
`{ host, port?, username, domain? }`。成功回應 `200`，Content-Type 是
`application/x-rdp`，並以 `liulianbot-remote.rdp` 作附件下載；RDP 關閉時回應
`404`。

## WebSocket 及 Socket.IO

這些通道都使用同一個 session cookie；除 Chromium 外亦需要遠端權限及對應功能開關。

### SSH：`/api/ssh`

使用標準 WebSocket。連線後傳入 JSON：

- 開始連線：`{ type: "connect", host, port?, username, password? | privateKey? }`
- 寫入 terminal：`{ type: "input", data }`
- 調整 terminal：`{ type: "resize", rows, cols }`
- 關閉 SSH：`{ type: "disconnect" }`

伺服器訊息包括 `{ type: "connected" }`、`{ type: "data", data }`、
`{ type: "error", message }` 及 `{ type: "closed" }`。`SSH_ALLOWED_HOSTS` 若有
設定，host 必須符合清單或 IPv4 CIDR。

私人 SSH 目的地需要明確命中清單；SSH/RDP 會先正規化 IPv4-mapped IPv6，
並使用已檢查的解析 IP 連線，避免連線階段再次解析 hostname。數字 IPv4
必須是標準點分十進位；前導零、八／十六進位及縮寫均拒絕，IP/CIDR 授權亦
會核對實際連線 IP。

### Chromium 桌面／CDP：`/api/chromium/ws`

此通道檢查來源、登入及 Chromium 頁面可見度，不要求遠端群組。
兩種模式皆以 JSON `{ type: "open", url, size?: { width, height } }` 開始。

**noVNC**：伺服器回覆 `{ type: "vnc" }` 後，客戶端將同一個 WebSocket
交給 RFB 客戶端，送出最後一個文字訊息 `{ type: "vnc-ready" }`。
之後雙向只傳二進位 RFB 資料，導覽及輸入由桌面處理，關閉 WebSocket 即結束。
每次連線使用獨立的臨時桌面和設定檔。啟動網址不能含帳密，最多 4096 bytes。

**CDP**：如未啟用 noVNC，繼續使用以下 JSON 訊息：

- 導航：`{ type: "navigate", url }`
- 輸入：`{ type: "input", input }`，`input.type` 為 `mouse`、`wheel` 或 `key`
- 關閉：`{ type: "close" }`
- 伺服器回應：`status(opening)`、`ready { url, size }`、`frame { data, metadata }`、
  `navigated { url }`、`closed` 或 `error { message }`

URL 只接受 `http://` 或 `https://`。screen size 預設為 `1280x720`，限制為寬
640 至 1920、高 480 至 1080；每個 session 在 WebSocket 關閉或 timeout 後清理。

每個工作階段有獨立 BrowserContext，即使共用 remote CDP 也不共享 Cookie／
localStorage。專屬 HTTP/CONNECT 代理會檢查並固定 HTTP(S)／WebSocket 的
連線 IP，包含導向、frame、各類 worker 與新視窗；私人地址須明確列於
`CHROMIUM_ALLOWED_HOSTS`。代理隨工作階段關閉。非 loopback remote CDP 必須
設定三項 `CHROMIUM_PROXY_*` 並讓 Chrome 可連到代理；Chrome 亦須啟用可驗證的
`disable_non_proxied_udp` WebRTC policy。缺少設定或政策會拒絕啟動；詳見
README 的 Chromium 部署設定。

### WebRDP Socket.IO：`/socket.io/`

Socket.IO 使用預設 namespace。client 事件：

- `infos`: `{ host, port?, username, password, domain?, screen: { width, height }, locale? }`
- `mouse(x, y, button, isPressed)`
- `wheel(x, y, step, isNegative, isHorizontal)`
- `scancode(code, isPressed)`
- `unicode(code, isPressed)`

server 事件：`rdp-connect`、`rdp-bitmap(bitmap)`、`rdp-close` 及
`rdp-error({ code, message })`。screen size 限制為寬 640 至 4096、高 480 至 2160；
RDP 關閉或未啟用時，Socket.IO handshake 會失敗。

## 來源及維護

若新增或修改 `website-part/src/routes`、`website-part/src/app.js`、
`website-part/src/realtime/` 或 `website-part/src/proxy/` 的對外路由／訊息，
請同步更新本文件，並執行：

```bash
cd website-part
npm run check
```

### RDP 連線生命週期補充

每個 Socket.IO 連線只接受一次 `infos`，後續重複請求會忽略。重新連線
需建立新的 Socket.IO transport；客戶端停用自動重連，避免重送憑證。
`infos` 處理前會重新載入登入 session 並檢查遠端權限。
伺服器連線逾時為 30 秒，失敗會送出 `rdp-error` 並關閉 transport；
正常 RDP 結束送出 `rdp-close`。取消與逾時會清理尚在協商中的 TCP socket。

輸入僅於 RDP 已連線時接受：滑鼠座標須在協商畫面內，按鈕值為
0（移動）、1（左）、2（右）、3（中），滾輪步幅為整數 1–255。
`scancode(code, isPressed)` 接受一般掃描碼 1–127 或 E0 擴充掃描碼
`0xE001–0xE07F`；bridge 會拆成低位掃描碼與 extended 旗標。

### 每使用者命名 RDP 設定

以下 API 需要現有遠端存取權限及啟用 RDP，並回傳 `Cache-Control: no-store`：

| Method | Path | 用途 |
|---|---|---|
| GET | /api/rdp/profiles | 回傳 `{ available, profiles: [{ id, name }] }`，不含密碼 |
| POST | /api/rdp/profiles | 新增，回傳 201 `{ id, name }` |
| GET | /api/rdp/profiles/:id | 回傳 `{ profile }`，包含解密後的連線資料與已儲存密碼 |
| PUT | /api/rdp/profiles/:id | 更新，成功 204；密碼留空／省略會保留舊密碼 |
| DELETE | /api/rdp/profiles/:id | 刪除所選設定，成功 204 |

新增／更新 body：`{ name, host, port?, username, domain?, password? }`。
名稱 1–100 字元；連線欄位沿用 RDP 驗證。帳號 ID 只從 session 取得，
不接受 body 指定擁有者；不存在或其他帳號的 ID 均回傳 404。
未設定加密金鑰時清單回傳 `available: false`，其他操作回傳 503。
資料庫 migration 016 新增獨立資料表，不變更舊版 remote-profile API。

## Android 原生 API 契約補充（0.2.0）

請將客戶端的站點設為所部署網站的 HTTPS 網址。原生客戶端沿用上述業務 API 與 cookie 認證；功能目錄不代表使用者已獲授權或服務已啟用。

| 方法 | 路徑 | 權限／回應 |
| --- | --- | --- |
| GET | `/api/mobile/capabilities` | 公開；`{ apiVersion, http, realtime }`，依功能列出 HTTP 操作及 3 個即時通道 |
| GET | `/api/mobile/openapi` | 公開；OpenAPI 3.0.3，包含請求參數、必填欄位、cookie 認證及二進位傳輸 |
| GET | `/api/auth/terms-document` | 公開；`{ version, title, sections: [{ title, paragraphs }] }`，與網頁使用同一份條款 |
| GET | `/api/mobile/connections/:slug` | 已登入及通過連線 ACL；`{ connection: { id, name, slug, description, path, nativeIntegration: null } }`，不透露上游網址 |
| POST | `/api/files/shared/archive-all` | 公開分享；body `{ code, name? }`，需 `X-Files-Request: 1`；串流整個分享目錄 ZIP |
| GET | `/api/guild-manager/guilds` | 已登入及綁定 Discord；`{ guilds }` |
| GET | `/api/guild-manager/guilds/:guildId` | 該 Discord 使用者可管理的伺服器；`{ guild, logTypes, languages }` |
| PUT | `/api/guild-manager/guilds/:guildId` | body `{ language, log_channels, private_voice_trigger_channel_id }`；回應 `{ success: true, guild }` |

設定已完整同步時 PUT 回傳 `200`。頻道同預定語言已提交但等候寫入 Bot 設定檔時，回傳 `202` 同 `guild.language_sync_pending: true`。GET 亦會顯示待同步狀態及預定語言。原設定檔無法讀取或解析時，寫入請求回傳 `503`。

`log_channels` 按日誌類型指定文字頻道 ID；私人語音觸發頻道使用語音頻道 ID 或 null，頻道必須屬於該伺服器。未綁定帳號回應 403；查不到可管理的指定伺服器回應 404。

完整分享 ZIP 沿用分享有效性、2000 項及 4 GiB 限制；單檔分享不支援此操作。原生 App 不呼叫舊版重新導向端點；`nativeIntegration: null` 表示尚無該第三方服務的原生適配器，不能將代理頁面視為已完成原生整合。

### 原生遠端協定

- RDP：`infos` 可加上 `bitmapFormat: "rgba"`。伺服器將影像解碼成由上而下的 RGBA 位元組，以 Socket.IO 二進位附件傳送；bitmap 含 `x, y, width, height, clipWidth, clipHeight, format: "rgba", data`。客戶端依裁切尺寸繪製矩形。省略選項仍使用原 RDP 協定；未知格式或解碼失敗會關閉該連線。
- Chromium：鍵盤 input 可帶 `modifiers`（整數 0–15），Alt=1、Ctrl=2、Meta=4、Shift=8，可組合；省略時沿用原協定。WebSocket upgrade 檢查登入及 Chromium 頁面可見度。

離線規格見 [openapi.json](openapi.json)。修改契約後執行 `cd website-part && npm run docs:api`，再執行 `npm run check`；測試會確認規格快照與產生器一致。

## Clash VPN subscriptions

All `/api/admin/clash/*` endpoints require a signed-in user whose current database role includes `admin`. Management responses use `Cache-Control: no-store`.

| Method | Path | Body / response |
| --- | --- | --- |
| GET | `/api/admin/clash/servers` | `{ servers: [{ id, name, enabled, proxy_yaml }] }`; includes node credentials for administrators only |
| POST | `/api/admin/clash/servers` | `{ name, enabled, proxy_yaml, management_profile? }` → `201 { id }` |
| PUT | `/api/admin/clash/servers/:id` | Same body → `{ id }` |
| DELETE | `/api/admin/clash/servers/:id` | Retains a disabled tombstone until managed remote accounts are revoked → `{ success: true }` |
| GET | `/api/admin/clash/rulesets` | `{ rulesets: [{ id, name, description }] }`; administrator-only supported routing presets |
| GET | `/api/admin/clash/subscriptions` | `{ subscriptions: [{ user_id, username, enabled, expires_at, server_ids, ruleset_id, custom_rules_yaml, path }] }` |
| POST | `/api/admin/clash/subscriptions` | `{ username, enabled, expires_at, server_ids, ruleset_id?, custom_rules_yaml? }` → `201 { user_id }`; creates an independent VPN identity, subscription and grants atomically |
| PUT | `/api/admin/clash/subscriptions/:userId` | `{ username?, enabled, expires_at, server_ids, ruleset_id?, custom_rules_yaml? }` → `{ success: true }`; renames an existing VPN user and replaces all grants atomically; preserves the subscription URL; unknown VPN IDs return 404 |
| DELETE | `/api/admin/clash/subscriptions/:userId` | Removes the independent VPN identity, subscription and cascading grants; immediately invalidates URL; retains website user and account records for background SSH revocation → `{ success: true }` |
| POST | `/api/admin/clash/subscriptions/:userId/rotate` | Replaces URL token; old URL immediately stops working → `{ success: true }` |
| GET | `/clash-sub-public/:token.yaml` | Bearer URL, no session required → current `application/yaml` for granted enabled nodes only |

`expires_at` is an ISO timestamp with timezone. The UI uses UTC+8; the database stores UTC. `server_ids` contains numeric positive IDs (up to 200). Empty grants are permitted, but cannot download a configuration. New subscription tokens contain 256 bits of cryptographic randomness. Fetch the subscriptions list after saving or rotating to obtain the current path.

`proxy_yaml` contains one Clash/Mihomo proxy object, without `name` or cross-node references, up to 16 KB; supported types are `ss`, `vmess`, `vless`, `trojan`, `hysteria2`, `tuic`, `socks5`, and `http`. Specify the protocol's cipher, password, UUID, transport and TLS options as required by your VPN server. YAML anchors/aliases are rejected. The generated profile has a `VPN` select group and `MATCH,VPN` routing, following the [Mihomo select group format](https://wiki.metacubex.one/en/config/proxy-groups/select/).

`user_id` identifies an independent VPN identity in `website_clash_users`, not a website login. VPN users can be created by name; names are labels and authentication uses the subscription token/per-node credentials. Migration `022` copies existing VPN identities with unchanged IDs/URLs/grants/credentials and moves the subscription foreign key to the VPN user table. Website-account deletion no longer removes VPN users.

Rule set IDs: `all-vpn` (default), `lan-direct`, `cn-direct`, `cn-direct-adblock`, `custom`. Unknown IDs return 400. Create without a selection defaults to `all-vpn`; edits without `ruleset_id` preserve the current selection. Migration `023` adds the stored selection with the original all-VPN default. Subscription downloads include the chosen ordered `rules` and only the required `rule-providers`; built-in presets end with `MATCH,VPN`, and the VPN group still contains only granted nodes. China/advertising rule sets use fixed [Loyalsoldier providers](https://github.com/Loyalsoldier/clash-rules), fetched by compatible clients every 86400 seconds. The website does not fetch rule providers. LAN routing works without external rule providers.

Custom selection requires `custom_rules_yaml` when explicitly choosing `custom`. Allowed root keys are `rules` and `rule-providers`, up to 32 KB UTF-8, 200 rules (including fallback) and 32 providers; anchors/aliases and full-config overrides are rejected. Omitted fields on updates retain the saved draft. Migration `024` adds nullable custom YAML without changing existing rules.

Supported rule types: DOMAIN, DOMAIN-SUFFIX, DOMAIN-KEYWORD, IP-CIDR, IP-CIDR6, SRC-IP-CIDR, GEOIP, GEOSITE, RULE-SET, DST-PORT, SRC-PORT, NETWORK, PROCESS-NAME, PROCESS-PATH and MATCH. Policies may reference only VPN, DIRECT or REJECT. RULE-SET references must exist in the custom provider map. MATCH must be last; an omitted MATCH becomes MATCH,VPN. Complex logical/sub-rules are not supported. See [Mihomo rule syntax](https://wiki.metacubex.one/config/rules/).

Providers use `type: http`, `behavior: domain|ipcidr|classical`, credential-free HTTPS URLs and `format: yaml|text|mrs` (default yaml; mrs requires domain/ipcidr). Interval defaults to 86400, range 60–604800 seconds. Cache paths are generated from provider name and URL; any supplied path is replaced. The website validates metadata and does not fetch provider contents; clients download them. GEOSITE/GEOIP rules depend on client geodata. See [Mihomo providers](https://wiki.metacubex.one/config/rule-providers/).

```yaml
rules:
  - RULE-SET,ads,REJECT
  - DOMAIN-SUFFIX,example.com,DIRECT
  - MATCH,VPN
rule-providers:
  ads:
    type: http
    behavior: domain
    format: yaml
    url: https://cdn.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/reject.txt
    interval: 86400
```

Canonical subscription prefix is `/clash-sub-public/`. `/clash-sub/` remains a compatibility alias with identical validation, expiry and no-cache behavior; newly generated admin URLs and OpenAPI use the public prefix. No token or database migration is required.

Publication is dynamic: each download reads current grants, node settings and UTC expiry from MySQL in one statement. No static files or deployment jobs are needed. Invalid, expired, disabled and rotated tokens return 404; zero available nodes returns 403. Responses include `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow` and, on success, `subscription-userinfo: expire=<Unix timestamp>`.

Forward `/clash-sub-public/` to the Node website service over HTTPS, preserving the path and disabling caching; do not serve it as a static directory. Treat the whole URL as a credential and redact it from proxy/access logs. Unmanaged nodes control downloads only. Managed nodes publish individual credentials only after successful SSH provisioning and automatically revoke accounts on expiry, disablement, grant removal, user deletion or node deletion. Migration 021 stores AES-GCM encrypted credentials and retains node tombstones so failed revocation can retry. Legacy shared credentials require separate rotation. Clients receive node changes on their next subscription refresh.

### SSH-managed nodes

`management_profile` is an optional name from the private `CLASH_SSH_PROFILES_FILE`; empty/null means unmanaged. Supported managed protocols are SS2022 AES, VLESS, VMess, Trojan and Hysteria2. Individual credentials require `CLASH_CREDENTIAL_ENCRYPTION_KEY` (base64 32-byte AES key). SSH profiles, keys, passwords and remote target paths are server-side configuration, never supplied by subscription clients.

| Method | Path | Response |
| --- | --- | --- |
| GET | `/api/admin/clash/profiles` | `{ profiles: [profileName] }`; names only |
| GET | `/api/admin/clash/sync-status` | `{ servers: [{ id, name, management_profile, sync_status, synced_at, sync_error, deleted_at }] }` including retained deletion records |
| POST | `/api/admin/clash/sync` | `202 { success: true }`; requests a background synchronization, not confirmation of remote completion |

Statuses: `unmanaged`, `pending`, `ready`, `error`, `revoked`. The worker starts on website startup and attempts reconciliation every 30 seconds. Failures retry with the same individual credentials, and database/VPS locks prevent overlapping writers. Nodes with errors, pending provisioning, or unapplied accounts cannot publish a shared fallback credential.

Managed profile, protocol, cipher, base password, listener port and flow cannot be changed in place; create another node so the old target remains available for revocation. Node deletion retains a tombstone and retries SSH until remote accounts have been removed. Website user deletion similarly removes the user from the desired remote account set without deleting the credential cleanup record.

For installation, root-owned target mapping, forced-command SSH/sudo setup, VPS-local expiry during website outages, backup/rollback behavior and service restart impact, see [SSH VPS setup](../website-part/deploy/clash-vps/README.md). Actual VPS configuration paths and services must match the operator's installation. Successful synchronization and local expiry use service restarts, so other sessions on that service briefly disconnect. Revocation timing depends on the polling interval, SSH availability and service operation.
# Member mailboxes

`GET /api/mail` returns `{ configured, domain, webmailUrl, quotaBytes, mailbox }`.
`mailbox` is `null` or `{ email, status: "pending" | "ready" }`. An unconfigured
installation returns `{ configured: false, mailbox: null }`.

`POST /api/mail` accepts JSON `{ localpart, password, confirmPassword }` with
`X-Mail-Request: 1`. It returns the same state shape after provisioning. Names
are 3–32 ASCII letters/digits/dots/hyphens/underscores, with alphanumeric ends
and no consecutive dots. Reserved service names are rejected. Passwords are
12–128 characters and cannot contain control characters. The server chooses the
domain, 1 GiB default quota and non-administrator permissions; client-supplied
ownership/privilege fields have no effect.

Both endpoints require an existing authenticated website member, the `mail`
page grant and accepted website terms when enabled. Mutations require same-origin
JSON and the non-simple header. Responses are `no-store`. Common statuses are
400 (invalid input), 401 (login), 403 (page/terms/CSRF), 409 (unavailable name or
in-progress creation), 429 (ten attempts/hour/member), 503 (unconfigured or
unavailable Mailu). Retry an uncertain creation with the same name/password.
An already provisioned member gets their existing mailbox, never another one.
Credentials, ownership markers and upstream password hashes are never returned.


## NetBird administration

All `/api/admin/netbird` endpoints require a logged-in website administrator (checked against the current database role). Mutations use the shared API origin/CSRF checks. Responses use `Cache-Control: no-store`. Configure `NETBIRD_API_URL` (HTTPS, ending in `/api`; defaults to `https://api.netbird.io/api`) and `NETBIRD_API_TOKEN` on each website server. The token is a NetBird Personal Access Token with peer/network management permissions, never a setup key. No token or upstream URL is returned to the browser.

| Method | Path below `/api/admin/netbird` | Result / request |
| --- | --- | --- |
| GET | `/status` | `{configured: boolean}`; configuration presence, not an upstream health check |
| GET | `/groups` | `{groups: [{id, name}]}` for existing NetBird groups |
| GET | `/peers` | `{peers: [...]}` with ID, name, IP/IPv6, connected, last_seen, OS/version, hostname/DNS, groups and editable flags |
| PUT | `/peers/:id` | Required `name`, `ssh_enabled`, `login_expiration_enabled`, `inactivity_expiration_enabled`; optional `approval_required` (Cloud) |
| DELETE | `/peers/:id` | Remove the peer |
| GET / POST | `/networks` | `{networks: [...]}` / create with required `name`, optional `description` |
| PUT / DELETE | `/networks/:id` | Replace name/description / delete network |
| GET / POST | `/networks/:networkId/resources` | `{resources: [...]}` / create resource |
| PUT / DELETE | `/networks/:networkId/resources/:id` | Replace resource / delete resource |
| GET / POST | `/networks/:networkId/routers` | `{routers: [...]}` / create routing peer assignment |
| PUT / DELETE | `/networks/:networkId/routers/:id` | Replace routing assignment / delete assignment |

POST returns 201 and PUT returns 200 with `{item: {...}}`; DELETE returns 204. Resource writes require `name`, `address` (IP, CIDR, domain or wildcard domain), `enabled` and `groups` (array of NetBird group IDs); `description` is optional. Routing assignment writes require **either** `peer` **or** a non-empty `peer_groups` array, plus integer `metric` (1–9999), boolean `masquerade` and boolean `enabled`. Groups are limited to 100 IDs. IDs use 1–64 letters, digits, underscores or hyphens. Names are limited to 100 characters (253 for peers), descriptions to 1000, and addresses to 253. Unknown write fields and non-boolean switches are rejected. Updates send the complete supported editable configuration; peer IPs and group memberships are not edited here.

New peers enroll using the NetBird client. Groups and access policies remain managed in NetBird Dashboard; adding a resource does not itself grant access. This integration uses the [Networks API](https://docs.netbird.io/api/resources/networks), not legacy network routes. See also the official [Peers API](https://docs.netbird.io/api/resources/peers) and [authentication contract](https://docs.netbird.io/api/guides/authentication).

Missing configuration returns 503 `NETBIRD_DISABLED`. Upstream credential/permission failures return 502 `NETBIRD_AUTH` / `NETBIRD_PERMISSION` (distinct from website 401/403); missing resources/endpoints return 404, conflicts 409, rejected settings 400, and rate limits/unavailability 503. Requests time out after 15 seconds, reject redirects, limit JSON responses to 2 MiB, and never relay upstream error bodies. Mutations are not retried automatically: a timeout may occur after NetBird applied a change, so refresh before retrying.

Mutations record actor, action (`netbird_<collection>_<post|put|delete>`), target and outcome in the existing admin audit table. Created targets use the returned item ID; edits/deletes use their relative NetBird path (limited to 128 characters). Remote writes and local audit writes cannot be atomic. If NetBird succeeds but the audit write fails, return 503 `NETBIRD_AUDIT_FAILED` explicitly stating that the change succeeded; refresh instead of repeating the write. A failed/uncertain remote operation is recorded as failed, while upstream validation/conflict/not-found errors are recorded as rejected. No new database migration is required.

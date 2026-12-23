# Kiến trúc Hệ thống — Cờ Ngoại Giao: Loạn 12 Sứ Quân

> **Phiên bản tham chiếu:** GDD v7.7 ([gdd.md](file:///d:/workspace/VSCode/nvdung/diplomacy-chess/docs/gdd.md)) · Map Generator Engine v2.5.0 ([wf.html](file:///d:/workspace/VSCode/nvdung/diplomacy-chess/docs/wf.html)) · OpenAPI 3.1.0 ([openapi.yaml](file:///d:/workspace/VSCode/nvdung/diplomacy-chess/docs/openapi.yaml))

---

## 1. Tổng quan Monorepo & 15 Module

Hệ thống được tổ chức theo mô hình **Full-stack TypeScript Monorepo** dùng `pnpm workspaces` + `Turborepo`. Luật chơi, bộ sinh bản đồ và thuật toán phân xử nằm hoàn toàn trong `packages/game-core` (0 phụ thuộc I/O hay DOM) để Frontend và Backend dùng chung một nguồn sự thật duy nhất (`validatePath`, `computeStrength`, `MapSnapshotV25`, `MatchConfig`).

### 1.1. Cấu trúc thư mục

```text
diplomacy-chess/
├── pnpm-workspace.yaml
├── turbo.json
├── package.json
├── docs/
│   ├── gdd.md
│   ├── wf.html
│   ├── architecture.md
│   └── openapi.yaml
├── packages/
│   └── game-core/                  # Pure TypeScript + Zod, test bằng Vitest
│       └── src/
│           ├── contracts/          # (1) Types, enums, constants, Zod schemas
│           ├── map-engine/         # (2) Map generator & 3-tier validator v2.5.0
│           ├── rules-engine/       # (3) validatePath, computeStrength, resolveOrders
│           ├── relic-system/       # (4) 3 Plugin Hooks, relicClaimed, dynamic drops
│           └── match-lifecycle/    # (5) Win, stalemate, Vote Draw, AFK rules
├── apps/
│   ├── server/                     # Node.js + Fastify + Socket.IO + Drizzle ORM (PostgreSQL)
│   │   └── src/modules/
│   │       ├── auth/               # (6) JWT auth + Guest session + upgrade
│   │       ├── lobby/              # (7) Rooms, MatchConfig, map preview/seed
│   │       ├── match-runtime/      # (8) RAM state machine, 2-phase timer, Fog view
│   │       ├── diplomacy-chat/     # (9) Public, Private 2-3, Spectator chat
│   │       ├── persistence-replay/ # (10) PostgreSQL snapshots, recovery, Replay data
│   │       └── moderation/         # (11) Chat/player abuse reports
│   └── web/                        # React + Vite + Tailwind + Zustand + Pure SVG + Playwright
│       └── src/modules/
│           ├── board-renderer/     # (12) SVG board, #layer-selection, arrows, Replay
│           ├── tactical-controls/  # (13) Order bar, draft/lock, Vote Draw, build/disband
│           ├── chat-overlay/       # (14) TFT Public overlay, Messenger Chat Heads, Shift+Click
│           └── lobby-network/      # (15) Lobby UI, MatchConfig form, REST & Socket.IO client
```

### 1.2. Sơ đồ phụ thuộc (chặn Circular Dependency)

```mermaid
flowchart LR
  subgraph CORE["packages/game-core (Pure TS + Zod)"]
    M1["1. contracts"]
    M2["2. map-engine"]
    M3["3. rules-engine"]
    M4["4. relic-system"]
    M5["5. match-lifecycle"]
    M1 --> M2
    M1 --> M3
    M1 --> M4
    M1 --> M5
    M2 --> M3
  end

  subgraph SERVER["apps/server (Fastify + Socket.IO + Drizzle)"]
    S6["6. auth"]
    S7["7. lobby"]
    S8["8. match-runtime (Ports)"]
    S9["9. diplomacy-chat (Adapter)"]
    S10["10. persistence-replay (Adapter)"]
    S11["11. moderation"]
    S6 --> S7
    S7 --> S8
    S9 --> S8
    S10 --> S8
    S9 --> S11
  end

  subgraph WEB["apps/web (React + Zustand + SVG)"]
    W15["15. lobby-ui & network"]
    W12["12. board-renderer"]
    W13["13. tactical-controls"]
    W14["14. chat-overlay"]
    W15 --> W12
    W15 --> W13
    W15 --> W14
    W12 --> W13
    W12 --> W14
  end

  CORE --> SERVER
  CORE --> WEB
```

### 1.3. Trách nhiệm 15 Module

| # | Package / App | Module | Trách nhiệm cốt lõi |
|---|---|---|---|
| 1 | `game-core` | `contracts` | Định nghĩa TypeScript types & Zod schemas cho `WarlordId` (12 sứ quân), `MapSize` (`5 \| 7 \| 12`), `RelicType`, `ActionType`, `MatchStatus` (`ACTIVE \| FINISHED \| ABORTED`), `PhaseType` (`PHASE_1_ACTION \| PHASE_2_RESOLVE \| PHASE_2_BUILD_DISBAND`), `ErrorCode`, `MatchConfig`, `PresetId` (4 preset), `MapSnapshotV25`, `Order`, `RoundResolution`, và interface **`RelicPluginHooks`**. |
| 2 | `game-core` | `map-engine` | Port nguyên bản thuật toán từ `wf.html` (`generatorVersion: "2.5.0"`): sinh địa hình thủy văn, phân vùng polyomino (`BinaryMinHeap` + `Float32Array`), đồ thị 2 lớp (`directLand`, `bridges`, `riverCrossings`), trọng số Nỏ Thần (`directLand=1`, `bridgeOnly=2`, `riverOnly=2`, `maxCost=2`), kiểm định 3 tầng + Tarjan bridge-finding. |
| 3 | `game-core` | `rules-engine` | Chứa `validatePath` (dùng chung FE/BE), `computeStrength`, `resolveOrders` chạy xác định theo 6 bước GDD Mục 5 (Xác thực → Ngắt 1 lượt → Sức sơ bộ → Giao tranh cạnh Phương án A → Vòng lặp toàn cục trên ô + `orderIndex` + Domino → Cập nhật 1 lần), và xử lý Sinh / Giải tán quân cuối Pha 2. Chỉ phụ thuộc interface `RelicPluginHooks` trong `contracts`. |
| 4 | `game-core` | `relic-system` | Cài đặt `RelicPluginHooks` qua 2 chiến lược **`FullRelicPlugin`** và **`NoOpRelicPlugin`** (cho chế độ `CLASSIC`), inject khi khởi tạo trận; cài đặt ma trận 2 Hành động × 3 Bảo vật (4 cặp hợp lệ, từ chối `CO_LOA_SEAL + ATTACK` và `MAGIC_CROSSBOW + DEFEND`), `relicClaimed = true` cho `3×N` Thành thị quê nhà, nhặt đồ khi túi còn chỗ, và Multi-source BFS thả điểm rơi động `?`. |
| 5 | `game-core` | `match-lifecycle` | Đánh giá điều kiện thắng/đồng thắng (Quá bán `50%+1` = `13/17/27`, `60%` = `15/20/32`, `CUSTOM` `4..totalSC`, `ELIMINATION`, `TURN_LIMIT`), bộ đếm bế tắc (mốc 8 vòng hạ Vote Draw xuống `2/3`, mốc 12 vòng tự Hòa; bỏ hoang do AFK không reset), và luật AFK (2 vòng loại mẫu số, ngưỡng 4 vòng tự đầu hàng, tắt tự đầu hàng khi Pha 1 = `UNLIMITED`). |
| 6 | `server` | `auth` | Đăng ký/đăng nhập Email+Password (Argon2/bcrypt), cấp JWT Access Token + Refresh Token xoay vòng, tạo phiên chơi nhanh `Guest` (lưu cờ `isGuest = true`) và endpoint nâng cấp `Guest` lên tài khoản chính thức giữ nguyên lịch sử trận. |
| 7 | `server` | `lobby` | Tạo/tìm phòng theo `roomCode`, cập nhật `MatchConfig` (`MatchConfigPatch` + 4 Preset), kiểm tra cảnh báo loãng bản đồ (khi số người < mức khuyến nghị của cỡ 5/7/12), gọi `map-engine` sinh/preview bản đồ theo seed, chuyển trạng thái `OPEN → IN_GAME` và khởi tạo match. |
| 8 | `server` | `match-runtime` | Quản lý máy trạng thái trận đấu trên RAM theo mô hình **Ports & Adapters**: chỉ gọi qua các Port interface (`MatchRepository`, `MatchEventBroadcaster`, `Clock`, `ChatMatchHook`) để cô lập hoàn toàn hạ tầng khi unit test; chạy Timer theo UTC, nhận/khóa lệnh ẩn, lọc **Player-Scoped View** (`mapMeta` thay vì `mapSnapshot`), xử lý Reconnect & Ép qua vòng (`UNLIMITED`). |
| 9 | `server` | `diplomacy-chat` | Đóng vai trò Adapter cài đặt `ChatMatchHook`; quản lý 3 kênh chat: Public (Chat Tổng), Private (phòng 2 nước 1-1 hoặc nhóm 3 nước — ép duy nhất tối đa 1 phòng cho mỗi tổ hợp 3 nước), Spectator (chỉ khán giả bị loại; chặn liên hệ người sống nếu `spectatorChatWithAlive = false`). Hỗ trợ ẩn danh và lộ danh tính sau `FINISHED`. |
| 10 | `server` | `persistence-replay` | Đóng vai trò Adapter cài đặt `MatchRepository`; ghi bền vững `matches`, `match_players`, `round_orders` (ngay khi `order:lock`), `round_snapshots` vào PostgreSQL; tự nạp lại trận đang chạy kèm lệnh đã khóa khi backend restart; cấp API vòng đấu, `/map` cache bất biến & Replay đầy đủ khi `FINISHED`. |
| 11 | `server` | `moderation` | Tiếp nhận báo cáo vi phạm (`moderation_reports`) kèm `matchId`, `roundNumber`, `channelId`, `targetFactionId` / `messageId`, lý do vi phạm để hậu kiểm dù trận bật chế độ Ẩn danh. |
| 12 | `web` | `board-renderer` | Render bản đồ SVG thuần tái sử dụng thuật toán contour mượt bờ biển từ `wf.html`, Pan/Zoom, thứ tự 7 layer từ dưới lên: `#layer-terrain` → `#layer-provinces` → `#layer-labels` → `#layer-selection` → `#layer-orders` → `#layer-units` → `#layer-targets` (tách `#layer-labels` & `#layer-selection` trên nền tỉnh để không bị che khuất), chấm nước đi hợp lệ (gọi `validatePath` từ `game-core`), bóng sinh quân `+1`/dấu giải tán `×`, mũi tên `orderIndex`, và Replay Layer. |
| 13 | `web` | `tactical-controls` | Thanh lệnh ngữ cảnh khi bấm quân (`Tiến công` / `Phòng thủ` / `Túi Bảo vật` tự làm mờ cặp cấm), bảng danh sách lệnh nháp kéo đổi `orderIndex`, nút Khóa/Mở khóa lệnh, nút Đề xuất/Biểu quyết Hòa (Vote Draw), và UI chọn ô Sinh/Giải tán quân ở Pha 2. |
| 14 | `web` | `chat-overlay` | Chat Tổng kiểu TFT (góc trên-trái, kéo thả lưu `localStorage`, `pointer-events: none` khi không tương tác, `Enter`/`Esc`), Chat Heads kiểu Messenger (góc dưới-phải, tối đa 2 khung mở song song, viền màu cờ sứ quân, chấm đỏ tin mới), và `Shift + Click` tỉnh trên SVG để chèn `[Tên Tỉnh]`. |
| 15 | `web` | `lobby-ui` & `network` | Trang danh sách phòng, form cấu hình `MatchConfig` + 4 Preset, Zustand stores (`authStore`, `lobbyStore`, `matchStore`, `chatStore`), typed REST client bám sát `docs/openapi.yaml`, và Socket.IO client tự gọi `match:sync` khi mất mạng kết nối lại. |

---

## 2. Nguyên tắc Server-Authoritative & Chống lộ thông tin (Fog of Information)

### 2.1. Ranh giới Full Server State vs Player-Scoped View

Server nắm giữ toàn bộ `FullServerMatchState` trong RAM. Mọi dữ liệu gửi xuống client (cả qua `GET /api/v1/matches/{matchId}` lẫn Socket.IO `match:sync`, `phase:changed`) **bắt buộc** đi qua hàm chiếu `projectPlayerScopedState(fullState, viewerUserId)`.

| Thành phần dữ liệu | Full Server State (RAM / DB) | Player-Scoped View (`ALIVE`) | Player-Scoped View (`SPECTATOR`) |
|---|---|---|---|
| Bản đồ tĩnh (`MapSnapshotV25`) | Đầy đủ | Tải **1 lần duy nhất** qua `GET /api/v1/matches/{matchId}/map` (immutable cache); `match:sync` & `phase:changed` chỉ mang `mapMeta` | Tương tự (tải 1 lần qua `/map`) |
| Sở hữu Thành thị, quân trên bàn, điểm rơi `?` | Đầy đủ | Đầy đủ | Đầy đủ |
| Lệnh nháp / đã khóa Pha 1 & lựa chọn sinh/giải tán (`myPendingBuildProvinces`) | Đầy đủ `N` phe | **Chỉ của chính mình** | **Không thấy bất kỳ lệnh hay lựa chọn nào** |
| Trạng thái khóa lệnh | Danh sách chi tiết từng phe | Chỉ số tổng `{ lockedCount, activeCount }` (ẩn danh) | Chỉ số tổng `{ lockedCount, activeCount }` |
| Túi Bảo vật (`relicBag`) | Túi của tất cả phe | Túi của mình; túi phe khác chỉ hiện khi `relicBagVisibility = "PUBLIC"` | Chỉ hiện nếu `PUBLIC` (ẩn nếu `HIDDEN` để tránh lộ cho người sống) |
| `RoundResolution` (`claimedCityRelics`, `pickedDynamicDrops`) | Đầy đủ loại Bảo vật đã quay | Chỉ trả `relic` cho **chính người nhặt** hoặc khi `relicBagVisibility = "PUBLIC"`; các trường hợp khác trả `relic: null` cho đến khi `matchStatus = FINISHED` (`GET /replay`) | `relic: null` khi `HIDDEN`; chỉ lộ đầy đủ khi `FINISHED` |
| Bảo vật cố định trên Thành thị | `relicType` ẩn sẵn trên Thành thị | Chỉ thấy trước khi nhặt nếu `revealCityRelics = true` | Tương tự cấu hình phòng |
| Danh tính người chơi (`users.username`) | `userId`, `username` đầy đủ | Chỉ hiện tên Sứ quân & màu cờ nếu `anonymous = true`; **lộ thật khi `FINISHED`** | Tương tự cấu hình phòng |
| Kênh Chat Kín | Mọi phòng 2–3 nước | Chỉ các kênh mà `factionId` của mình là thành viên | Không thấy Chat Kín của người sống |

### 2.2. Quy tắc phân quyền Khán giả bị loại

- Khi một sứ quân mất toàn bộ Thành thị ở cuối Pha 2, trạng thái chuyển thành `ELIMINATED` (vai trò `SPECTATOR`).
- **Quyền được phép:** Xem toàn cảnh bản đồ công khai theo thời gian thực, xem Replay Layer các vòng đã phân xử, trò chuyện trong **Chat Khán giả** (`chat:spectator:*`).
- **Giới hạn mặc định (`spectatorChatWithAlive = false`):** Bị chặn gửi/nhận tin ở Chat Tổng và Chat Kín của các sứ quân còn sống để ngăn tiết lộ thông tin liên minh. Nếu chủ phòng bật `spectatorChatWithAlive = true`, khán giả được gửi vào Chat Tổng (nhưng vẫn tách biệt khỏi Chat Kín).

---

## 3. Vòng đời trận đấu (State Machine & Timer)

### 3.1. Sơ đồ chuyển trạng thái (`MatchStatus` & `PhaseType`)

- **`MatchStatus` (`ACTIVE | FINISHED | ABORTED`):** trạng thái vòng đời trận đấu (phân tách rạch ròi với `RoomStatus` ở sảnh chờ `OPEN | IN_GAME | CLOSED`).
- **`PhaseType` (`PHASE_1_ACTION | PHASE_2_RESOLVE | PHASE_2_BUILD_DISBAND`):** pha đang chạy bên trong một trận `ACTIVE`.

```mermaid
stateDiagram-v2
  [*] --> PHASE_1_ACTION: "Host Start Room -> Match ACTIVE (Round 1)"

  state PHASE_1_ACTION {
    [*] --> CollectingOrders: "Đặt lệnh, Vote Draw, Chat"
  }

  PHASE_1_ACTION --> PHASE_2_RESOLVE: "Hết giờ / 100% active khóa / Chủ phòng Ép qua vòng"
  PHASE_2_RESOLVE --> FINISHED: "MatchStatus = FINISHED (Thắng / Hết vòng / Hòa 12 vòng / Vote Draw)"
  PHASE_2_RESOLVE --> PHASE_1_ACTION: "Chưa kết thúc (applyPreAdjudicationBuilds đã chạy, Round + 1)"
  PHASE_2_BUILD_DISBAND --> PHASE_1_ACTION: "Tương thích ngược trận cũ khi phục hồi DB"
  FINISHED --> [*]: "Lưu Replay hoàn chỉnh & mở khóa danh tính"
```

### 3.2. Quy tắc chuyển pha, hết giờ & đồng bộ đồng hồ

1. **Chuyển pha sớm ở Pha 1:** Khi toàn bộ sứ quân **còn hoạt động** (chưa bị loại và chưa AFK từ 2 vòng liên tiếp trở lên) đều gửi `order:lock`, `match-runtime` ngay lập tức chuyển sang `PHASE_2_RESOLVE` mà không cần chờ hết đồng hồ.
2. **Hết giờ Pha 1:** Các quân chưa được gán lệnh tự động mặc định là **Phòng thủ (Tự thủ)**. Nếu một sứ quân không gửi/khóa bất kỳ lệnh nào (trừ trường hợp không còn quân), bộ đếm `consecutiveAfkRounds` tăng `+1`. Khi đạt ngưỡng cấu hình (mặc định `4` vòng, trừ khi Pha 1 = `UNLIMITED`), hệ thống tự động cho đầu hàng (xóa quân, Thành thị thành vô chủ, **không** reset bộ đếm bế tắc).
3. **Hết giờ Pha 2 (`PHASE_2_BUILD_DISBAND`):** Nếu nước cần Sinh/Giải tán chưa nộp lựa chọn:
   - *Sinh quân:* tự động đặt vào Thủ đô (nếu giữ & trống), rồi các Thành thị quê nhà trống gần quân địch nhất (hoặc mọi Thành thị trống nếu bật `ALL_EMPTY_CITIES`).
   - *Giải tán quân:* tự động xóa quân đang đứng xa Thành thị của chính nước đó nhất.
4. **Đồng bộ đồng hồ:** Server không đếm tick gửi mỗi giây; Server chỉ phát mốc `phaseEndsAt` (ISO-8601 UTC timestamp, `null` nếu Pha 1 = `UNLIMITED`) kèm `serverTime` trong payload `phase:changed` và `match:sync`. Client tự tính `delta = phaseEndsAt - (Date.now() + clockOffset)` để hiển thị mượt mà và không bị trôi đồng hồ.

---

## 4. Hợp đồng Realtime WebSocket (Socket.IO Event Contract)

Kết nối Socket.IO xác thực qua JWT ở `handshake.auth.token`. Client tham gia room socket theo `room:{roomCode}` khi ở sảnh và `match:{matchId}` (kèm private room `match:{matchId}:faction:{warlordId}` hoặc `match:{matchId}:spectators`) khi vào trận.

### 4.1. Sự kiện Lobby / Room

| Hướng | Event | Payload cốt lõi | Ghi chú |
|---|---|---|---|
| C → S | `room:join` | `{ roomCode }` | Vào room socket nhận cập nhật real-time |
| C → S | `room:leave` | `{ roomCode }` | Rời room socket |
| S → C | `room:state` | `{ roomCode, status, hostUserId, config, members[], mapPreviewMeta, warningLowPlayers }` | Phát khi có người vào/rời hoặc sync |
| S → C | `room:config:updated` | `{ roomCode, config, mapPreviewMeta, warningLowPlayers }` | Phát sau khi chủ phòng PATCH config |
| S → C | `room:started` | `{ roomCode, matchId }` | Điều hướng mọi thành viên vào màn hình trận |

### 4.2. Sự kiện Gameplay

| Hướng | Event | Payload cốt lõi | Ghi chú |
|---|---|---|---|
| C → S | `match:sync` | `{ matchId }` | Gọi khi mới vào trận hoặc sau reconnect |
| C → S | `order:draft:save` | `{ matchId, round, orders: OrderInput[] }` | `OrderInput = { unitProvinceId, actionType, targetProvinceId, relic, orderIndex }` (không chứa `warlordId`; server tự suy ra từ JWT + `match_players` để chống BOPLA) |
| C → S | `order:lock` | `{ matchId, round }` | Khóa toàn bộ lệnh vòng hiện tại và ghi bền vững `round_orders` (gồm `build_provinces`) xuống PostgreSQL ngay lập tức; nếu chưa đủ tất cả người chơi khóa (`!advanced`), server emit `match:state` lại cho riêng người gửi (`myOrdersLocked: true`) |
| C → S | `order:unlock` | `{ matchId, round }` | Mở khóa để sửa khi chưa chuyển pha, ghi cập nhật DB và emit `match:state` lại cho riêng người gửi (`myOrdersLocked: false`) |
| C → S | `phase:force_advance` | `{ matchId, round }` | Chỉ Chủ phòng khi `config.phase1Duration === "UNLIMITED"` |
| C → S | `build:submit` | `{ matchId, round, provinceIds: string[] }` | Chọn/bỏ chọn ô sinh quân hoặc quân cần giải tán ngay trong `PHASE_1_ACTION` (kiểm tra bằng `validatePartialBuildSelection`, tự gỡ lệnh nháp của quân bị đánh dấu giải tán, và emit `match:state` chứa `myPendingBuildProvinces` cho người gửi); giữ tương thích ngược trận cũ ở `PHASE_2_BUILD_DISBAND` |
| C → S | `draw:vote` | `{ matchId, round, accept: boolean }` | Đề xuất hoặc bỏ phiếu Vote Draw trong Pha 1 |
| C → S | `match:surrender` | `{ matchId }` | Chủ động đầu hàng (thành `SPECTATOR`) |
| S → C | `match:state` | `PlayerScopedMatchState` | Phản hồi cho `match:sync` (chỉ mang `mapMeta`, không gửi lại `mapSnapshot`) |
| S → C | `order:lock:progress` | `{ round, lockedCount, activeCount }` | Chỉ hiện tiến độ tổng, không lộ danh tính |
| S → C | `phase:changed` | `{ matchId, round, phase, phaseEndsAt, serverTime, state }` | `state` là `PlayerScopedMatchState` (chỉ mang `mapMeta`, không mang `mapSnapshot`) |
| S → C | `phase:resolved` | `{ matchId, round, resolution: RoundResolution }` | Phát kết quả giao tranh, Bảo vật (áp dụng lọc `relic: null` theo Fog), điểm rơi `?` |
| S → C | `match:finished` | `{ matchId, reason, winnerWarlordIds[], finalStandings[], revealedIdentities[] }` | Lộ tên thật & mở khóa full Replay |

### 4.3. Sự kiện Diplomacy Chat & Lỗi

| Hướng | Event | Payload cốt lõi | Ghi chú |
|---|---|---|---|
| C → S | `chat:public:send` | `{ matchId, content, mentionedProvinceIds? }` | Chặn nếu `publicChatEnabled = false` hoặc khán giả bị cấm |
| S → C | `chat:public:message` | `{ messageId, senderWarlordId, senderDisplayName, content, round, createdAt }` | Broadcast toàn trận (trừ khán giả nếu bị tách) |
| C → S | `chat:private:create` | `{ matchId, memberWarlordIds: WarlordId[] }` | Chỉ 2 hoặc 3 nước (theo `privateChatMode`); mỗi bộ 3 nước tối đa 1 kênh |
| C → S | `chat:private:send` | `{ matchId, channelId, content }` | Chỉ thành viên kênh mới được gửi |
| S → C | `chat:private:message` | `{ channelId, messageId, senderWarlordId, content, round, createdAt }` | Emit riêng tới socket của các thành viên kênh |
| C → S | `chat:spectator:send` | `{ matchId, content }` | Chỉ dành cho người có role `SPECTATOR` |
| S → C | `chat:spectator:message` | `{ messageId, senderDisplayName, content, round, createdAt }` | Emit riêng room `spectators` |
| S → C | `socket:error` | `{ code, message, requestId? }` | Trả lỗi xác thực/nghiệp vụ cho riêng socket gửi |

**Mã lỗi WebSocket chuẩn:** `ERR_UNAUTHORIZED`, `ERR_NOT_FOUND`, `ERR_NOT_HOST`, `ERR_PHASE_LOCKED`, `ERR_INVALID_ORDER`, `ERR_INVALID_BUILD`, `ERR_CHANNEL_LIMIT`, `ERR_CHAT_DISABLED`, `ERR_FORBIDDEN_SPECTATOR`, `ERR_FORCE_ADVANCE_NOT_ALLOWED`.

---

## 5. Thiết kế cơ sở dữ liệu PostgreSQL (Drizzle ORM)

```mermaid
erDiagram
  users ||--o{ refresh_tokens : "has"
  users ||--o{ room_members : "joins"
  users ||--o{ match_players : "plays"
  rooms ||--o{ room_members : "contains"
  rooms ||--o| matches : "starts"
  matches ||--o{ match_players : "has"
  matches ||--o{ round_snapshots : "records"
  matches ||--o{ round_orders : "logs"
  matches ||--o{ chat_channels : "hosts"
  chat_channels ||--o{ chat_messages : "stores"
  matches ||--o{ moderation_reports : "receives"
```

| Bảng | Khóa chính & Ngoại | Cột JSONB / Dữ liệu trọng yếu | Index khuyến nghị |
|---|---|---|---|
| `users` | `id (uuid PK)` | `email (nullable nếu Guest)`, `username`, `password_hash`, `is_guest (bool)`, `created_at` | `UNIQUE(email)` WHERE `email IS NOT NULL`, `INDEX(username)` |
| `refresh_tokens` | `id (uuid PK)`, `user_id (FK -> users)` | `token_hash`, `expires_at`, `revoked_at` | `INDEX(user_id)`, `UNIQUE(token_hash)` |
| `rooms` | `id (uuid PK)`, `host_user_id (FK -> users)` | `room_code (varchar(8))`, `status (OPEN\|IN_GAME\|CLOSED)`, `preset`, `map_seed`, `config_json (JSONB: MatchConfig)`, `created_at` | `UNIQUE(room_code)`, `INDEX(status, created_at)` |
| `room_members` | `id (uuid PK)`, `room_id (FK)`, `user_id (FK)` | `is_ready`, `preferred_warlord_id`, `joined_at` | `UNIQUE(room_id, user_id)` |
| `matches` | `id (uuid PK)`, `room_id (FK -> rooms)` | `status (MatchStatus: ACTIVE\|FINISHED\|ABORTED)`, `current_round`, `current_phase (PhaseType: PHASE_1_ACTION\|PHASE_2_RESOLVE\|PHASE_2_BUILD_DISBAND)`, `phase_ends_at`, `map_size`, `map_seed`, `rng_seed`, `config_json (JSONB: MatchConfig)`, `map_snapshot_json (JSONB: MapSnapshotV25)`, `stalemate_counter`, `winner_warlords_json (JSONB)`, `finish_reason`, `finished_at` | `INDEX(status)`, `INDEX(created_at DESC)` |
| `match_players` | `id (uuid PK)`, `match_id (FK)`, `user_id (FK)` | `warlord_id (WarlordId)`, `status (ALIVE\|ELIMINATED\|SURRENDERED)`, `relic_bag_json (JSONB)`, `consecutive_afk_rounds`, `is_host` | `UNIQUE(match_id, warlord_id)`, `UNIQUE(match_id, user_id)` |
| `round_snapshots` | `id (uuid PK)`, `match_id (FK)` | `round_number`, `start_state_json (JSONB)`, `resolution_json (JSONB: RoundResolution)`, `end_state_json (JSONB)`, `created_at` | `UNIQUE(match_id, round_number)` |
| `round_orders` | `id (uuid PK)`, `match_id (FK)` | `round_number`, `warlord_id`, `orders_json (JSONB: Order[])`, `build_provinces (JSONB NOT NULL DEFAULT '[]'::jsonb, migration 0002)`, `locked_at`, `was_afk (bool)` | `UNIQUE(match_id, round_number, warlord_id)` |
| `chat_channels` | `id (uuid PK)`, `match_id (FK)` | `channel_type (PUBLIC\|PRIVATE\|SPECTATOR)`, `member_key (varchar, sorted warlordIds cho chống trùng tổ hợp 3 nước)`, `member_warlords_json (JSONB)` | `UNIQUE(match_id, channel_type, member_key)` |
| `chat_messages` | `id (uuid PK)`, `channel_id (FK -> chat_channels)` | `match_id`, `sender_user_id`, `sender_warlord_id`, `round_number`, `content`, `mentioned_provinces_json (JSONB)`, `created_at` | `INDEX(channel_id, created_at)` |
| `moderation_reports` | `id (uuid PK)`, `match_id (FK)`, `reporter_user_id (FK)` | `reported_user_id`, `reported_warlord_id`, `channel_id`, `message_id`, `round_number`, `reason`, `details`, `status (PENDING\|REVIEWED\|RESOLVED)`, `created_at` | `INDEX(status, created_at)` |

---

## 6. Luồng kiểm thử & Lộ trình triển khai 4 nhịp

### 6.1. Chiến lược kiểm thử 3 tầng

1. **Unit & Property Tests (`Vitest` trong `packages/game-core`):**
   - Bắt buộc bao phủ **đủ 40+ test case Adjudicator** trong GDD Mục 5.1 (Domino, chu trình xoay vòng, Phương án A Giao tranh cạnh, `orderIndex` phụ thuộc liên ô, Thủ đô trống, `relicClaimed`, Ngựa Sắt trên tam giác, Nỏ Thần trọng số `1/2`, AFK không reset bế tắc, mốc thắng tùy chỉnh `4..totalSC`).
   - Stress-test `map-engine` (20+ seed cho mỗi cỡ 5/7/12, kiểm tra `100%` pass Hard Gate 3 tầng & thời gian sinh Map 12 `< 1000 ms`).
2. **Integration Tests (`Fastify inject` + Socket.IO client trong `apps/server`):**
   - Kiểm tra hợp đồng REST bám `docs/openapi.yaml` và Zod schema.
   - Kiểm tra chống rò rỉ **Fog of Information** (user A không đọc được lệnh Pha 1, túi Bảo vật ẩn, hoặc Chat Kín của user B; `GET /rounds/{n}` chặn trước khi vòng `n` phân xử xong; `GET /replay` chặn trước `FINISHED`).
3. **E2E Tests (`Playwright` trên `apps/web`):**
   - Giả lập 2–5 trình duyệt đồng thời: Guest → Tạo phòng Preset → Map preview → Đặt lệnh & khóa lệnh sớm → Pha 2 sinh quân → Chat Tổng + Chat Head 1-1 + `Shift + Click` địa danh → Kết thúc trận & mở Replay Layer.

### 6.2. Lộ trình triển khai 4 nhịp (giảm thiểu rủi ro)

| Nhịp | Phạm vi trọng tâm | Mục tiêu bàn giao |
|---|---|---|
| **Nhịp 1 — Lõi thuần TS (`game-core`)** | `contracts`, `map-engine` (port từ `wf.html`), `rules-engine`, `relic-system`, `match-lifecycle` | Đạt 100% xanh 40+ ca GDD Mục 5.1 và stress-test map bằng `Vitest` trước khi viết API. |
| **Nhịp 2 — Backend nền & Lobby** | `auth` (JWT + Guest), `lobby` (REST + Socket.IO room), `persistence-replay` schema PostgreSQL (Drizzle) | Tạo/vào phòng, chọn 4 Preset, preview map theo seed khớp `MapSnapshotV25`. |
| **Nhịp 3 — Runtime trận đấu & SVG Board** | `match-runtime`, `board-renderer` (SVG + `#layer-selection` + chấm nước đi), `tactical-controls` | Chơi trọn vẹn 1 ván end-to-end (2 pha, Sinh/Giải tán, Bảo vật, thắng/hòa/AFK, Reconnect). |
| **Nhịp 4 — Ngoại giao, Replay & Kiểm duyệt** | `diplomacy-chat` + `chat-overlay` (TFT + Chat Heads + `Shift+Click`), Replay Layer, `moderation`, Playwright E2E | Hoàn thiện trải nghiệm xã hội, chống lạm dụng, test E2E và deploy Vercel + Railway/Render. |

---

## 7. Vận hành & Mở rộng (Deployment & Scaling)

### 7.1. Hạ tầng triển khai & Phục hồi sau sự cố

- **Frontend (`apps/web`):** Triển khai tĩnh trên **Vercel** (CDN toàn cầu, tối ưu cache bundle React/SVG).
- **Backend (`apps/server`) + PostgreSQL:** Triển khai dạng **persistent Node.js container** trên **Railway** hoặc **Render** (tuyệt đối **không** dùng Serverless cho Backend vì cần giữ kết nối WebSocket liên tục và Timer `setTimeout` cho Pha 1 / Pha 2).
- **Cơ chế Crash Recovery:**
  - Mọi trận đang diễn ra giữ state nóng trong RAM (`ActiveMatchRegistry`) để xử lý tức thì thao tác nháp/khóa lệnh.
  - **Ghi bền vững ngay khi khóa lệnh (`order:lock`):** Khi người chơi bấm khóa lệnh (hoặc mở khóa `order:unlock`) trong Pha 1, `persistence-replay` ghi/cập nhật ngay bản ghi `round_orders` (gồm cả `orders_json` và `build_provinces`) xuống PostgreSQL.
  - Mỗi lần chuyển sang vòng mới (cuối `PHASE_2_RESOLVE`, hoặc `PHASE_2_BUILD_DISBAND` đối với trận cũ), server ghi nguyên tử `round_snapshots` + `matches.current_phase` + `phase_ends_at` xuống PostgreSQL.
  - Khi container khởi động lại giữa trận (kể cả giữa Pha 1), `persistence-replay` quét các bản ghi `matches` có `status = 'ACTIVE'`, nạp `round_snapshots` gần nhất **kèm toàn bộ `round_orders` đã khóa của `current_round` (khôi phục cả `buildProvinces` vào `buildSubmissions`)** lên RAM để không mất lệnh/lựa chọn sinh-giải tán đã chốt và không phạt AFK oan; sau đó tính lại timer theo `phase_ends_at` (nếu quá hạn trong lúc downtime thì gia hạn ân hạn 15s rồi mới phân xử để người chơi kịp reconnect).
- **Vòng đời & Tự động dọn phòng `OPEN` (Room Lifecycle):**
  - Mỗi người dùng chỉ ở tối đa **1 phòng `OPEN`**: khi gọi `createRoom` hoặc `joinRoom` hợp lệ, server tự gọi `leaveRoom` khỏi phòng `OPEN` cũ (chuyển quyền Chủ phòng nếu còn người, hoặc chuyển `CLOSED` nếu là người cuối cùng).
  - **Grace period khi mất kết nối (`60s`):** Theo dõi số socket đang mở theo `(roomCode, userId)`; khi về `0` (do `disconnect` hoặc `room:leave`), server lên lịch timer `60_000ms`. Nếu người chơi `room:join` lại trong thời gian chờ thì hủy timer; quá hạn mà phòng vẫn `OPEN` thì tự rời phòng.
  - **Idle TTL (`20 phút`):** Server quét định kỳ mỗi `60_000ms` (và 1 lần lúc khởi động) để đóng (`CLOSED`) các phòng `OPEN` không phát sinh hoạt động (tạo / join / cập nhật cấu hình) quá `20 phút`; không ảnh hưởng phòng `IN_GAME`. Toàn bộ timer/interval được dọn sạch trong hook `onClose`.

### 7.2. Lộ trình mở rộng ngang (Horizontal Scaling)

- Ở giai đoạn đầu (1 instance Backend), RAM là single source of truth cho các phòng đang chạy.
- Khi cần chạy nhiều instance Backend song song:
  1. Bật **Sticky Sessions** tại Load Balancer theo `roomCode` / `matchId` (hoặc cookie session) để giữ kết nối Socket.IO ổn định.
  2. Gắn **`@socket.io/redis-adapter`** để broadcast các sự kiện phòng/trận/chat xuyên instance.
  3. Dùng **Redis distributed lock** (`match:{matchId}:lock`) hoặc sharding theo `matchId` (mỗi trận gắn cứng về 1 worker sở hữu Timer duy nhất) để tránh 2 instance cùng phân xử một vòng đấu.

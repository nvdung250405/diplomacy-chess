---
trigger: model_decision
description: Áp dụng khi thiết kế, triển khai hoặc review logic game, Fog of Information, chống BOPLA, MatchStatus/PhaseType, Bảo vật, AFK và Crash Recovery.
---

# 02 — Domain Invariants & Security Rules

## 1. Server-Authoritative & Fog of Information (Bất biến tuyệt đối)

- **Chống BOPLA / Giả mạo phe:** `OrderInput` từ client gửi lên (`order:draft:save`) **không** chứa `warlordId`. Server tự suy ra `warlordId` từ JWT + bảng `match_players`. Không bao giờ tin `warlordId` hoặc `factionId` do client tự khai báo để ra lệnh.
- **Bắt buộc lọc qua `projectPlayerScopedState`:** Mọi dữ liệu gửi xuống client (REST `GET /api/v1/matches/{matchId}` lẫn Socket.IO `match:sync`, `phase:changed`) phải đi qua hàm chiếu theo quyền người xem:
  - Ẩn toàn bộ lệnh nháp / đã khóa Pha 1 của phe khác; khán giả không thấy bất kỳ lệnh Pha 1 nào.
  - Chỉ gửi tổng `{ lockedCount, activeCount }`, không lộ danh sách phe nào đã khóa.
  - Trong `RoundResolution`, `claimedCityRelics` và `pickedDynamicDrops` trả `relic: null` cho mọi người khác (và cho `SPECTATOR`) nếu không phải chính người nhặt và `relicBagVisibility = HIDDEN`; chỉ lộ đầy đủ qua `GET /replay` sau khi `matchStatus = FINISHED`.
  - Ẩn danh tính người chơi (`users.username`) khi `anonymous = true`; chỉ lộ thật khi `FINISHED`.
  - Tách kênh Chat Khán giả (`SPECTATOR`) khỏi người sống khi `spectatorChatWithAlive = false`.
- **Tách bản đồ tĩnh khỏi state động:** `MapSnapshotV25` là bất biến — client tải 1 lần duy nhất qua `GET /api/v1/matches/{matchId}/map` (cache immutable). Tuyệt đối không nhúng `mapSnapshot` vào `PlayerScopedMatchState`, `match:sync` hay `phase:changed` (chỉ dùng `mapMeta`).
- **Crash Recovery giữa Pha 1:** Ghi bền vững `round_orders` xuống PostgreSQL **ngay khi nhận `order:lock` / `order:unlock`**, không đợi tới cuối Pha 2.

## 2. Luật game cốt lõi hay bị nhầm

- **Tách `MatchStatus` vs `PhaseType`:**
  - `MatchStatus`: `ACTIVE | FINISHED | ABORTED`.
  - `PhaseType`: `PHASE_1_ACTION | PHASE_2_RESOLVE | PHASE_2_BUILD_DISBAND`.
- **Trọng số Nỏ Thần (`MAGIC_CROSSBOW`):** `directLand = 1`, `bridgeOnly = 2`, `riverOnly = 2`, `maxCost = 2`. Bắn qua cầu hoặc qua sông tốn trọn 2 điểm (không xuyên tiếp sang tỉnh sau).
- **Ngựa Sắt (`IRON_HORSE`):** Khoảng cách đường đi ngắn nhất đúng `2` cạnh `land`, và phải có ít nhất 1 đường ngắn nhất đi qua ô đệm **trống hoặc đang có quân mình theo snapshot đầu vòng**.
- **Cặp Hành động × Bảo vật hợp lệ:** Từ chối `CO_LOA_SEAL + ATTACK` và `MAGIC_CROSSBOW + DEFEND`.
- **Luật AFK:**
  - Bỏ hoang do AFK tự đầu hàng **không** làm reset bộ đếm bế tắc.
  - Tự động tắt AFK tự đầu hàng khi `phase1Duration = UNLIMITED`.

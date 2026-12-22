---
trigger: model_decision
description: Áp dụng khi thiết kế, triển khai hoặc review logic game, Fog of Information, chống BOPLA và Crash Recovery.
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
- **Crash Recovery:** Ghi bền vững `round_orders` (kèm lựa chọn sinh/giải tán đã khóa nếu có) xuống PostgreSQL **ngay khi nhận `order:lock` / `order:unlock`**, không đợi tới khi phân xử vòng.

## 2. Tham chiếu luật & hợp đồng nghiệp vụ

Không sao chép chi tiết luật game vào rule này. Đối chiếu trực tiếp nguồn sự thật khi triển khai hoặc review:

- Luật chơi, giao tranh, Bảo vật, AFK, chế độ quân số và điều kiện thắng/hòa: `docs/gdd.md`.
- Phân quyền người xem, hợp đồng Socket.IO và schema PostgreSQL: `docs/architecture.md`.
- Hợp đồng REST API, enum và schema: `docs/openapi.yaml`.

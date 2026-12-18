---
trigger: glob
globs: "packages/**/*.ts, apps/**/*.{ts,tsx}"
description: Ranh giới 15 module (game-core pure TS, RelicPluginHooks inversion, match-runtime Ports & Adapters, web isolation).
---

# 01 — Architecture Boundaries (15 Modules)

Tuân thủ tuyệt đối sơ đồ phụ thuộc trong `docs/architecture.md` (Mục 1.2 & 1.3), không tạo circular dependency.

## 1. `packages/game-core` (5 modules — Pure TypeScript + Zod)

- **Cấm tuyệt đối** mọi phụ thuộc I/O, DB, mạng, DOM hoặc Node built-ins (`node:*`, `fs`, `path`, `crypto`, `fastify`, `socket.io`, `pg`, `drizzle-orm`, `react`, `react-dom`).
- **Cấm** gọi `Date.now()` hoặc `Math.random()` trực tiếp trong lõi xử lý; mọi timestamp `now` và bộ sinh số ngẫu nhiên theo `seed` phải truyền qua tham số để đảm bảo tính tất định 100%.
- **Plugin Inversion cho `relic-system`:**
  - Interface `RelicPluginHooks` (`validatePath`, `computeStrength`, `postResolve`) đặt trong `src/contracts/`.
  - `src/rules-engine/` **chỉ** phụ thuộc vào `RelicPluginHooks` từ `contracts`, tuyệt đối **không** import từ `../relic-system/*`.
  - `src/relic-system/` triển khai `FullRelicPlugin` và `NoOpRelicPlugin` (cho chế độ `CLASSIC`), inject lúc khởi tạo trận.

## 2. `apps/server` (6 modules — Ports & Adapters)

Các module nghiệp vụ ở `apps/server/src/modules/`: `auth`, `lobby`, `match-runtime`, `diplomacy-chat`, `persistence-replay`, `moderation`.

- **`match-runtime` tuân thủ Ports & Adapters:**
  - Chỉ giao tiếp với hạ tầng bên ngoài qua các Port interface (`MatchRepository`, `MatchEventBroadcaster`, `Clock`, `ChatMatchHook`).
  - `persistence-replay` đóng vai trò Adapter cài đặt `MatchRepository`; `diplomacy-chat` đóng vai trò Adapter cài đặt `ChatMatchHook`.
  - Nhờ tách Port, toàn bộ State Machine và Timer trong `match-runtime` phải unit test được hoàn toàn trong RAM mà không cần PostgreSQL hay Socket thật.

## 3. `apps/web` (4 modules — Frontend)

Các module ở `apps/web/src/modules/`: `board-renderer`, `tactical-controls`, `chat-overlay`, `lobby-network`.

- **Cấm** import bất kỳ file hoặc type nào từ `@diplomacy-chess/server` hay `apps/server`.
- Frontend và Backend dùng chung đường dẫn kiểm tra nước đi (`validatePath`) và các schema/type hợp đồng từ `@diplomacy-chess/game-core`.

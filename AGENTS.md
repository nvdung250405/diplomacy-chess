# AGENTS.md — Cờ Ngoại Giao: Loạn 12 Sứ Quân (`diplomacy-chess`)

> **Mục đích:** Điểm vào quy chuẩn cho mọi AI coding agent làm việc trên repository này. Hãy đọc file này và toàn bộ `.agents/rules/` **trước khi sửa bất kỳ dòng code nào**.

## 1. Bản chất dự án

**Cờ Ngoại Giao: Loạn 12 Sứ Quân (Đại Việt Cổ Đồ)** là game chiến thuật đồng thời theo lượt (Diplomacy-style), kiến trúc **Server-Authoritative Full-stack TypeScript Monorepo** (`pnpm workspaces` + `Turborepo`):

- `packages/game-core` (`@diplomacy-chess/game-core`): Pure TypeScript + Zod. Luật chơi, Map Generator v2.5.0, Adjudicator, Relic Hooks, Match Lifecycle.
- `apps/server` (`@diplomacy-chess/server`): Node.js + Fastify + Socket.IO + PostgreSQL (Drizzle ORM).
- `apps/web` (`@diplomacy-chess/web`): React + Vite + Tailwind CSS + Zustand + SVG thuần.

## 2. Nguồn sự thật bắt buộc (`docs/`)

1. `docs/gdd.md` — Đặc tả luật chơi (hành động, sức công/thủ, Bảo vật, bế tắc, AFK, MatchConfig).
2. `docs/architecture.md` — Kiến trúc 15 module, ranh giới Fog of Information, Socket.IO event contract, schema PostgreSQL.
3. `docs/openapi.yaml` — Hợp đồng REST API OpenAPI 3.1.0 (`Auth`, `Maps`, `Rooms`, `Matches`, `Replay`, `Moderation`).
4. `docs/wf.html` — Chuẩn thuật toán Map Generator Engine `2.5.0` và JSON export `MapSnapshotV25`.

## 3. Bộ quy tắc bắt buộc trong `.agents/rules/`

Trước khi thực hiện thay đổi code, agent phải tuân thủ đầy đủ 4 file quy tắc sau:

1. `.agents/rules/00-core-workflow.md` — Khóa quyền ghi hợp đồng `docs/`, quy trình triển khai, phối hợp đa package, giới hạn tự sửa và quy ước commit.
2. `.agents/rules/01-architecture-boundaries.md` — Ranh giới 15 module, tính thuần khiết của `game-core`, Plugin inversion cho `relic-system`, Ports & Adapters cho `match-runtime`.
3. `.agents/rules/02-domain-and-security.md` — Bất biến Server-Authoritative, Fog of Information, chống BOPLA và Crash Recovery.
4. `.agents/rules/03-stack-and-testing.md` — Chuẩn TypeScript/Zod, quy tắc SVG thuần/phím tắt và tiêu chuẩn kiểm thử theo tầng (`Vitest`, `fastify.inject()`, `Playwright`).

## 4. Cổng kiểm định bắt buộc trước khi hoàn tất

Mọi thay đổi code phải chạy xanh lệnh chuẩn từ thư mục gốc:

```bash
pnpm check
```

(`pnpm check` bao gồm `lint`, `typecheck`, `test`, `build`, và `redocly lint docs/openapi.yaml`.)

Khi thay đổi chạm `apps/server`, migration DB hoặc luồng E2E, chạy thêm bộ Docker Staging:

```bash
pnpm staging:up
pnpm test:staging:pg
pnpm test:staging:e2e
pnpm staging:down
```

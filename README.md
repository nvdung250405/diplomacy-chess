# Cờ Ngoại Giao: Loạn 12 Sứ Quân (`diplomacy-chess`)

Full-stack TypeScript Monorepo sử dụng `pnpm workspaces` và `Turborepo`.

## Tài liệu nguồn sự thật (`docs/`)

- `docs/gdd.md` — Đặc tả luật chơi GDD v7.6
- `docs/architecture.md` — Kiến trúc Monorepo 15 module & hợp đồng Socket.IO
- `docs/openapi.yaml` — Đặc tả REST API OpenAPI 3.1.0
- `docs/wf.html` — Map Generator Studio v2.5.0

## Cấu trúc 3 Workspaces

- **`packages/game-core`** (`@diplomacy-chess/game-core`): Pure TypeScript + Zod (`contracts`, `map-engine`, `rules-engine`, `relic-system`, `match-lifecycle`). Không phụ thuộc I/O hay DOM.
- **`apps/server`** (`@diplomacy-chess/server`): Node.js + Fastify + Socket.IO + Drizzle ORM / PostgreSQL (`auth`, `lobby`, `match-runtime`, `diplomacy-chat`, `persistence-replay`, `moderation`).
- **`apps/web`** (`@diplomacy-chess/web`): React + Vite + Tailwind CSS + Zustand + SVG thuần (`board-renderer`, `tactical-controls`, `chat-overlay`, `lobby-network`).

## Lệnh phát triển chuẩn

```bash
pnpm install       # Cài đặt dependencies cho toàn bộ workspace
pnpm dev           # Chạy dev server song song (server + web)
pnpm lint          # Kiểm tra ESLint và cổng kiến trúc
pnpm typecheck     # Kiểm tra kiểu TypeScript toàn monorepo
pnpm test          # Chạy Vitest cho toàn bộ workspaces
pnpm build         # Build toàn bộ packages và apps
pnpm check         # Cổng Commit Stage tổng hợp (lint + typecheck + test + build + redocly lint)
```

## Chạy kiểm định Commit Stage (`pnpm check`)

1 lệnh duy nhất kiểm tra toàn bộ ESLint (gồm 3 cổng ranh giới kiến trúc), TypeScript typecheck, Vitest In-Memory tests, Turborepo build và OpenAPI 3.1.0 lint (`@redocly/cli`).

## Docker Staging & Bộ kiểm thử `/tests`

Thư mục `tests/` chứa bộ kiểm thử Acceptance Stage tách biệt khỏi `pnpm test`:
- `tests/pg/pg-repositories.staging.test.ts` — kiểm chứng 5 PostgreSQL/Drizzle repositories thật và migration `0000_initial.sql`.
- `tests/pg/crash-recovery.staging.test.ts` — khóa lệnh Pha 1, restart container `server` thật và xác nhận phục hồi nguyên vẹn.
- `tests/e2e/gameplay.spec.ts` — Playwright E2E đa trình duyệt (Guest → BLITZ → Chat TFT/Heads + `Shift + Click` → Khóa sớm → Đầu hàng & Full Replay).

```bash
pnpm staging:up       # Build & dựng stack postgres:16-alpine + server + web (kèm healthcheck)
pnpm test:staging:pg  # Chạy suite Real PostgreSQL + Container Crash Recovery
pnpm test:staging:e2e # Chạy Playwright Multi-Browser E2E (cần cài Chromium 1 lần)
pnpm test:staging     # Chạy trọn bộ PG + Crash Recovery + E2E
pnpm staging:down     # Dọn sạch container & volume staging
```

## Triển khai (Deploy-as-Code)

- **Frontend (`apps/web`) — Vercel:** dùng [`vercel.json`](./vercel.json) ở thư mục gốc (`outputDirectory: apps/web/dist`, SPA fallback rewrite). Khai báo 2 env trên Vercel Project Settings: `VITE_API_BASE_URL` và `VITE_SOCKET_URL` trỏ về URL backend Render.
- **Backend (`apps/server`) + PostgreSQL 16 — Render:** dùng [`render.yaml`](./render.yaml) (Blueprint chạy `apps/server/Dockerfile`, `AUTO_MIGRATE=true`, `healthCheckPath: /health`). Khai báo `CORS_ORIGIN` trỏ về domain Vercel; `JWT_ACCESS_SECRET` và `JWT_REFRESH_SECRET` được Render sinh tự động (`generateValue: true`).

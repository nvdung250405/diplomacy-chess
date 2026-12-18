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
```

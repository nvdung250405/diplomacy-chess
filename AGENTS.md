# AGENTS.md — `diplomacy-chess`

> Điểm vào quy chuẩn cho người và AI coding agent làm việc trên repository này. Đọc file này và toàn bộ `.agents/rules/` **trước khi chỉnh sửa code**.

## 1. Cấu trúc monorepo

Kiến trúc **Server-Authoritative Full-stack TypeScript Monorepo** gồm 3 tầng:

- `packages/game-core`: Lõi nghiệp vụ thuần TypeScript, dùng chung cho server và client.
- `apps/server`: Backend Node.js, HTTP API, realtime WebSocket và tầng lưu trữ cơ sở dữ liệu.
- `apps/web`: Giao diện React, quản lý trạng thái và hiển thị bản đồ SVG thuần.

## 2. Tài liệu nguồn sự thật (`docs/`)

1. `docs/gdd.md` — Đặc tả nghiệp vụ và luật chơi.
2. `docs/architecture.md` — Kiến trúc hệ thống, ranh giới module, hợp đồng realtime và lược đồ dữ liệu.
3. `docs/openapi.yaml` — Hợp đồng HTTP REST API.
4. `docs/wf.html` — Bản mẫu và chuẩn thuật toán sinh bản đồ.

## 3. Bộ quy tắc bất biến (`.agents/rules/`)

1. `.agents/rules/00-core-workflow.md` — Thứ bậc phụ thuộc, khóa quyền ghi hợp đồng, quy trình triển khai và quy ước commit.
2. `.agents/rules/01-architecture-boundaries.md` — Ranh giới 3 tầng, tính thuần khiết lõi, Dependency Inversion và Ports & Adapters.
3. `.agents/rules/02-domain-and-security.md` — Bất biến Server-Authoritative, Fog of Information, tách dữ liệu tĩnh/động và Crash Recovery.
4. `.agents/rules/03-stack-and-testing.md` — Chuẩn TypeScript/schema, render SVG thuần, phím tắt an toàn và kim tự tháp kiểm thử.

## 4. Cổng kiểm định chuẩn (`package.json`)

- Mọi thay đổi phải chạy xanh `pnpm check` từ thư mục gốc.
- Khi thay đổi chạm `apps/server`, migration DB hoặc luồng E2E, chạy thêm bộ kiểm định staging (`pnpm staging:up` → `pnpm test:staging:pg` → `pnpm test:staging:e2e` → `pnpm staging:down`).

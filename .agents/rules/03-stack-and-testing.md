---
trigger: glob
globs: "packages/**/*.ts, apps/**/*.{ts,tsx}, **/*.test.ts, **/*.test.tsx, **/*.spec.ts"
description: "Chuẩn TypeScript strict, validate Zod theo OpenAPI/Socket.IO, render SVG thuần/phím tắt và tiêu chuẩn kiểm thử theo tầng."
---

# 03 — Tech Stack, Rendering & Testing Standards

## 1. Chuẩn TypeScript & Validation

- Tuân thủ `tsconfig.base.json` (`strict: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`).
- Cấm `@typescript-eslint/no-explicit-any` (`error`).
- Mọi payload ở ranh giới REST (`apps/server`) và Socket.IO phải được validate bằng **Zod** bám sát `docs/openapi.yaml` và `docs/architecture.md` (Mục 4).
- Trả mã lỗi chuẩn theo `ErrorCode` trong `docs/openapi.yaml` và mã lỗi WebSocket trong `docs/architecture.md`.

## 2. Frontend Rendering & Input (`apps/web`)

- Bản đồ dùng **SVG thuần** (React + SVG elements), tái sử dụng kỹ thuật contour mượt bờ biển và cấu trúc layer từ `docs/wf.html`.
- Tách lớp nhãn tên tỉnh (`#layer-labels`) và viền chọn tỉnh (`#layer-selection`) nằm phía trên lớp tỉnh (`#layer-provinces`) để viền chọn và tên tỉnh không bị tỉnh lân cận che khuất (thứ tự layer chi tiết xem `docs/architecture.md`).
- **Không** dùng `<canvas>` hay thư viện game engine như Phaser/Pixi cho bàn cờ chính.
- Phím tắt ưu tiên mã phím vật lý (`ev.code`) để tránh bộ gõ Telex/VNI nuốt phím, bỏ qua sự kiện lặp (`if (ev.repeat) return;`), vô hiệu khi focus đang ở input/textarea/select/modal, và gọi `blur()` sau khi click các nút toggle/toolbar để tránh kích hoạt đúp bằng `Space`/`Enter`.

## 3. Tiêu chuẩn Kiểm thử theo tầng

1. **`packages/game-core` (`Vitest`):** Bao phủ bộ test Adjudicator, Relic Hooks, Map Engine và Match Lifecycle bám sát đặc tả trong `docs/gdd.md` và `docs/wf.html`.
2. **`apps/server` (`Vitest` + `fastify.inject()` + Socket.IO client):** Kiểm tra hợp đồng REST/Socket khớp `docs/openapi.yaml` & `docs/architecture.md`, đồng thời chứng minh **không rò rỉ Fog of Information** và giữ đồng bộ giữa In-Memory Adapter với PostgreSQL Adapter.
3. **Staging Docker & E2E (`tests/pg/` & `tests/e2e/gameplay.spec.ts`):** Kiểm chứng migration, repository và Crash Recovery trên PostgreSQL thật (`tests/pg/`), và luồng E2E nhiều trình duyệt bằng Playwright (`tests/e2e/gameplay.spec.ts`).

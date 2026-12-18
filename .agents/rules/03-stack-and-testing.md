---
trigger: glob
globs: "packages/**/*.ts, apps/**/*.{ts,tsx}, **/*.test.ts, **/*.test.tsx, **/*.spec.ts"
description: "Chuẩn TypeScript strict, validate Zod theo OpenAPI/Socket.IO, render SVG thuần (tách #layer-selection) và tiêu chuẩn kiểm thử 3 tầng."
---

# 03 — Tech Stack, Rendering & Testing Standards

## 1. Chuẩn TypeScript & Validation

- Tuân thủ `tsconfig.base.json` (`strict: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`).
- Cấm `@typescript-eslint/no-explicit-any` (`error`).
- Mọi payload ở ranh giới REST (`apps/server`) và Socket.IO phải được validate bằng **Zod** bám sát `docs/openapi.yaml` và `docs/architecture.md` (Mục 4).
- Trả mã lỗi chuẩn theo `ErrorCode` trong `docs/openapi.yaml` và mã lỗi WebSocket trong `docs/architecture.md`.

## 2. Frontend Rendering (`apps/web`)

- Bản đồ dùng **SVG thuần** (React + SVG elements), tái sử dụng kỹ thuật contour mượt bờ biển và cấu trúc layer từ `docs/wf.html`.
- Giữ lớp viền chọn tỉnh `#layer-selection` là SVG `<g>` tách riêng nằm **trên cùng lớp tỉnh** (dưới lớp nhãn tên tỉnh và icon Thành thị/Thủ đô) để viền chọn không bị tỉnh lân cận che khuất.
- **Không** dùng `<canvas>` hay thư viện game engine như Phaser/Pixi cho bàn cờ chính.
- Giao diện hỗ trợ điều quân bằng chấm nước đi (tính qua `validatePath` từ `game-core`), mũi tên `orderIndex`, Chat Tổng kiểu TFT và Chat Heads kiểu Messenger (tối đa 2 khung mở song song, hỗ trợ `Shift + Click` tỉnh chèn `[Tên Tỉnh]`).

## 3. Tiêu chuẩn Kiểm thử 3 tầng

1. **`packages/game-core` (`Vitest`):**
   - Khi triển khai `rules-engine`, bắt buộc có unit test bao phủ **đủ 40+ ca kiểm thử Adjudicator** trong `docs/gdd.md` Mục 5.1 (Domino, chu trình xoay vòng, Phương án A Giao tranh cạnh, `orderIndex`, Thủ đô trống, `relicClaimed`, Ngựa Sắt tam giác, Nỏ Thần `1/2`, AFK, mốc thắng tùy chỉnh).
   - Khi triển khai `map-engine`, chạy stress-test nhiều seed cho 3 cỡ `5 / 7 / 12` (100% pass Hard Gate 3 tầng, Map 12 `< 1000 ms`).
2. **`apps/server` (`Vitest` + `fastify.inject()` + Socket.IO client):**
   - Kiểm tra hợp đồng REST khớp `docs/openapi.yaml` (bao gồm `Idempotency-Key`, cursor pagination, `429`, `Cache-Control`).
   - Bắt buộc có integration test chứng minh **không rò rỉ Fog of Information** (lệnh Pha 1, `RoundResolution.relic: null`, `GET /rounds/{n}`, `GET /replay` trước `FINISHED`, Chat Kín & Khán giả).
3. **`apps/web` (`Playwright`):**
   - E2E nhiều trình duyệt đồng thời: Guest → Tạo phòng Preset → Map preview → Đặt/khóa lệnh sớm → Pha 2 → Chat & `Shift + Click` → Kết thúc & Replay Layer.

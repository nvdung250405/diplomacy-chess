---
trigger: glob
globs: "packages/**/*.ts, apps/**/*.{ts,tsx}, tests/**/*.ts"
description: Chuẩn TypeScript strict, cấm comment rác, cleanup tài nguyên, validate schema tại ranh giới, render SVG thuần, phím tắt an toàn và kim tự tháp kiểm thử 3 tầng.
---

# 03 — Tech Stack, Rendering & Testing Standards

## 1. TypeScript, Code Hygiene & Validation

- Tuân thủ nghiêm cấu hình `tsconfig.base.json`; cấm `any`.
- Mọi payload ở ranh giới HTTP, realtime và cấu hình đều phải được validate bằng schema runtime (Zod) và trả mã lỗi chuẩn theo `docs/openapi.yaml` và `docs/architecture.md`.
- **Cấm comment rác & code chết:**
  - Cấm comment lặp lại điều code đã thể hiện rõ; ưu tiên đặt tên biến/hàm tự giải nghĩa.
  - Cấm giữ dead code bằng cách comment-out (dùng Git cho lịch sử) và cấm comment trang trí (`// =====`, `// *****`) hoặc `TODO`/`FIXME`/`HACK`/`XXX` mồ côi.
  - Chỉ viết comment khi giải thích **tại sao (Why)**, bất biến, phụ thuộc thứ tự ẩn, ca biên hoặc hợp đồng public API.
- **Dọn tài nguyên:** Mọi timer (`setTimeout`/`setInterval`), listener và subscription đều phải có cơ chế cleanup khi unmount hoặc shutdown.

## 2. Rendering & Input (`apps/web`)

- Bản đồ chính dùng **SVG thuần** (React + SVG elements) theo cấu trúc lớp trong `docs/architecture.md` và bản mẫu `docs/wf.html`, bảo đảm các lớp thông tin/viền chọn không bị lớp nền che khuất.
- **Không** dùng `<canvas>` hay game engine cho bàn cờ chính.
- Phím tắt phải an toàn với bộ gõ tiếng Việt (ưu tiên mã phím vật lý), bỏ qua sự kiện lặp phím, vô hiệu khi focus ở input/modal, và giải phóng focus khỏi nút toggle sau khi click.

## 3. Kim tự tháp kiểm thử 3 tầng

1. **`packages/game-core` (Unit):** Kiểm thử toàn bộ luật, ca biên, tính tất định và hiệu năng lõi bám sát `docs/gdd.md` và `docs/wf.html`.
2. **`apps/server` (Integration & Security):** Kiểm thử hợp đồng HTTP/realtime theo `docs/openapi.yaml` và `docs/architecture.md`, chứng minh không rò rỉ Fog of Information, chống BOPLA và đồng bộ Adapter in-memory/DB.
3. **`tests/` (Real DB & E2E):** Kiểm chứng migration, repository, Crash Recovery trên PostgreSQL thật và luồng đa người dùng end-to-end bằng Playwright.

- **Cấm** comment-out, `.skip` hoặc nới lỏng assertion của test đang fail để vượt cổng kiểm định.

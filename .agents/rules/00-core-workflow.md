---
trigger: always_on
description: Quy trình làm việc chuẩn, khóa quyền ghi hợp đồng docs/, phối hợp đa package, cổng kiểm định chuẩn và quy ước Conventional Commits.
---

# 00 — Core Workflow & Contract Governance

## 1. Nguồn sự thật (Single Source of Truth)

Mọi thiết kế nghiệp vụ và hợp đồng kỹ thuật phải đối chiếu trực tiếp từ 4 tài liệu trong `docs/`:

- `docs/gdd.md`: Đặc tả luật chơi (vòng đấu, Adjudicator, Bảo vật, thắng/bế tắc/AFK, MatchConfig & Preset).
- `docs/architecture.md`: Kiến trúc 15 module, Ports & Adapters, Fog of Information, hợp đồng Socket.IO, lược đồ PostgreSQL.
- `docs/openapi.yaml`: Hợp đồng REST API OpenAPI 3.1.0 và các schema/enum chuẩn.
- `docs/wf.html`: Chuẩn thuật toán Map Generator Engine `2.5.0` (`MapSnapshotV25`).

## 2. Khóa quyền ghi hợp đồng

- **KHÔNG** tự ý chỉnh sửa `docs/*` hoặc `.agents/rules/*` khi đang implement feature hoặc bugfix.
- Nếu phát hiện mâu thuẫn giữa yêu cầu mới và `docs/*`, hoặc thấy thiếu sót trong đặc tả, **dừng lại và báo người dùng xác nhận** trước khi sửa tài liệu hợp đồng.

## 3. Quy trình làm việc bắt buộc

1. **Đọc ngữ cảnh liên quan:** Kiểm tra mục tương ứng trong `docs/gdd.md`, `docs/architecture.md`, `docs/openapi.yaml` và các module chịu ảnh hưởng.
2. **Lập kế hoạch ngắn:** Nếu thay đổi chạm **hơn 1 module** hoặc đụng tới schema/API/Socket event, lập kế hoạch ngắn rõ phạm vi trước khi viết code.
3. **Phối hợp khi sửa đa package:** Cập nhật và build `packages/game-core` trước để đóng băng contract/rules; sau đó triển khai song song `apps/server` và `apps/web` theo đúng ranh giới module (không sửa chéo thư mục).
4. **Viết code + Test song hành:** Mọi logic mới phải đi kèm test tương ứng (Vitest cho `game-core`/`server`, Playwright cho E2E `web`).
5. **Chạy cổng kiểm định chuẩn:** Trước khi kết thúc nhiệm vụ, chạy từ root:
   - `pnpm check` (`lint`, `typecheck`, `test`, `build`, `redocly lint docs/openapi.yaml`).
   - Khi thay đổi chạm `apps/server`, migration DB hoặc luồng E2E, chạy thêm bộ Docker Staging: `pnpm staging:up` → `pnpm test:staging:pg` → `pnpm test:staging:e2e` → `pnpm staging:down`.

## 4. Giới hạn tự sửa & Xử lý tắc nghẽn

- Chỉ tự sửa tối đa **2–3 vòng** nếu cổng kiểm định báo lỗi.
- Nếu sau 2–3 vòng vẫn kẹt, dừng việc thử-sai mù quáng; tổng hợp rõ **nguyên nhân gốc** và **đề xuất phương án xử lý** để người dùng quyết định.

## 5. Quy ước Commit

- Dùng **Conventional Commits**: `feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`.
- Giữ commit nhỏ, tập trung theo từng vertical slice hoặc module rõ ràng.

---
trigger: always_on
description: Thứ bậc phụ thuộc Luật -> Tài liệu -> Code, khóa quyền ghi hợp đồng, quy trình triển khai và quy ước commit.
---

# 00 — Core Workflow & Contract Governance

## 1. Thứ bậc phụ thuộc

Tuân thủ một chiều: **Luật (`.agents/`) → Tài liệu (`docs/`) → Code**.

- Khi nghiệp vụ hoặc hợp đồng thay đổi, cập nhật `docs/` trước (phải có xác nhận của người dùng) rồi mới sửa code.
- Không sửa ngược `.agents/` hoặc `docs/` chỉ để hợp thức hóa code lệch chuẩn.

## 2. Khóa quyền ghi hợp đồng

- **Không** tự ý chỉnh sửa `docs/*` hoặc `.agents/rules/*` khi đang triển khai tính năng hoặc sửa lỗi.
- Nếu phát hiện mâu thuẫn hoặc thiếu sót giữa yêu cầu và `docs/`, dừng lại và báo người dùng xác nhận trước khi sửa tài liệu.

## 3. Quy trình làm việc bắt buộc

1. **Đọc ngữ cảnh:** Đối chiếu mục liên quan trong `docs/gdd.md`, `docs/architecture.md`, `docs/openapi.yaml` hoặc `docs/wf.html`.
2. **Lập kế hoạch ngắn:** Khi thay đổi chạm nhiều module, schema hoặc hợp đồng API/realtime, chốt phạm vi trước khi viết code.
3. **Code + test song hành:** Khi sửa đa package, chốt và build `packages/game-core` trước rồi triển khai song song `apps/server` và `apps/web` theo đúng ranh giới module.
4. **Chạy cổng kiểm định:** Chạy `pnpm check` từ thư mục gốc; nếu chạm `apps/server`, migration DB hoặc luồng E2E thì chạy thêm bộ staging trong `package.json`.

## 4. Giới hạn tự sửa & Commit

- Tự sửa tối đa **2–3 vòng** khi cổng kiểm định báo lỗi; nếu vẫn kẹt, báo rõ nguyên nhân gốc và phương án xử lý để người dùng quyết định.
- Dùng **Conventional Commits** (`feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`), giữ commit nhỏ và tập trung.

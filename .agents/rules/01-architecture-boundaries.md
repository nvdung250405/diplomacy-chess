---
trigger: glob
globs: "packages/**/*.ts, apps/**/*.{ts,tsx}"
description: Ranh giới bất biến giữa packages/game-core, apps/server và apps/web; cấm circular dependency.
---

# 01 — Architecture Boundaries

Sơ đồ module chi tiết xem tại `docs/architecture.md`. Không tạo phụ thuộc vòng tròn ở bất kỳ tầng nào.

## 1. Lõi nghiệp vụ thuần khiết (`packages/game-core`)

- Chỉ dùng TypeScript thuần và thư viện validate schema; **cấm** mọi phụ thuộc I/O, cơ sở dữ liệu, mạng, DOM, UI framework hoặc Node built-ins.
- Bảo đảm tính **tất định**: cấm đọc thời gian thực hoặc sinh số ngẫu nhiên trực tiếp trong lõi; mọi nguồn thời gian, seed/RNG và phép so sánh sắp xếp phải tất định qua tham số hoặc comparator chuẩn.

## 2. Dependency Inversion cho phần mở rộng

- Giao diện hợp đồng của các cơ chế mở rộng phải đặt ở tầng contract nội bộ trong `packages/game-core`.
- Phần lõi chỉ phụ thuộc vào interface hợp đồng đó, không import trực tiếp module cài đặt cụ thể; việc chọn chiến lược cài đặt được inject từ ngoài lúc khởi tạo.

## 3. Ports & Adapters phía backend (`apps/server`)

- Logic điều phối runtime chỉ giao tiếp với hạ tầng (lưu trữ, phát sự kiện, đồng hồ, dịch vụ phụ trợ) thông qua các Port interface.
- Mọi thành phần runtime phải kiểm thử được hoàn toàn trong RAM bằng Adapter giả/in-memory mà không cần kết nối DB hay socket thật, đồng thời giữ đồng bộ hành vi với Adapter production.

## 4. Cách ly frontend (`apps/web`)

- **Cấm** import bất kỳ code hoặc type nào từ `apps/server`.
- Dùng chung schema, type hợp đồng và hàm kiểm tra luật từ `packages/game-core` để đồng bộ tuyệt đối giữa client và server.

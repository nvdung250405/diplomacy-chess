---
trigger: glob
globs: "packages/game-core/**/*.ts, apps/server/**/*.ts"
description: Áp dụng khi thiết kế, triển khai hoặc review logic server, phân quyền hiển thị, chống giả mạo payload và phục hồi sau sự cố.
---

# 02 — Domain Invariants & Security Rules

## 1. Bất biến bảo mật & đồng bộ

- **Server-Authoritative & chống BOPLA:** Server là nguồn sự thật duy nhất. Không bao giờ tin danh tính phe/người gửi từ payload client; mọi định danh quyền thao tác phải được server suy ra từ phiên xác thực và bản ghi quyền trong hệ thống.
- **Fog of Information:** Mọi dữ liệu trả xuống client (HTTP lẫn realtime) bắt buộc đi qua lớp chiếu theo đúng quyền của người xem — ẩn tuyệt đối thông tin mật, trạng thái nội bộ chưa công bố và danh tính chưa được phép tiết lộ cho đến khi đạt điều kiện mở theo hợp đồng.
- **Tách dữ liệu tĩnh khỏi state động:** Tài nguyên bất biến (như hình học bản đồ) được tải và cache riêng một lần; không nhúng lặp lại vào các gói đồng bộ trạng thái động.
- **Crash Recovery & đồng bộ sau cam kết:** Mọi thao tác mang tính cam kết trạng thái của người chơi phải được ghi bền vững xuống cơ sở dữ liệu ngay tại thời điểm thực hiện và phát lại trạng thái đã chiếu chính xác cho người gửi để tránh lệch UI hoặc mất dữ liệu khi tiến trình khởi động lại.

## 2. Tham chiếu luật chơi & hợp đồng

Mọi luật nghiệp vụ, phân quyền chi tiết, hợp đồng HTTP/realtime và lược đồ dữ liệu đối chiếu trực tiếp tại `docs/gdd.md`, `docs/architecture.md` và `docs/openapi.yaml`.

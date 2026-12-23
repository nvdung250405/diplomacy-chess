# CỜ NGOẠI GIAO: LOẠN 12 SỨ QUÂN

*Đàm phán. Liên minh. Lật kèo.*

**Game Design Document v8.0 (Tách Công/Thủ nghiêm ngặt, `IDLE = 0/0` & `Công = Công` triệt tiêu tiên phong)**

## 0. Thay đổi so với v7.7

| # | Thay đổi | Lý do |
| --- | --- | --- |
| 1 | **Tách Công / Thủ theo lệnh (`compute-strength.ts`, `adjudicator.ts`):** Quân **không lập lệnh (`IDLE`)** có **`0 Công / 0 Thủ`**. 3 lệnh Tiến công (`ATTACK`, `ATTACK + IRON_HORSE`, `ATTACK + MAGIC_CROSSBOW`) đóng góp `+1 Công` tại ô đích và **`0 Thủ`** tại ô xuất phát (hở sườn nếu bị đánh úp). 3 lệnh Phòng thủ (`DEFEND`, `DEFEND + IRON_HORSE`, `DEFEND + CO_LOA_SEAL`) đóng góp `+1 Thủ` (`+2` với Ấn Cổ Loa) tại mục tiêu và `0 Công`. Nội tại Thủ đô (`+1 Thủ`) vẫn gắn với ô đất Thủ đô còn thuộc chủ gốc. | Buộc người chơi ra quyết định chủ động giữa Công và Thủ thay vì để quân đứng yên tự thủ miễn phí. |
| 2 | **Công vs Thủ:** `Công > Thủ` → tiêu diệt quân đứng thủ và phe Công thắng chiếm ô; `Công ≤ Thủ` → phe Công bật về (không phản sát). | Giữ tính rõ ràng và tất định của giao tranh. |
| 3 | **`Công = Công` triệt tiêu tiên phong (cạnh, ô trống & ô có quân):** Trong đối đầu cạnh `A ↔ B` (`strA === strB`) cả 2 quân trực tiếp đều bị `DESTROYED`. Khi ≥ 2 phe cùng đánh 1 ô và hòa Công cao nhất (`maxAtk > 0`), **quân tiên phong (`#1`, `orderIndex` nhỏ nhất)** dạng `MELEE`/`RAID` của mọi phe đồng hạng đều bị `DESTROYED`, không phe nào chiếm được ô (quân đứng thủ nếu có vẫn sống). | Loại bỏ thế giằng co bế tắc kiểu hòa bật về vô tận. |
| 4 | **`Công > Công` nhiều phe cùng đánh 1 ô:** Phe Công lớn nhất thắng quyền tranh chấp/chiếm ô; **quân tiên phong (`#1`)** dạng `MELEE`/`RAID` của mọi phe Công thua bị `DESTROYED`. | Thưởng cho hợp kích đúng chỗ, trừng phạt phe đến ít lực hơn. |
| 5 | **Nỏ Thần (`MAGIC_CROSSBOW`) khi hòa/thua Công (Phương án 1):** Quân bắn Nỏ Thần đứng từ xa không bị triệt tiêu ngược. Trong trường hợp hòa `Công = Công` giữa phe chỉ bắn Nỏ Thần và phe đưa quân `MELEE`/`RAID` tiến vào ô (VD `1 Nỏ` vs `1 Cận chiến`), quân tiên phong `MELEE`/`RAID` của đối phương vẫn bị `DESTROYED`, phe Nỏ mất 1 Bảo vật Nỏ Thần, quân Nỏ vẫn sống và ô đích không đổi chủ. | Bảo toàn bản sắc hỏa lực tầm xa nhưng vẫn trả giá bằng Bảo vật tiêu hao. |
| 6 | **Quân mới sinh tự động `SELF_DEFEND`:** `applyPreAdjudicationBuilds` tự chèn lệnh `SELF_DEFEND` (`1 Thủ`) cho quân mới sinh để giữ thành 1 vòng mà không bị `IDLE = 0 Thủ`. | Bảo vệ quân vừa hồi sinh đúng ý đồ chống spawn-rush. |

### Lịch sử thay đổi v7.7 (so với v7.6)

| # | Thay đổi | Lý do |
| --- | --- | --- |
| 1 | **Áp đảo ô trống (`adjudicator.ts`):** Khi một ô trống tại thời điểm phân xử (trống đầu vòng hoặc quân đứng sẵn rời đi thành công) và có **duy nhất 1 phe thắng**, **quân tiên phong** (`orderIndex` nhỏ nhất, đồng hạng theo `compareAscii(origin)`) của mỗi phe thua có lệnh tấn công di chuyển hợp lệ (`MELEE`/`RAID`, không bị Dội cạnh) bị `DESTROYED`. Hòa sức công (`1v1`, `2v2`, `1v1v1`), quân hỗ trợ phía sau và `MAGIC_CROSSBOW` đứng xa không bị tiêu diệt. | Thưởng cho thắng lợi áp đảo trên ô trống và giảm kéo dài bế tắc. |
| 2 | **Gộp Sinh/Giải tán vào Pha 1 (`applyPreAdjudicationBuilds`):** Người chơi chọn ô sinh/giải tán ngay trong `PHASE_1_ACTION` song song với đặt lệnh. Ngay trước khi phân xử vòng, hệ thống tự bù phần thiếu bằng thuật toán tự động, xóa lệnh của quân bị giải tán và xóa lệnh của quân mới sinh (đứng giữ thành `SELF_DEFEND` 1 vòng). Vòng chưa kết thúc chuyển thẳng sang Vòng `N+1` `PHASE_1_ACTION`; `PHASE_2_BUILD_DISBAND` chỉ giữ để tương thích ngược trận cũ. | Rút gọn nhịp ván kiểu TFT, giảm chờ pha phụ không cần thiết. |
| 3 | **Chế độ quân số (`armyMode`):** Thêm `ELITE_CAP` (`eliteUnitCap: 3 \| 4 \| 5`, mặc định `4` cho các preset chính `STANDARD`, `BLITZ`, `GRAND_12`) bên cạnh `CLASSIC_CITY_LINKED` (mặc định của preset `CLASSIC` và dữ liệu trận cũ). Ở `ELITE_CAP`, mỗi vòng chỉ hồi sinh/chiêu mộ tối đa `1` quân tại Thành trống hợp lệ, không bắt giải tán khi mất Thành; số Thành thị vẫn là mốc chiến thắng. | Tạo chế độ trận đấu tinh gọn, dễ lật kèo hơn. |

| # | Thay đổi | Lý do |
| --- | --- | --- |
| 1 | **Chốt Phương án A cho quân Dội trên cạnh:** Cận chiến bị Dội ở Giao tranh trên cạnh mất đóng góp sức công tại ô đích; các đòn tấn công khác và Cận chiến hỗ trợ chưa bị Dội vẫn được tính. | Tránh một quân đã bị đẩy lùi vẫn tiếp tục gây sức ép ở ô đích. |
| 2 | **Mở rộng phép tính sức công trên cạnh:** khi có cặp Cận chiến đối đầu trực tiếp, sức công mỗi bên gồm mọi lệnh Cận chiến hợp lệ của chính phe đó nhắm vào ô xuất phát đối diện; tính cả Cận chiến hỗ trợ từ hướng khác, nhưng không tính Đột kích, Bắn xa hoặc phe thứ ba. | Cho phép hợp kích Cận chiến tạo chênh lệch trên cạnh và xử lý đúng ca nhiều quân cùng đánh vào một ô. |
| 3 | **Khôi phục nội tại Thủ đô trống:** bonus `+1` là phòng tuyến gắn với Thủ đô còn thuộc chủ gốc; Thủ đô trống có sức thủ nền `1`, có quân chủ gốc thì sức thủ nền `2`. Quân phe khác không hưởng bonus. | Làm rõ nội tại của ô, không phụ thuộc việc có quân đứng sẵn hay không. |
| 4 | **Đặc tả phân xử `orderIndex` + Domino trên toàn bản đồ:** các ô được giải quyết bằng vòng lặp đồng bộ toàn cục đến khi ổn định; lựa chọn quân vào ô và chuỗi di chuyển không được chốt độc lập từng ô. | Tránh kết quả phụ thuộc thứ tự duyệt ô/quân khi một lựa chọn `orderIndex` làm thay đổi việc ô khác được giải phóng. |
| 5 | **Khóa trạng thái Bảo vật quê nhà:** 3 Thành thị quê nhà của mỗi phe khởi tạo `relicClaimed = true`; không phát Bảo vật miễn phí ở đầu ván. | Ngăn việc đi ra rồi quay lại Thành thị quê nhà để nhận lặp Bảo vật. |
| 6 | **Chuẩn hóa đường đi Ngựa Sắt:** Đột kích/Tăng viện yêu cầu khoảng cách ngắn nhất đúng 2 cạnh `land`; ô đệm được kiểm tra theo snapshot đầu vòng. | Ngăn đi vòng hai cạnh để đánh vào ô vốn kề trực tiếp qua cạnh `land`. |
| 7 | **Giới hạn mục tiêu Nỏ Thần:** Bắn xa chỉ được nhắm ô có quân địch hoặc ô trống trong snapshot đầu vòng; không được nhắm ô đang có quân cùng phe. | Tránh trường hợp bắn vào quân mình trong khi quân đó có thể tự di chuyển. |
| 8 | **Khóa mốc thắng tùy chỉnh:** giá trị hợp lệ từ `4` đến tổng số Thành thị trên bản đồ. | Không cho đặt ngưỡng mà mọi phe đều đã đạt ngay từ đầu ván. |
| 9 | **Chuẩn hóa bộ đếm bế tắc và nhịp rơi:** AFK tự đầu hàng làm Thành thị thành vô chủ không reset bộ đếm; Bảo vật rơi vào cuối Pha 2 các vòng `1, 3, 5, ...`. | Tránh reset bế tắc do bỏ hoang và làm rõ thời điểm điểm rơi bắt đầu xuất hiện. |
| 10 | **Bổ sung test P0/P1:** thêm ca Thủ đô trống, Bảo vật quê nhà, đường đi tam giác, Nỏ Thần nhắm quân mình, AFK và phụ thuộc `orderIndex` liên ô. | Đồng bộ luật với các tình huống triển khai có thể làm thay đổi kết quả ván. |


---

## 1. Tổng quan & Triết lý thiết kế

- **Tên:** Cờ Ngoại Giao: Loạn 12 Sứ Quân.
- **Thể loại:** Chiến thuật đại cục & Ngoại giao đồng thời (Turn-based Simultaneous Strategy), lấy cảm hứng từ *Diplomacy*.
- **Bối cảnh:** Loạn 12 Sứ Quân (thế kỷ X, đồng bằng và trung du Bắc Bộ). Kho phe gồm 12 sứ quân lịch sử (Đinh Bộ Lĩnh – Hoa Lư, Phạm Bạch Hổ – Đằng Châu, Đỗ Cảnh Thạc – Đỗ Động Giang, Kiều Công Hãn – Phong Châu, Ngô Xương Xí – Bình Kiều...) để gán tên nước, màu cờ và Thủ đô theo cỡ bản đồ.
- **Quy mô:** 3 bản đồ cố định (5 / 7 / 12 sứ quân); phòng tối thiểu **2 người**. Mặc định **không giới hạn số vòng** (có cơ chế chống bế tắc và tùy chọn giới hạn vòng).
- **Nền tảng:** WebApp (ưu tiên chuột trên PC). Bản đồ 2D phẳng (SVG + Pan & Zoom) phong cách cổ đồ / thủy mặc, quân cờ và thành quách dạng 2.5D nhẹ.
- **Triết lý “Lõi tối giản, mở rộng lỏng lẻo”:**
  - **Lõi sạch:** `1` đạo quân/ô; **`1` quân = `1` lệnh/vòng** (cả nước không giới hạn tổng số lệnh); giao tranh tất định; ra lệnh đồng thời; đúng **2 hành động cốt lõi: Tiến công – Phòng thủ**.
  - **Cắt sạch kế toán và pha phụ:** không Vàng, Thuế, HP, Hải quân/Convoy, Pha Rút lui, lệnh Hỗ trợ riêng.
  - **Lỏng lẻo:** Lõi giao tranh, Module Bảo vật và Module Chat tách biệt. Hệ thống chỉ cung cấp luật thô; mọi phối hợp, lừa lọc, liên minh do người chơi tự làm.
  - **“Không may rủi”** nghĩa là *giao tranh tất định* (không xúc xắc). Bảo vật ngẫu nhiên là yếu tố ngoài giao tranh, công khai vị trí và ai cũng có cơ hội tranh.

---

## 2. Bản đồ, Địa hình & Tài nguyên

### 2.1. Ba bản đồ cố định (công thức: tỉnh = $10N+5$, Thành thị = $4N+4$, với $N$ là số sứ quân)

| Bản đồ | Sức chứa ($N$) | Số người khuyến nghị | Tổng tỉnh | Tổng Thành thị | Thành thị vô chủ đầu ván | Mốc thắng mặc định (quá bán) |
| --- | --- | --- | --- | --- | --- | --- |
| **Nhỏ** | 5 sứ quân | 3–5 người | 55 | 24 | 9 | **13** |
| **Vừa** | 7 sứ quân | 5–7 người | 75 | 32 | 11 | **17** |
| **Đầy đủ** | 12 sứ quân | 8–12 người | 125 | 52 | 16 | **27** |

- **Khởi đầu mỗi sứ quân:** 3 Thành thị quê nhà (gồm 1 Thủ đô) + 3 đạo quân đứng sẵn trên 3 Thành thị đó.
- **Phòng ít người:** Chế độ tùy chỉnh vẫn cho phép chọn mọi cỡ bản đồ từ 2 người (vị trí trống thành **Thành thị vô chủ không có quân canh**, Bot AI để bản mở rộng sau), nhưng UI hiển thị **cảnh báo loãng bản đồ** nếu số người thấp hơn mức khuyến nghị.

#### Quy chuẩn cân bằng bản đồ (áp dụng cho cả bản đồ cố định lẫn sinh theo seed)

- Cụm 3 Thành thị quê nhà của mỗi phe nối với nhau bằng `directLand` (liền thổ), không có tỉnh quê nào bị cô lập sau 1 cây cầu đơn.
- Thủ đô an toàn khai cuộc Tầm 2 (không bị tỉnh quê nhà phe khác chạm tới trong tầm `land <= 2` hoặc tầm Nỏ Thần `cost <= 2`).
- Thành thị vô chủ cách mọi tỉnh quê nhà tối thiểu `2` bước `land` (`SC1 = 0`).
- Thành thị vô chủ phân bổ cân bằng ở tầm `land = 2` (`min >= 1`, lệch giữa các phe tối đa `1`), và mọi phe đều có vùng `Voronoi >= 1`.

### 2.2. Đồ thị bản đồ (bắt buộc cho Engine)

Bản đồ lưu dưới dạng **đồ thị 2 lớp**: mỗi tỉnh là một đỉnh; mỗi cặp tỉnh kề nhau có thuộc tính gồm **`directLand`** (giáp đất liền trực tiếp), **`bridges`** (nối qua cầu bắc qua sông), và **`riverCrossings`** (đối diện thẳng hàng qua 1 ô sông không có cầu). Trong đó, **cạnh `land`** = `directLand` hoặc `bridge` (dùng cho Cận chiến, Đột kích, Bọc lót, Tăng viện, Kiên cố); cặp tỉnh chỉ có `riverCrossings` là **cạnh `river`**. Mọi luật tầm đi, tầm đánh và bọc lót đều tính trên đồ thị này, không tính theo hình học.

### 2.3. Phân loại ô

| Loại ô | Vai trò | Luật |
| --- | --- | --- |
| **Tỉnh thường** | Hành lang, phòng tuyến, vị trí hợp kích. | Chứa tối đa `1` quân. Không sinh quân, không tăng trần quân. **Không có chủ quyền** (không ai “sở hữu” tỉnh thường). Là nơi xuất hiện **Bảo vật rơi động**. |
| **Thành thị** *(Supply Center)* | Nguồn tài nguyên duy nhất và điều kiện thắng. | Chứa tối đa `1` quân. Mỗi Thành thị đang sở hữu: **`+1` trần quân cả nước**, tính điểm thắng và có một **slot Bảo vật cố định**. Slot chỉ phát Bảo vật nếu `relicClaimed = false` (trạng thái khởi tạo xem mục 6.2). **Giữ nguyên chủ quyền cũ** khi quân chủ rời đi bỏ trống; chỉ đổi chủ khi một quân phe khác **đứng lại** ở đó sau khi giải quyết vòng (Thành thị vô chủ: quân bất kỳ đứng lại là chiếm). **Chỉ 3 Thành thị quê nhà** mới là điểm sinh quân theo luật mặc định. |
| **Thủ đô** | Căn cứ và bản sắc từng sứ quân. | Là 1 trong 3 Thành thị quê nhà. Bonus `+1` sức thủ là **nội tại gắn với ô Thủ đô còn thuộc chủ gốc**, không phụ thuộc có quân đứng sẵn hay không. Thủ đô trống nhưng vẫn thuộc chủ gốc có sức thủ nền `1` (`0` quân + `1` nội tại); khi có quân chủ gốc đứng lại, sức thủ nền là `2` (`1` quân + `1` nội tại). Quân phe khác chiếm Thủ đô không được hưởng bonus; nếu chủ gốc chiếm lại thì nội tại trở lại. Mất Thủ đô không bị loại nếu còn Thành thị khác. |

### 2.4. Sông ngòi Bắc Bộ

Sông Hồng, sông Đà, sông Lô, sông Đáy, sông Cầu... tạo điểm nghẽn tự nhiên:

- Cạnh `river` (chỉ có `riverCrossings`, không có `directLand` hoặc `bridge`) chặn **Tiến công cận chiến** (kể cả Đột kích) và **Phòng thủ bọc lót** (kể cả Tăng viện, Kiên cố) giữa hai bờ.
- Chỉ **Nỏ Thần** (Bắn xa) đi xuyên được cạnh `river` (tốn trọn `2` điểm chi phí).
- **Cầu (`bridge`):** là ô bắc qua sông nối 2 tỉnh hai bờ; cặp tỉnh nối qua cầu được tính là một **cạnh `land`** (không phải `directLand`) cho phép quân bộ binh đi lại và bọc lót.

### 2.5. Trần quân và loại trừ

- **Sức chứa 1 ô:** luôn tối đa 1 đạo quân.
- **Trần quân cả nước (Pop Cap):**
  - `ELITE_CAP` *(Tinh binh — mặc định cho `STANDARD`, `BLITZ`, `GRAND_12`)* = giới hạn cố định `eliteUnitCap` (`3 / 4 / 5` quân, mặc định `4`). Mỗi vòng hồi sinh/chiêu mộ tối đa **`1` quân** nếu đang thiếu quân và có Thành trống hợp lệ; **không bao giờ bắt giải tán** khi mất Thành. Số Thành thị vẫn là điều kiện thắng.
  - `CLASSIC_CITY_LINKED` *(mặc định cho `CLASSIC`)* = đúng số Thành thị đang kiểm soát (chiếm thêm 1 Thành được sinh thêm 1 quân; mất Thành còn ít hơn số quân thì phải giải tán).
- **Bị loại:** mất toàn bộ Thành thị thì bị loại ngay; toàn bộ quân còn lại bị xóa khỏi bản đồ.

---

## 3. Nhịp độ vòng đấu (Pha 1 gộp kiểu TFT)

Thời lượng Pha 1 do chủ phòng cấu hình trong `MatchConfig` (`phase2Duration` chỉ giữ để tương thích ngược dữ liệu trận cũ).

### Pha 1: Hành động (đàm phán + ra lệnh + sinh/giải tán song song)

- Mặc định **3 phút** (từ `90 giây` đến `15 phút` hoặc `Tự do`).
- Người chơi vừa nhắn tin ngoại giao, vừa đặt lệnh (**Tiến công / Phòng thủ**), gắn Bảo vật, và chọn ô **Sinh/Giải tán quân** (nếu có chênh lệch quân số) trên cùng một màn hình.
- Mọi lệnh, Bảo vật và lựa chọn sinh/giải tán đều được **ẩn tuyệt đối** với phe khác.
- **Khóa lệnh:** chỉ hiện tiến độ tổng (ví dụ `5/7 đã sẵn sàng`), ẩn danh người đã khóa. Đủ 100% người chơi còn hoạt động khóa lệnh (hoặc hết giờ / Chủ phòng Ép qua vòng khi `UNLIMITED`) thì phân xử ngay.

### Bước phân xử cuối vòng (`PHASE_2_RESOLVE`)

1. **Áp dụng Sinh/Giải tán trước giao tranh (`applyPreAdjudicationBuilds`):** giữ lựa chọn hợp lệ của người chơi và tự động bù phần thiếu (nếu chưa chọn đủ khi khóa lệnh/hết giờ). Xóa lệnh của quân vừa bị giải tán và xóa mọi lệnh (nếu có) của quân vừa mới sinh (quân mới sinh đứng giữ thành `SELF_DEFEND` 1 vòng).
2. **Giải quyết giao tranh** (mục 5): lật đồng loạt mọi lệnh và Bảo vật; xác thực lệnh, tính Ngắt, xử lý Giao tranh trên cạnh rồi Giao tranh trên ô (gồm Áp đảo ô trống); xác định Dội/tiêu diệt/di chuyển; cập nhật chủ quyền Thành thị; phát thưởng Bảo vật; cập nhật bộ đếm bế tắc và kiểm tra điều kiện kết thúc ván; thả Bảo vật rơi động nếu đến nhịp.
3. **Chuyển vòng:** nếu trận chưa kết thúc, chuyển thẳng sang **Vòng `N+1` (`PHASE_1_ACTION`)**. *(Trạng thái `PHASE_2_BUILD_DISBAND` chỉ giữ lại trong enum/DB để khôi phục tương thích ngược các trận cũ.)*

---

## 4. Lõi Điều quân (Rules Spec)

### 4.1. Quy tắc nền tảng

- Tối đa `1` quân/ô; **`1` quân = `1` lệnh/vòng**.
- **Tách Công / Thủ theo lệnh (v8.0):**
  - Quân **không lập lệnh (`IDLE`)**: **`Công = 0`, `Thủ = 0`** (không tự phòng thủ).
  - 3 lệnh **Tiến công** (`ATTACK`, `ATTACK + IRON_HORSE`, `ATTACK + MAGIC_CROSSBOW`): **`+1 Công`** tại ô đích, **`0 Thủ`** tại ô xuất phát (hở sườn nếu bị đánh úp).
  - 3 lệnh **Phòng thủ** (`DEFEND`, `DEFEND + IRON_HORSE`, `DEFEND + CO_LOA_SEAL`): **`+1 Thủ`** (`+2` nếu gắn Ấn Cổ Loa) tại mục tiêu, **`0 Công`**.
  - Nội tại Thủ đô (`+1 Thủ`) gắn với ô đất Thủ đô còn thuộc chủ gốc.
- **Tất định:**
  - **Công vs Thủ:** `Công > Thủ` → tiêu diệt quân đứng thủ và phe Công thắng chiếm ô; `Công ≤ Thủ` → phe Công bật về (không phản sát).
  - **`Công = Công`:** trong đối đầu cạnh `A ↔ B` (`strA === strB`), hoặc khi ≥ 2 phe cùng đánh 1 ô và hòa Công cao nhất → **tiêu diệt quân tiên phong (`#1`, `orderIndex` nhỏ nhất) dạng `MELEE`/`RAID`** của tất cả các phe đồng hạng; không phe nào chiếm được ô (quân đứng thủ nếu có vẫn sống).
  - **`Công > Công`:** phe Công lớn nhất thắng quyền tranh chấp/chiếm ô; **tiêu diệt quân tiên phong (`#1`) dạng `MELEE`/`RAID`** của mọi phe Công thua.
  - **Nỏ Thần (`MAGIC_CROSSBOW`) khi hòa/thua Công (Phương án 1):** Quân bắn Nỏ Thần đứng từ xa không bị triệt tiêu ngược. Khi hòa `Công = Công` giữa phe chỉ bắn Nỏ Thần và phe đưa quân `MELEE`/`RAID` tiến vào ô (VD `1 Nỏ` vs `1 Cận chiến`), quân tiên phong `MELEE`/`RAID` của đối phương vẫn bị `DESTROYED`, phe Nỏ mất 1 Bảo vật Nỏ Thần, quân Nỏ vẫn sống và ô đích không đổi chủ.
- Không có thứ tự ưu tiên đánh giữa các phe: mọi lệnh được giải quyết đồng thời; `orderIndex` chỉ dùng chọn quân cùng phe vào chung một ô (hoặc xác định quân tiên phong `#1`).

### 4.2. Hai mệnh lệnh cốt lõi

| Lệnh | Mục tiêu hợp lệ | Cơ chế |
| --- | --- | --- |
| **1. Tiến công** *(Attack / Advance)* | Theo tầm và điều kiện của từng biến thể Cận chiến, Đột kích hoặc Bắn xa. | • **Cận chiến (mặc định, tầm 1):** Tiến vào ô trống hoặc đánh ô có địch; nếu thắng (hoặc ô trống) thì **tiến vào chiếm ô**. Nhắm vào ô có quân mình luôn là **nối đuôi (Train)**, không bao giờ gây giao tranh với quân mình.<br>• **Đột kích (gắn Ngựa Sắt):** Cận chiến tiến/đánh ô có **khoảng cách đường đi ngắn nhất đúng 2 cạnh `land`**; phải tồn tại ít nhất một đường đi ngắn nhất có ô đệm trống hoặc có quân mình theo snapshot đầu vòng; không qua sông; thắng hoặc ô trống thì tiến vào ô. Ô chỉ cách 1 cạnh `land` không phải mục tiêu Đột kích, kể cả khi tồn tại một đường vòng dài 2 cạnh.<br>• **Bắn xa (gắn Nỏ Thần):** Đứng yên tại chỗ, đóng góp **sức công cơ bản `1`** của chính đạo quân đó vào ô có **tổng chi phí tối đa `2` điểm theo trọng số cạnh (`directLand = 1`, `bridge = 2`, `river = 2`)**, bỏ qua quân ở ô đệm. Trên đất liền bắn xa tối đa `2` tỉnh liền thổ; nếu bắn qua sông hoặc qua cầu thì tốn trọn `2` điểm (chỉ chạm đúng tỉnh sát bờ bên kia, không bắn xuyên qua 2 cầu/sông hoặc bắn từ tuyến sau xuyên cầu). Chỉ được nhắm ô có quân địch hoặc ô trống theo snapshot đầu vòng; **không được nhắm ô đang có quân cùng phe**. Có thể nhắm ô trống để đón lõng; **không di chuyển**. |
| **2. Phòng thủ** *(Defend)* | Chính ô đang đứng, hoặc ô kề (cạnh `land`) đang có quân. | • **Tự thủ:** Đứng yên giữ ô.<br>• **Bọc lót:** Cộng `+1` sức thủ cho **quân đang đứng ở ô kề đó** (quân mình hoặc quân nước khác); hết vòng quân bọc lót vẫn ở vị trí cũ.<br>• Gắn **Ngựa Sắt** (*Tăng viện*) để mở rộng tầm bọc lót đến các ô có khoảng cách đường đi ngắn nhất đúng 2 cạnh `land`, hoặc gắn **Ấn Cổ Loa** (*Kiên cố*) để cộng thêm `+1` sức thủ (xem mục 6.1). |

### 4.2.1. Phân loại 6 hành động theo tầng giao tranh

| Hành động | Giao tranh trên cạnh | Giao tranh trên ô |
|---|:---:|:---:|
| **Cận chiến** | **Có**, nếu hai quân khác phe đi ngược chiều trên cùng cạnh `land` | Có |
| **Đột kích** | Không | Có |
| **Bắn xa** | Không | Có |
| **Tự thủ / Bọc lót** | Không | Có, dùng để xác định sức thủ |
| **Tăng viện** | Không | Có, cộng sức thủ cho quân được bọc lót |
| **Kiên cố** | Không | Có, cộng sức thủ theo mục 6.1 |

**Nguyên tắc:** chỉ Cận chiến mới có thể kích hoạt Giao tranh trên cạnh. Đột kích và Bắn xa không tham gia so sức trên cạnh; cả ba hành động tấn công đều được tính tại Giao tranh trên ô. Các hành động phòng thủ chỉ ảnh hưởng sức thủ tại ô.

### 4.3. Công thức sức mạnh

- **Sức công sơ bộ vào ô đích** = tổng số quân của mỗi phe có lệnh **Tiến công hợp lệ mang tính tấn công** nhắm vào ô theo snapshot đầu vòng (Cận chiến, Đột kích hoặc Bắn xa; mỗi quân đóng góp `1`). **Lệnh Nối đuôi** (Cận chiến/Đột kích nhắm ô đang có quân cùng phe ở snapshot đầu vòng) không cộng sức công, không giao tranh với quân mình và chỉ tạo ứng viên di chuyển theo Domino nếu quân phía trước rời ô thành công. Đây là số liệu đầu vào cố định; riêng Giao tranh trên cạnh chỉ lấy phần Cận chiến theo quy tắc tại mục 4.4 #5.
- **Điều chỉnh sau Giao tranh trên cạnh (Phương án A):** quân Cận chiến trực tiếp bị `Dội` ở Giao tranh trên cạnh **mất toàn bộ đóng góp sức công tại ô đích** của lệnh đó. Các lệnh Cận chiến khác chưa bị `Dội`, cùng mọi lệnh Đột kích/Bắn xa hợp lệ, vẫn đóng góp bình thường tại ô đích. Không tính lại theo thứ tự duyệt; chỉ loại đúng các lệnh đã bị đánh dấu `Dội` ở bước cạnh.
- **Sức công dùng tại Giao tranh trên ô** = sức công sơ bộ trừ đóng góp của các quân đã bị `Dội` ở Giao tranh trên cạnh; sau đó dùng nhất quán trong quá trình phân xử toàn cục.
- **Sức thủ của quân đứng lại tại ô (v8.0):** bắt đầu từ **`0`** + **`1` tự thân** (chỉ khi quân có lệnh Phòng thủ hiệu lực: `SELF_DEFEND`, hoặc `SUPPORT`/`REINFORCE` bị cắt quay về tự thủ) + số quân bọc lót hợp lệ cho quân đó + `1` (nếu là Thủ đô vẫn thuộc chủ gốc và quân đang đứng là quân chủ gốc) + `1` (nếu quân đó chọn Phòng thủ và gắn Ấn Cổ Loa; bọc lót gắn Ấn thì cộng thêm `+1` cho quân được bọc lót).
- **Thủ đô quê nhà đang trống nhưng vẫn thuộc chủ gốc:** sức thủ nền của ô là `1` từ nội tại Thủ đô (`0` quân + `1` công sự). Nếu quân chủ gốc tiến vào Thủ đô trống trong cùng vòng bị tấn công, quân đó được xem là quân phòng thủ của ô trong lần phân xử này và có sức thủ `2` (`1` quân + `1` công sự). Nếu Thủ đô đã thuộc quyền kiểm soát của phe khác ở đầu vòng, chủ gốc không được hưởng bonus khi đang tìm cách chiếm lại.
- Quân **`IDLE`** (không lập lệnh) có **`0 Thủ`** (+ `1` nếu đứng tại Thủ đô vẫn thuộc chủ gốc), không hưởng bọc lót/Ấn Cổ Loa. Quân có lệnh Tiến công di chuyển (`MELEE` hoặc `RAID`) bị đánh úp/bật về có **`0 Thủ`** (+ `1` nếu đứng tại Thủ đô vẫn thuộc chủ gốc), **không** hưởng bọc lót và Ấn Cổ Loa. Quân dùng Bắn xa (`CROSSBOW`) đứng yên có tự thân **`0 Thủ`**, nhưng vẫn có thể nhận Bọc lót/Tăng viện từ quân khác nếu đủ điều kiện; bản thân quân Bắn xa không thể gắn Ấn Cổ Loa trong cùng vòng vì Nỏ Thần + Phòng thủ là cặp không hợp lệ.

### 4.4. Ca biên đã chốt

| # | Tình huống | Luật chốt |
| --- | --- | --- |
| 1 | **Chủ quyền tỉnh thường** | Không tồn tại. Mọi tỉnh thường đều không thuộc sở hữu ai. |
| 2 | **Nhiều quân cùng phe cùng Tiến công vào một ô** | Mọi lệnh Tiến công hợp lệ mang tính tấn công của phe đó (Cận chiến, Đột kích, Bắn xa; không gồm lệnh Nối đuôi vào quân mình) đều cộng vào tổng sức công. Nếu phe thắng được quyền chiếm ô và có nhiều quân Cận chiến/Đột kích đủ điều kiện tiến vào, chọn quân có **`orderIndex` nhỏ nhất trong nhóm còn đủ điều kiện sau khi xử lý giao tranh**. Không chuyển các quân có `orderIndex` lớn hơn thành `Dội` chỉ vì có quân đặt trước; nếu quân ưu tiên trước đã bị tiêu diệt hoặc không còn đủ điều kiện tiến vào thì xét quân tiếp theo. Chỉ một quân được vào ô; các quân còn lại giữ nguyên vị trí. Nếu chính ô đích không được giải phóng hoặc chuỗi Domino bị chặn thì không quân nào trong nhóm được vào ô. |
| 3 | **Mục tiêu rời đi / Tranh chấp ô trống / Áp đảo ô trống / Bắn xa đón lõng** | • Địch rời ô thành công: quân Cận chiến hoặc Đột kích của phe thắng trở thành ứng viên vào ô trống.<br>• Địch rời ô nhưng bị Dội về: địch vẫn đứng đó và bị đánh với `0 Thủ` (`+1` nếu là Thủ đô vẫn thuộc chủ gốc).<br>• Nhiều phe cùng Tiến công vào ô trống (kể cả Đột kích và Bắn xa): so tổng sức công từng phe. Nếu có phe cao nhất duy nhất, phe đó thắng và **quân tiên phong** (`#1`, `orderIndex` nhỏ nhất, đồng hạng `compareAscii(origin)`) dạng `MELEE`/`RAID` của mọi phe thua bị **`DESTROYED`**. Nếu hòa sức công cao nhất (`1v1`, `2v2`, `1v1v1`), **quân tiên phong** (`#1`, `MELEE`/`RAID`) của tất cả các phe đồng hạng đều bị **`DESTROYED`**; không phe nào chiếm được ô. Các quân hỗ trợ phía sau chỉ `BOUNCED_TILE`. **Nỏ Thần (Phương án 1):** quân bắn xa không bị triệt tiêu ngược; khi hòa `1 Nỏ` vs `1 Cận chiến`, quân Cận chiến bị `DESTROYED`, phe Nỏ mất 1 Bảo vật, quân Nỏ vẫn sống và ô vẫn trống. Nếu phe thắng **chỉ có Bắn xa** (đón lõng) thì ô vẫn trống và không có quân chiếm ô. Bắn xa không được nhắm ô đang có quân cùng phe ở snapshot đầu vòng. |
| 4 | **Nối đuôi (Train) & Không tự bắn đồng đội** | Tiến công vào ô đang có quân mình ở snapshot đầu vòng luôn là **Nối đuôi**, không bao giờ gây giao tranh với quân mình và không cộng sức công vào ô đó. Lệnh này chỉ tạo ứng viên di chuyển theo chuỗi Domino. Quân phía sau chỉ vào được ô nếu quân phía trước **rời ô thành công**; nếu quân phía trước bị Dội, đứng lại hoặc **bị tiêu diệt bởi Bắn xa tại chỗ** (không tính là rời đi thành công), quân phía sau bị chặn/Dội về. Nối đuôi không cộng sức thủ cho quân phía trước. |
| 5 | **Giao tranh trên cạnh, Đổi chỗ & Xoay vòng** | • **Chỉ Cận chiến mới kích hoạt Giao tranh trên cạnh:** cần có hai quân khác phe đứng ở hai ô kề nhau qua cạnh `land` và cùng ra lệnh Cận chiến đi ngược chiều vào ô xuất phát của nhau. Khi đã được kích hoạt, sức công mỗi bên là tổng mọi lệnh **Cận chiến hợp lệ của chính phe đó** nhắm vào ô xuất phát của đối phương; tính cả Cận chiến hỗ trợ từ hướng khác, không tính Đột kích, Bắn xa hoặc phe thứ ba. Hai tổng được chốt đồng thời từ tập lệnh hợp lệ sau Ngắt, trước khi áp dụng bất kỳ kết quả Dội cạnh nào; không tính lại hoặc hồi tố theo thứ tự duyệt, kể cả khi một quân hỗ trợ bị Dội trong một cặp cạnh khác. Nếu bằng nhau, cả hai quân Cận chiến trực tiếp đối đầu bị `DESTROYED` (và không đóng góp sức công tại ô đích); nếu chênh nhau, quân trực tiếp thuộc phe yếu bị `Dội` về ô cũ (0 Thủ, hoặc 1 Thủ nếu là Thủ đô còn thuộc chủ gốc), quân trực tiếp thuộc phe mạnh tiếp tục tiến. Các Cận chiến hỗ trợ không phải hai quân trực tiếp đối đầu không tự động bị `Dội` chỉ vì phép so sức trên cạnh; chúng tiếp tục được xét tại ô đích, trừ khi có kết quả độc lập khác khiến chúng `Dội`.<br>• **Cận chiến trực tiếp bị `Dội` trên cạnh mất đóng góp sức công tại ô đích** theo Phương án A ở mục 4.3. Các tổng sức công cạnh đã được chốt đồng thời trước khi áp dụng Dội cạnh; vì vậy một Cận chiến hỗ trợ vẫn có thể đã đóng góp vào phép so sức trên cạnh khác dù quân đó bị Dội ở cặp cạnh riêng. Khi sang Giao tranh trên ô, mọi Cận chiến đã bị Dội trên cạnh bị loại khỏi sức công tại ô đích của chính lệnh đó; các Cận chiến hỗ trợ chưa bị Dội cùng Đột kích/Bắn xa vẫn được xét.<br>• **Không có cặp Cận chiến đi ngược chiều thì không có Giao tranh trên cạnh.** Ví dụ Cận chiến đối đầu Đột kích hoặc Bắn xa chỉ được giải quyết tại các ô đích.<br>• **Đổi chỗ cùng phe (`1 ↔ 2`) & Xoay vòng ($\ge 3$ quân `1 → 2 → 3 → 1`):** Không có luật cấm riêng — là kết quả của điều quân đồng thời. Nếu mọi quân trong cặp/vòng đều hợp lệ và không quân nào bị chặn hoặc bị tiêu diệt tại ô đích, toàn bộ cùng di chuyển đồng thời. |
| 6 | **Bọc lót gắn với quân, không gắn với ô** | Bonus chỉ áp lên quân đứng ở ô đó từ đầu vòng và **vẫn ở lại ô**. Nếu quân đó bỏ đi và quân khác (kể cả địch) vào ô, bonus **không** áp lên quân mới. Áp dụng cho cả Bọc lót thường và Tăng viện. |
| 7 | **Ngắt (Cut)** | • **Luật 1 câu, không ngoại lệ:** Mọi lệnh **Tiến công** (Cận chiến tầm 1, Đột kích, Bắn xa) đều **không bao giờ bị Ngắt** và đều **gây Ngắt** lên mọi lệnh **Bọc lót** (Bọc lót thường và Tăng viện).<br>• Quân đang **Bọc lót thường** hoặc **Tăng viện** mà ô đứng bị **bất kỳ lệnh Tiến công hợp lệ nào của phe khác** nhắm vào (kể cả thất bại) thì bị Ngắt: hủy phần `+1` thủ cho mục tiêu, quân quay về **Tự thủ**.<br>• Quân chọn **Tự thủ** từ đầu không bị Ngắt, đứng yên nhận đòn với đủ sức thủ. |
| 8 | **Hình học tầm 2 & Thời điểm xét ô đệm** | **Nỏ Thần:** nhắm ô cách 1 hoặc 2 cạnh ngắn nhất (`land` hoặc `river`), bỏ qua quân ở ô đệm; chỉ nhắm ô có quân địch hoặc ô trống ở snapshot đầu vòng. **Ngựa Sắt:** mục tiêu phải có khoảng cách đường đi ngắn nhất đúng **2 cạnh `land`** trong đồ thị chỉ gồm cạnh đất (dùng cho Đột kích và Tăng viện); không qua sông và không nhận mục tiêu có đường `land` ngắn hơn. Phải tồn tại ít nhất một đường đi ngắn nhất dài 2 cạnh có ô đệm trống hoặc có quân mình ở snapshot đầu vòng; nếu mọi ô đệm trên các đường ngắn nhất đều có quân địch thì mục tiêu không hợp lệ. Không xét va chạm giữa đường ở ô đệm. |
| 9 | **Thủ đô bị chiếm & Bảo vật khi thất bại** | • Người chiếm Thủ đô không hưởng `+1` thủ; chủ gốc chiếm lại thì hưởng lại.<br>• **Bảo vật luôn tiêu hao** ngay khi kích hoạt (kể cả hòa, bị dội, bị ngắt). Riêng Ấn Cổ Loa gắn vào bọc lót bị ngắt: quân quay về tự thủ và Ấn vẫn cộng `+1` cho tự thủ của chính nó. |
| 10 | **Đồng hạng khi kết thúc ván** | Nếu nhiều phe cùng đạt/vượt mốc thắng tùy chỉnh trong cùng một lần phân xử, phe có nhiều Thành thị nhất trong nhóm đạt mốc thắng; nếu số Thành thị bằng nhau thì **đồng chiến thắng**. Khi hết giới hạn vòng, áp dụng cùng nguyên tắc: phe có nhiều Thành thị nhất thắng; bằng nhau thì đồng chiến thắng. |
| 11 | **Thủ đô trống và quân chủ gốc quay về** | Nếu Thủ đô vẫn thuộc chủ gốc nhưng trống, ô có sức thủ nền `1` từ nội tại Thủ đô. Đòn công sức `1` bị Dội; sức công cao nhất duy nhất lớn hơn `1` vượt được phòng tuyến trống. Nếu quân chủ gốc tiến vào ô trống đó trong cùng vòng bị tấn công, tính quân đó là quân phòng thủ với sức thủ `2`. Nếu chỉ Bắn xa vượt phòng tuyến thì không có quân vào chiếm và chủ quyền không đổi. Nếu Thủ đô đã thuộc phe khác ở đầu vòng, chủ gốc không nhận bonus trong lần đánh chiếm lại đó. |

### 4.5. Sinh quân & Giải tán quân (gộp trong Pha 1, áp dụng trước giao tranh)

- **Sinh quân** (`getPendingBuildDelta > 0`: ở `CLASSIC_CITY_LINKED` khi số quân < số Thành thị; ở `ELITE_CAP` khi số quân < `eliteUnitCap`, tối đa `1` quân/vòng):
  - **Vị trí hợp lệ (mặc định):** Chỉ được đặt quân mới vào **3 Thành thị quê nhà** (3 Thành thị khởi đầu của chính sứ quân đó) với đủ 2 điều kiện: vẫn đang thuộc quyền kiểm soát của mình và **đang trống quân**. *(Có thể đổi sang `Mọi Thành thị trống` trong `MatchConfig`).*
  - **Kẹt thành / mất quê nhà:** Nếu cả 3 Thành thị quê nhà đều đang có quân đứng hoặc bị địch chiếm mất, vòng đó **không sinh được quân** — người chơi buộc phải điều quân rời khỏi Thành thị quê nhà (hoặc chiếm lại) để tạo ô trống. Suất thiếu hụt tự động tính lại ở các vòng sau.
  - **Giữ thành 1 vòng (chống spawn-rush):** Quân mới sinh ra ngay trước giao tranh mặc định `SELF_DEFEND` đứng giữ thành trong vòng vừa sinh, không thực hiện lệnh tiến công/di chuyển ngay trong vòng đó (đi lệnh được từ vòng sau).
  - **Sinh quân tự động khi chưa chọn đủ:** ưu tiên đặt vào **Thủ đô** (nếu còn giữ và đang trống), kế tiếp các **Thành thị quê nhà trống gần quân địch nhất** (hoặc mọi Thành thị trống nếu bật `ALL_EMPTY_CITIES` trong `MatchConfig`); đồng hạng chọn theo thứ tự ID tỉnh xác định (`compareAscii`).
- **Giải tán quân** (chỉ ở `CLASSIC_CITY_LINKED` khi số quân > số Thành thị): người chơi chọn quân thừa để xóa ngay trong Pha 1 (các lệnh nháp của quân bị đánh dấu giải tán sẽ bị gỡ bỏ).
  - **Giải tán quân tự động khi chưa chọn đủ:** xóa quân đang đứng **xa Thành thị của chính nước đó nhất** (theo BFS `land`); đồng hạng chọn theo thứ tự ID tỉnh xác định (`compareAscii`).

---

## 5. Thuật toán giải quyết lệnh (Adjudicator)

**Đầu vào:** bản chụp bất biến trạng thái đầu vòng (`GameState`), danh sách lệnh đã khóa (`Order[]` giữ đúng thứ tự đặt lệnh của từng phe). **Đầu ra:** trạng thái mới + nhật ký sự kiện (cho Replay). Thuật toán chạy ở Server, dùng chung `validatePath` và `computeStrength`.

1. **Xác thực.** Kiểm tra mọi lệnh theo `validatePath` (bao gồm khoảng cách ngắn nhất đúng 2 cạnh `land` và điều kiện ô đệm của Ngựa Sắt theo **trạng thái đầu vòng**; Bắn xa không được nhắm ô có quân cùng phe ở snapshot đầu vòng). Lệnh không hợp lệ bị thay bằng Tự thủ. Mọi Bảo vật đã gắn hợp lệ được đánh dấu tiêu hao.
2. **Ngắt (chạy 1 lượt duy nhất, không ngoại lệ).** Với mỗi quân đang **Bọc lót thường** hoặc **Tăng viện**, kiểm tra có **bất kỳ lệnh Tiến công hợp lệ nào** (Cận chiến, Đột kích hoặc Bắn xa) của phe khác nhắm vào ô nó đang đứng không. Nếu có: hủy lệnh bọc lót, quân quay về Tự thủ. Mọi lệnh Tiến công đều không bị Ngắt.
3. **Tính sức sơ bộ.** Từ snapshot đầu vòng sau khi áp dụng Ngắt, tính sức công sơ bộ vào từng ô và sức thủ tại các ô có quân đứng lại. Các giá trị sơ bộ không thay đổi theo thứ tự duyệt; sau Bước 4 chỉ loại đóng góp của quân Cận chiến đã bị `Dội` trên cạnh theo Phương án A.
4. **Giao tranh trên cạnh (chạy một lần, trước phân xử toàn cục trên ô).**
   - Chỉ xét cặp hai quân khác phe đứng ở hai ô kề nhau qua cạnh `land`, khi cả hai cùng có lệnh **Cận chiến** đi ngược chiều vào ô xuất phát của nhau.
   - Với cặp đó, **tính một lần và đồng thời** sức công cạnh của phe A là tổng mọi lệnh **Cận chiến hợp lệ của phe A** nhắm vào ô xuất phát của quân B; sức công của phe B là tổng mọi lệnh **Cận chiến hợp lệ của phe B** nhắm vào ô xuất phát của quân A. Tổng sức công cạnh được chốt từ tập lệnh hợp lệ sau Ngắt và trước khi áp dụng bất kỳ kết quả `Dội` trên cạnh nào; không tính lại theo thứ tự duyệt hoặc hồi tố nếu một quân hỗ trợ bị Dội ở cặp cạnh khác. Có tính Cận chiến hỗ trợ từ hướng khác; không tính Đột kích, Bắn xa hoặc phe thứ ba.
   - Nếu hai tổng bằng nhau (`strA === strB`), **cả hai quân Cận chiến trực tiếp đối đầu bị `DESTROYED`** (và không đóng góp sức công tại ô đích ở Bước 5). Nếu chênh nhau, quân trực tiếp thuộc phe yếu chuyển sang `Dội` (mất đóng góp sức công tại ô đích ở Bước 5 và đứng ở ô xuất phát với `0 Thủ`, hoặc `1 Thủ` nếu là Thủ đô chủ gốc); quân trực tiếp thuộc phe mạnh tiếp tục `Đang tiến`. Các quân Cận chiến hỗ trợ không phải hai quân trực tiếp đối đầu không tự động bị `Dội` hoặc `DESTROYED` chỉ vì kết quả so sức trên cạnh.
   - Mọi quân Cận chiến trực tiếp bị `Dội` ở bước này mất đóng góp sức công tại ô đích ở Bước 5. Các đòn Đột kích/Bắn xa và Cận chiến hỗ trợ chưa bị `Dội` vẫn được xét tại ô đích.
5. **Phân xử toàn cục trên ô + `orderIndex` + Domino (vòng lặp đồng bộ đến khi ổn định).** Đây **không phải** các bước chạy tuần tự từng ô. Mỗi vòng lặp phải đọc cùng một snapshot phân xử hiện tại, tính kết quả cho **toàn bộ bản đồ**, rồi mới công bố trạng thái tạm của vòng lặp đó. Không được cập nhật ô X xong mới dùng kết quả đó ngay trong cùng lượt duyệt để giải quyết ô Y.
   - **5a. Tính sức công tại ô:** dùng sức công sơ bộ trừ đóng góp của các quân đã `Dội` ở Bước 4. Chỉ tính lệnh Tiến công mang tính tấn công; lệnh Nối đuôi vào quân mình được theo dõi riêng như ứng viên Domino, không cộng sức công. Mỗi quân tấn công còn hiệu lực đóng góp `1`; không có thứ tự ưu tiên giữa Cận chiến, Đột kích và Bắn xa.
   - **5b. Giao tranh tại từng ô:** nếu có quân đứng lại (gồm quân Tự thủ/Bọc lót, quân bị `Dội`, hoặc quân bị đẩy về từ Bước 4), so tổng sức công tấn công của các phe đối địch với sức thủ của quân đó. Lệnh Nối đuôi của cùng phe không bao giờ bị xem là một đòn đánh vào quân đang đứng ở ô. Phe có sức công cao nhất duy nhất và lớn hơn sức thủ thắng; nếu không có phe thắng duy nhất vượt sức thủ thì các ứng viên tấn công không chiếm được ô và bị `Dội`. Nếu ô trống, so tổng sức công giữa các phe; phe cao nhất duy nhất thắng. Nếu chỉ Bắn xa thắng ô trống hoặc thắng một ô không có quân để chiếm, ô vẫn không có quân và quyền sở hữu Thành thị không đổi.
   - **5c. Thủ đô trống:** nếu ô là Thủ đô vẫn thuộc chủ gốc ở snapshot đầu vòng và không có quân đứng lại, sức thủ nền của ô là `1`. Một đòn công sức `1` bị Dội; sức công cao nhất duy nhất lớn hơn `1` vượt được phòng tuyến trống. Nếu quân chủ gốc đồng thời tiến vào Thủ đô trống đó, xem quân này là quân phòng thủ với sức thủ `2`. Thủ đô đã thuộc phe khác ở đầu vòng không cấp bonus cho chủ gốc trong lần đánh chiếm lại.
   - **5d. Chọn ứng viên theo `orderIndex`:** tại mỗi ô, trong các quân Cận chiến/Đột kích của cùng phe đã thắng và còn sống, còn đủ điều kiện tiến vào, chọn ứng viên có `orderIndex` nhỏ nhất. Lựa chọn chỉ là **tạm thời trong vòng lặp**; nếu ứng viên đó bị tiêu diệt, bị Dội độc lập hoặc không thể rời ô xuất phát do Domino, phải tính lại và đôn ứng viên tiếp theo còn đủ điều kiện. Không loại ứng viên sau trước khi kết quả toàn cục ổn định. Mỗi ô tối đa một quân tiến vào.
   - **5e. Domino và chu trình di chuyển:** xây dựng quan hệ phụ thuộc giữa quân tiến vào ô đang có quân cùng phe và quân phải rời ô đó. Quân phía sau chỉ đi nếu quân phía trước rời ô thành công. Chuỗi và vòng xoay (đổi chỗ `1 ↔ 2`, vòng xoay từ 3 quân trở lên) được xét đồng thời trên toàn bàn. Nếu một mắt xích không rời được ô, mọi quân phụ thuộc phía sau bị chặn; nếu mọi mắt xích của một chu trình đều đủ điều kiện rời ô và không bị thua giao tranh, chu trình di chuyển thành công đồng thời.
   - **5f. Lặp và chốt:** sau mỗi vòng lặp, cập nhật đồng thời trạng thái tạm về quân còn ứng viên, quân bị `Dội`, quân bị `Tiêu diệt`, ô được giải phóng và lựa chọn `orderIndex`. Lặp lại cho đến khi không còn thay đổi ở bất kỳ ô, quân, ứng viên hoặc quan hệ Domino nào. Chỉ khi đó mới chốt danh sách quân bị tiêu diệt và quân được di chuyển. Không dùng thứ tự duyệt để phá hòa; các trường hợp đồng hạng phải theo quy tắc hòa đã nêu.
   - **5g. Triệt tiêu tiên phong `Công = Công` / `Công > Công` (sau khi vòng lặp hội tụ):** với mọi ô có ≥ 2 phe tấn công hợp lệ (không bị `bouncedEdge` / `edgeMutualDestroyed`), dù ô trống hay có quân:
     - Nếu hòa Công cao nhất (`tiedTopWarlords.length >= 2`, `maxAtk > 0`): tiêu diệt quân tiên phong (`#1`, `orderIndex` nhỏ nhất, đồng hạng `compareAscii(origin)`) dạng `MELEE`/`RAID` của tất cả các phe trong `tiedTopWarlords`; không phe nào chiếm được ô (quân đứng thủ nếu có vẫn sống). Phe chỉ có `MAGIC_CROSSBOW` không có quân di chuyển nên không mất quân nhưng vẫn tiêu hao Bảo vật; phe có `MELEE`/`RAID` vẫn bị tiêu diệt tiên phong (Phương án 1).
     - Nếu có 1 phe Công thắng độc nhất (`topWinner !== null`): tiêu diệt quân tiên phong (`#1`) dạng `MELEE`/`RAID` của mọi phe Công thua (`loserWl !== topWinner`). Quân bắn `MAGIC_CROSSBOW` đứng từ xa không bị triệt tiêu ngược.
6. **Cập nhật (1 lần duy nhất).** Xóa quân `Tiêu diệt`; di chuyển toàn bộ quân còn đủ điều kiện vào ô đích; cập nhật chủ quyền Thành thị (chỉ đổi chủ khi quân phe khác đứng lại; giữ nguyên chủ cũ nếu bỏ trống); phát Bảo vật (mục 6); cập nhật bộ đếm vòng không đổi chủ Thành thị; kiểm tra điều kiện kết thúc ván (mục 7) và người bị loại.

**Yêu cầu tính xác định:** Engine phải cho cùng một kết quả với cùng `GameState` và `Order[]`, không phụ thuộc thứ tự duyệt quân/ô trong code. `orderIndex` chỉ chọn quân đại diện tiến vào một ô sau khi xét sống còn và điều kiện Domino; không phải thứ tự ưu tiên đánh. Engine Specification phải chứng minh vòng lặp toàn cục kết thúc và cho đúng một kết quả; GDD này khóa hành vi luật nhưng chưa thay thế chứng minh thuật toán/độ phức tạp triển khai.

### 5.1. Bộ test tối thiểu (40 ca)

1. Domino nối đuôi thành công.
2. Domino bị chặn khi quân phía trước Dội.
3. Domino khi quân phía trước bị Bắn xa tiêu diệt tại chỗ.
4. Hai quân cùng phe đổi chỗ `1 ↔ 2` thành công.
5. Vòng xoay ba quân `1 → 2 → 3 → 1` thành công.
6. Vòng xoay bị chặn khi có quân ngoài đánh làm một quân trong vòng Dội.
7. Hai quân Cận chiến khác phe đi ngược chiều trên cùng cạnh, sức bằng nhau (`1v1`): cả hai `DESTROYED` (v8.0).
8. Giao tranh trên cạnh: sức Cận chiến hai phe chênh nhau, quân yếu Dội và quân mạnh tiếp tục.
9. Giao tranh trên cạnh tại Thủ đô chủ gốc: quân yếu Dội về với sức thủ `1` ở bước giao tranh trên ô (v8.0: `ATTACK` có `0` tự thủ + `1` Thủ đô).
10. Cận chiến đối đầu Đột kích: không kích hoạt Giao tranh trên cạnh; chỉ giải quyết tại ô đích.
11. Cận chiến đối đầu Bắn xa: không kích hoạt Giao tranh trên cạnh; Bắn xa chỉ được tính tại ô đích.
12. Bắn xa không làm thay đổi kết quả so sức trên cạnh nhưng vẫn đóng góp sức công tại ô đích.
13. Hợp kích Cận chiến + Bắn xa tại một ô.
14. Hai quân cùng phe đánh một ô; `orderIndex` chọn quân vào ô trong nhóm còn đủ điều kiện.
15. Quân có `orderIndex` nhỏ nhất bị tiêu diệt; quân tiếp theo đủ điều kiện được đôn lên.
16. Hai quân cùng phe tiến vào ô trống; chỉ một quân vào theo `orderIndex`.
17. Chỉ Bắn xa thắng ô có địch; quân phòng thủ bị tiêu diệt, ô thành ô trống.
18. Bắn xa đón lõng ô trống; quân tiến vào (`MELEE`/`RAID`) của phe thua bị **Áp đảo ô trống** (`DESTROYED` quân tiên phong theo `orderIndex`, không có quân Bắn xa chiếm ô).
19. Tranh chấp ô giữa ba phe (nhánh thắng duy nhất `2 vs 1 vs 1` tiêu diệt quân tiên phong của 2 phe thua; nhánh hòa `1 vs 1 vs 1` tiêu diệt quân tiên phong của cả 3 phe theo v8.0).
20. Mục tiêu rời đi thành công.
21. Mục tiêu định rời đi nhưng bị Dội.
22. Ngắt Bọc lót thường bởi Cận chiến.
23. Ngắt Tăng viện bởi Bắn xa.
24. Bắn xa không bị Cận chiến ngắt.
25. Quân được bọc lót rời ô; bonus không chuyển sang quân vào thay.
26. Thủ đô có quân chủ gốc, bị phe khác chiếm và chủ gốc chiếm lại.
27. Ấn Cổ Loa gắn Bọc lót bị Ngắt; quân quay về Tự thủ và vẫn nhận `+1` cho chính nó.
28. Cận chiến trực tiếp bị Dội trên cạnh không còn đóng góp sức công tại ô đích (Phương án A).
29. Cận chiến hỗ trợ cùng phe từ hướng khác được tính vào tổng sức công trên cạnh; Đột kích/Bắn xa và phe thứ ba không được tính.
30. Thủ đô quê nhà trống, vẫn thuộc chủ gốc: một đòn công sức `1` bị Dội bởi sức thủ nền `1`.
31. Thủ đô quê nhà trống: sức công cao nhất duy nhất `2` vượt phòng tuyến `1`; nếu chỉ Bắn xa tấn công thì không đổi chủ/không chiếm ô.
32. Quân chủ gốc tiến vào Thủ đô quê nhà đang trống và bị tấn công cùng vòng: sức thủ của quân là `2`.
33. Thủ đô đã thuộc phe khác ở đầu vòng: chủ gốc không được bonus `+1` trong lần đánh chiếm lại.
34. Ba Thành thị quê nhà của mỗi phe khởi tạo `relicClaimed = true`; không phát Bảo vật đầu ván và không thể farm bằng cách đi ra rồi quay lại.
35. Phụ thuộc liên ô: thay đổi `orderIndex` của hai quân B tấn công cùng ô X làm thay đổi việc quân B1 rời T, từ đó làm thay đổi kết quả Đột kích của A2 vào T; kết quả phải theo lựa chọn `orderIndex` và ổn định toàn cục.
36. Đột kích trên đồ thị tam giác không được nhắm ô có đường `land` ngắn nhất chỉ 1 cạnh, dù tồn tại đường vòng dài 2 cạnh.
37. Tăng viện cũng yêu cầu khoảng cách đường đi ngắn nhất đúng 2 cạnh `land` và ô đệm hợp lệ theo snapshot đầu vòng.
38. Bắn xa nhắm ô đang có quân cùng phe ở snapshot đầu vòng bị `validatePath` từ chối.
39. Mốc thắng tùy chỉnh chấp nhận `4` đến tổng Thành thị; từ chối `1–3` và giá trị vượt tổng Thành thị.
40. AFK tự đầu hàng làm Thành thị thành vô chủ không reset bộ đếm bế tắc; chỉ một phe còn sống thực sự nhận quyền kiểm soát Thành thị mới reset bộ đếm.

Ngoài 40 ca trên, cần kiểm tra: Bảo vật rơi động được thả **cuối Pha 2** các vòng `1, 3, 5, ...` (hoặc cuối mọi vòng theo cấu hình); điều kiện ô đệm Đột kích/Tăng viện (trống, quân mình, quân địch ở đầu vòng); cặp Bảo vật không hợp lệ (`Ấn Cổ Loa + Tiến công`, `Nỏ Thần + Phòng thủ`); sinh quân bị kẹt; túi Bảo vật đầy tại Thành thị và nhiều phe đồng thời đạt mốc thắng tùy chỉnh.


---

## 6. Hệ thống Bảo vật Huyền sử (Module mở rộng)

### 6.1. Ma trận 2 Hành động × 3 Bảo vật (4 cặp hợp lệ)

Mỗi quân gắn tối đa `1` Bảo vật mỗi lượt; có thể kích hoạt nhiều Bảo vật cùng lượt nếu gắn lên **các quân khác nhau**. Cặp không hợp lệ bị `validatePath` từ chối và UI làm mờ món đó.

| Bảo vật | Tiến công (Công) | Phòng thủ (Thủ) |
| --- | --- | --- |
| **Ngựa Sắt** *(cơ động)* | **Đột kích** | **Tăng viện** |
| **Nỏ Thần** *(hỏa lực)* | **Bắn xa** | *Không hợp lệ* |
| **Ấn Cổ Loa** *(sức thủ)* | *Không hợp lệ* | **Kiên cố** |

| Cặp | Hiệu ứng | Luật Ngắt & Vai trò |
| --- | --- | --- |
| **Ngựa Sắt + Tiến công: Đột kích** | Tiến hoặc đánh ô có khoảng cách đường đi ngắn nhất đúng **2 cạnh `land`**; phải tồn tại ít nhất một đường ngắn nhất có ô đệm trống hoặc có quân mình ở đầu vòng (nếu mọi đường ngắn nhất đều có quân địch ở ô đệm thì bị chặn); không qua sông. Ô kề qua `land` hoặc có đường `land` ngắn hơn không phải mục tiêu Đột kích. Thắng hoặc ô trống thì tiến vào ô. **Không tạo và không tham gia Giao tranh trên cạnh; chỉ được xét tại ô đích.** | **Không bị Ngắt; gây Ngắt** lên mọi Bọc lót tại ô đích. Dùng để đua chiếm Thành thị trống, nhặt Bảo vật rơi, hoặc đánh úp từ xa chiếm luôn ô. |
| **Ngựa Sắt + Phòng thủ: Tăng viện** | Bọc lót `+1` thủ cho quân ở ô có khoảng cách đường đi ngắn nhất đúng **2 cạnh `land`**; phải tồn tại ít nhất một đường ngắn nhất có ô đệm trống hoặc có quân mình theo snapshot đầu vòng; không qua sông; quân đứng yên. | **Bị Ngắt** nếu ô đứng bị bất kỳ lệnh Tiến công nào của phe khác nhắm vào (quay về tự thủ). Dùng để chi viện giữ thành từ tuyến sau mà không bỏ trống hậu phương. |
| **Nỏ Thần + Tiến công: Bắn xa** | Đứng yên, đóng góp **sức công cơ bản `1`** của chính đạo quân đó vào ô có **tổng chi phí tối đa `2` điểm theo trọng số cạnh (`directLand = 1`, `bridge = 2`, `river = 2`)**, bỏ qua quân ở ô đệm. Trên đất liền bắn xa tối đa 2 tỉnh liền thổ; qua sông hoặc qua cầu tốn trọn 2 điểm nên chỉ chạm đúng tỉnh sát bờ bên kia. Chỉ nhắm ô có quân địch hoặc ô trống theo snapshot đầu vòng; **không nhắm ô đang có quân cùng phe**. **Không tạo và không tham gia Giao tranh trên cạnh; chỉ được xét tại ô mục tiêu.** | **Không bị Ngắt; gây Ngắt** lên mọi Bọc lót tại ô đích. Dùng để hợp kích `2 vs 1` từ tuyến sau và bắn áp chế phá bọc lót xuyên sông. |
| **Ấn Cổ Loa + Phòng thủ: Kiên cố** | Cộng `+1` sức thủ khi quân Phòng thủ (tự thủ: cho chính nó; bọc lót: cho quân được bọc lót). Cộng dồn với Thủ đô thành tổng `3`. | Nếu đang bọc lót và bị Ngắt, quân quay về tự thủ và Ấn vẫn cộng `+1` cho chính nó. Dùng để giữ Thành thị sống còn và cứu nguy trước các pha hợp kích. |

**Quy tắc Ngắt & Khắc chế:**

- **Ngắt (1 lượt, không ngoại lệ):** Mọi lệnh **Tiến công** (Cận chiến, Đột kích, Bắn xa) đều không bao giờ bị Ngắt và đều Ngắt được mọi lệnh **Bọc lót** (Bọc lót thường & Tăng viện).
- **Khắc chế:** Bọc lót và Tăng viện bị phá bằng bất kỳ đòn Tiến công nghi binh hoặc bắn áp chế nào vào ô đứng; Nỏ Thần bị khắc chế bằng Ấn Cổ Loa, bọc lót từ hướng khác hoặc tiêu diệt trực tiếp quân cầm Nỏ; cả 3 Bảo vật đều dùng 1 lần và túi hữu hạn nên không thể cố thủ hay đột kích mãi.

### 6.2. Cơ chế rơi 2 tầng

- **Khởi tạo `relicClaimed`:** tại thời điểm bắt đầu ván, cả **3 Thành thị quê nhà của mỗi sứ quân** được đặt `relicClaimed = true`; không phát Bảo vật khởi đầu tại các Thành thị này. Các Thành thị khác chưa từng được nhận Bảo vật khởi tạo `relicClaimed = false`. Trạng thái này giữ nguyên kể cả khi Thành thị quê nhà bị chiếm rồi chủ gốc chiếm lại.
- **Nguồn cố định (Thành thị):** mỗi Thành thị có sẵn tối đa `1` Bảo vật cố định nếu `relicClaimed = false`. Khi một quân **tiến vào và đứng lại thành công** tại Thành thị chưa nhận Bảo vật (`relicClaimed = false`), nếu túi của chủ quân còn chỗ thì nhận ngẫu nhiên 1 trong 3 loại và đặt `relicClaimed = true`. Nếu túi đầy, quân vẫn chiếm/đứng tại Thành thị bình thường nhưng **không nhận Bảo vật**; Bảo vật vẫn ở Thành thị và `relicClaimed = false` để quân có thể nhận ở một lần tiến vào thành công sau khi túi còn chỗ. Quân đã đứng sẵn trên Thành thị không tự động nhặt khi túi được giải phóng; phải có một lần tiến vào thành công mới kích hoạt. *Tùy chọn:* hiện sẵn loại Bảo vật trên Thành thị trước khi nhặt.
- **Nguồn động (theo nhịp vòng):**
  - Mặc định **cứ 2 vòng thả `1` điểm Bảo vật bí ẩn vào cuối Pha 2 của vòng `1, 3, 5, ...`** (không giới hạn vòng); điểm rơi chỉ có thể được tranh nhặt từ Pha 1 của vòng kế tiếp. Chỉnh được thành **thả vào cuối Pha 2 mọi vòng** (khuyến nghị cho bản 12 người) hoặc tắt.
  - Điểm rơi hiện biểu tượng `?` **công khai vị trí**. Quân bước vào (đứng lại thành công) thì quay ngẫu nhiên ra Ngựa Sắt, Nỏ Thần hoặc Ấn Cổ Loa. Nếu túi đầy, quân vẫn đứng nhưng **không nhặt**, điểm rơi giữ nguyên.
  - **Chọn vị trí (Multi-source BFS):** trong các **Tỉnh thường trống** (không phải Thành thị, không có điểm rơi khác), chọn ô **xa các tỉnh đang có quân nhất**; đồng hạng thì ưu tiên ô xa các điểm rơi hiện có.
  - **Tồn tại đến khi có người nhặt** (không tự biến mất). **Trần số điểm rơi cùng lúc trên bản đồ: 3** (chỉnh được); đạt trần thì bỏ qua nhịp rơi đó.
  - **Tự cân bằng bằng chi phí cơ hội:** muốn nhặt đồ ở xa, người chơi phải hy sinh lệnh điều quân ở nơi khác.
- **Túi đồ:** mặc định sức chứa **2 món**, **ẩn** với phe khác để khuyến khích bluff qua chat. Cả hai thuộc tính chỉnh được; chỉnh sau khi playtest.
- **RNG** dùng seed lưu theo ván để replay và kiểm tra.

### 6.3. Kiến trúc cắm rút (3 Plugin Hooks)

1. **`validatePath(unit, actionType, target, modifiers)`:** dùng chung cho Frontend (vẽ chấm nước đi) và Backend (chống gian lận). Tính ô hợp lệ cho **Tiến công** (Cận chiến qua cạnh `land`; Đột kích yêu cầu khoảng cách ngắn nhất đúng 2 cạnh `land` và tồn tại đường ngắn nhất có ô đệm hợp lệ theo snapshot đầu vòng; Bắn xa có tổng chi phí tối đa `2` điểm theo trọng số cạnh `directLand = 1`, `bridge = 2`, `river = 2`, chỉ nhắm ô địch hoặc ô trống ở snapshot đầu vòng) và **Phòng thủ** (chính ô + ô kề có quân; Tăng viện yêu cầu khoảng cách ngắn nhất đúng 2 cạnh `land` và tồn tại đường ngắn nhất có ô đệm hợp lệ). Từ chối các cặp không hợp lệ (`Ấn Cổ Loa + Tiến công`; `Nỏ Thần + Phòng thủ`).
2. **`computeStrength(unit, order, tile, modifiers)`:** tính sức công / thủ theo mục 4.3.
3. **`postResolve(result, gameState)`:** tiêu hủy Bảo vật đã dùng; chỉ quay thưởng tại Thành thị khi quân tiến vào thành công, `relicClaimed = false` và túi còn chỗ; xử lý nhặt điểm rơi; chạy BFS thả điểm rơi đúng nhịp.

Trên các hook này là hàm lõi **`resolveOrders(gameState, orders)`** theo mục 5.

---

## 7. Điều kiện Kết thúc ván đấu & Chống bế tắc

Kiểm tra theo đúng thứ tự ưu tiên sau ở cuối bước giải quyết giao tranh Pha 2:

1. **Chiến thắng chuẩn (xét trước):**
   - Một sứ quân đạt hoặc vượt **mốc Thành thị chiến thắng**: mặc định **quá bán (50% + 1)** = `13 / 17 / 27` cho bản `5 / 7 / 12` người. Tùy chọn: `60%` (làm tròn lên: `15 / 20 / 32`), `Tùy chỉnh` (chủ phòng nhập số nguyên từ **`4` đến tổng số Thành thị** trên bản đồ) hoặc `Diệt sạch`. Giá trị `1–3` không hợp lệ vì mỗi sứ quân khởi đầu đã có 3 Thành thị.
   - Nếu nhiều phe cùng đạt/vượt mốc trong cùng một lần phân xử, chỉ xét các phe đã đạt mốc: phe có nhiều Thành thị nhất thắng; nếu từ hai phe trở lên có số Thành thị bằng nhau ở mức cao nhất thì **đồng chiến thắng**.
   - Hoặc là **sứ quân duy nhất còn sống**.
2. **Hết giới hạn số vòng (chỉ xét nếu không ai đạt mục 1):**
   - Nếu phòng bật `Giới hạn số vòng` và đã hết vòng cuối: phe giữ **nhiều Thành thị nhất** thắng; bằng nhau thì **Đồng chiến thắng**.
3. **Biểu quyết Hòa (Vote Draw) & Tự động Hòa chống bế tắc:**
   - Sứ quân còn sống nào cũng có thể đề xuất Vote Draw trong Pha 1. Bình thường cần **100% sứ quân còn hoạt động** đồng ý (**người AFK từ 2 vòng liên tiếp trở lên bị loại khỏi mẫu số**).
   - **Bộ đếm không đổi chủ Thành thị:** chỉ reset khi một sứ quân còn sống thực sự giành quyền kiểm soát một Thành thị (kể cả Thành thị vô chủ do trước đó bị bỏ hoang). Việc người AFK tự đầu hàng làm các Thành thị của họ chuyển thành vô chủ **không reset** bộ đếm.
   - **Mốc 8 vòng không đổi chủ Thành thị:** hệ thống phát cảnh báo bế tắc và hạ ngưỡng Vote Draw xuống **2/3** số sứ quân còn hoạt động (làm tròn lên).
   - **Mốc 12 vòng liên tiếp không đổi chủ Thành thị:** hệ thống **tự động kết thúc ván với kết quả Hòa bế tắc** (Đồng chiến thắng cho các phe còn trụ lại). Tùy chọn chống bế tắc có thể bật/tắt trong `MatchConfig`.

---

## 8. UX/UI kiểu Cờ Tướng & Hệ thống Chat

### 8.1. Điều quân bằng Chấm nước đi

Hệ thống **không tự đoán kế hoạch**; chỉ hiển thị chính xác các nước đi hợp lệ. Bấm vào một quân sẽ hiện thanh lệnh gọn: `[Tiến công]` • `[Phòng thủ]` • `[Túi Bảo vật (tối đa 1 món)]`.

| Hiển thị | Ý nghĩa | Hành vi |
| --- | --- | --- |
| **Chấm Xanh lá & Chấm Đỏ** *(khi chọn Tiến công)* | • **Chấm Xanh lá:** ô trống hoặc ô có quân mình (nối đuôi).<br>• **Chấm Đỏ:** ô có quân địch. | • Mặc định hiện các ô kề qua cạnh `land`.<br>• Gắn **Ngựa Sắt** (*Đột kích*): chuyển sang các ô có khoảng cách ngắn nhất đúng 2 cạnh `land`; chỉ hiện ô nếu tồn tại ít nhất một đường ngắn nhất có ô đệm trống/quân mình theo snapshot đầu vòng; không hiện ô kề qua `land` hoặc ô có đường `land` ngắn hơn.<br>• Gắn **Nỏ Thần** (*Bắn xa*): mở rộng theo tổng chi phí tối đa `2` điểm (`directLand = 1`, `bridge = 2`, `river = 2`), bỏ qua quân ở ô đệm; chỉ hiện ô địch và ô trống, không hiện ô đang có quân mình.<br>• Khi nhiều quân cùng phe nhắm chung 1 ô, mũi tên quân đặt trước vẽ **nét liền đậm**, quân đặt sau vẽ **nét đứt kèm số thứ tự `1 / 2`**. |
| **Chấm Xanh dương / Khiên** *(khi chọn Phòng thủ)* | Chính ô đang đứng (tự thủ) hoặc ô có quân để bọc lót. | • Mặc định hiện chính ô đứng và ô kề qua cạnh `land` đang có quân.<br>• Gắn **Ngựa Sắt** (*Tăng viện*): mở rộng tới ô có khoảng cách đường đi ngắn nhất đúng 2 cạnh `land`; phải có ít nhất một đường ngắn nhất với ô đệm trống/quân mình theo snapshot đầu vòng.<br>• Gắn **Ấn Cổ Loa** (*Kiên cố*): vòng khiên đổi sang ánh vàng. |

Thanh Túi Bảo vật chỉ bật các món dùng được với lệnh đang chọn (**Ấn Cổ Loa** bị làm mờ khi chọn Tiến công; **Nỏ Thần** bị làm mờ khi chọn Phòng thủ).

**Đồng bộ tuyệt đối Frontend – Backend:** UI vẽ chấm và Server kiểm tra lệnh cùng gọi hàm `validatePath` trong thư mục `shared/`.

### 8.2. Giao tiếp Ngoại giao & Ẩn danh

- **Tách khỏi Engine:** không kiểm duyệt lời hứa, không khóa tay khi phản bội, không gắn mác phản bội.
- **Ẩn danh (mặc định):** chỉ hiện **Tên Sứ quân và Màu cờ**; danh tính thật lộ sau ván. Cần có chính sách **báo cáo và kiểm duyệt** chat.
- **Chat Tổng (Public, overlay kiểu TFT):** mặc định góc trên-trái, kéo thả vị trí (lưu `localStorage`); xuyên thấu chuột (`pointer-events: none`) khi không tương tác; `Enter` nhắn nhanh, `Esc` thu gọn.
- **Chat Kín (Private, Chat Heads kiểu Messenger):** bóng chat góc dưới-phải, tô màu cờ từng sứ quân, chấm đỏ báo tin mới. Hỗ trợ phòng **2 nước (1-1)** và phòng **3 nước** (mỗi tổ hợp 3 nước tối đa 1 phòng); không giới hạn số phiên. Mở song song tối đa **2 khung** (khung thứ 3 thu gọn khung cũ nhất). Thanh tiêu đề tô màu nước đối tác để tránh nhắn nhầm. Giới hạn phòng 3 nước nhằm **tạo ma sát thông tin**, buộc liên minh lớn phải truyền tin qua trung gian và mở ra cơ hội lật kèo, đâm lén.

### 8.3. Tiện ích chiến thuật

- **Chèn nhanh địa danh:** `Shift + Click` vào tỉnh để chèn `[Tên Tỉnh]` vào khung chat đang mở.
- **Replay Layer:** bật/tắt toàn bộ mũi tên lệnh và Bảo vật của vòng vừa qua.

---

## 9. Vận hành & Chống gian lận

- **Server là nguồn sự thật duy nhất.** Client chỉ gửi lệnh; mọi tính toán chạy ở Server. Lưu seed RNG và nhật ký lệnh để replay.
- **Chống AFK:** bật mặc định. Quân của người không ra lệnh = **tự thủ**. Từ **2 vòng liên tiếp** AFK, người đó bị loại khỏi mẫu số Vote Draw và khỏi điều kiện “đủ 100% khóa lệnh”. Từ **ngưỡng cấu hình** (mặc định 4 vòng) sẽ **tự đầu hàng**: quân bị xóa, Thành thị thành vô chủ. Việc bỏ hoang Thành thị do AFK không reset bộ đếm bế tắc; chỉ việc một phe còn sống thực sự nhận quyền kiểm soát Thành thị mới reset.
- **Ngoại lệ chế độ thời gian `Tự do`:** Khi Pha 1 đặt `Tự do`, hệ thống **bắt buộc tắt** tự động đầu hàng AFK; chủ phòng có quyền bấm **Ép qua vòng** nếu có người treo máy.
- **Rời ván / mất kết nối:** cho **tái kết nối** trong thời gian ân hạn; người chủ động rời ván được xử lý như đầu hàng.
- **Người bị loại:** chuyển sang **chế độ Khán giả** (xem bản đồ, chat riêng khán giả); không chat với người còn sống để tránh lộ thông tin (chỉnh được trong `MatchConfig`).
- **Thời gian đàm phán:** 3 phút (bản 7 người) và 5–10 phút (bản 12 người) là điểm khởi đầu; cần playtest và chỉnh qua `MatchConfig`.

---

## 10. `MatchConfig` & Bộ mẫu (Presets)

Toàn bộ tùy chọn gói trong một object `MatchConfig`, lưu cùng trạng thái ván.

| Nhóm | Tùy chọn | Giá trị |
| --- | --- | --- |
| **1. Bản đồ & Phòng** | Cỡ bản đồ; Slot trống; Ẩn danh; Chống AFK; Khán giả bị loại chat | `Nhỏ (5)` / `Vừa (7)` / `Đầy đủ (12)`; `Thành thị vô chủ` *(mặc định)* / `Bot AI` *(sau)*; `Ẩn tên thật` / `Hiện tên bạn bè`; `Bật (2 vòng → loại mẫu số; 4 vòng → tự đầu hàng; tự động tắt khi Pha 1 là Tự do)` / `Tắt`; `Tắt` / `Bật` |
| **2. Thời gian & Thắng thua** | Pha 1; Pha 2; Giới hạn số vòng; Điều kiện thắng; Chống bế tắc & Vote Draw | `90s` / `3p` / `5p` / `10p` / `15p` / `Tự do`; `20s` / `30s` / `45s` / `60s`; `Không giới hạn` *(mặc định)* / `20` / `30` / `40` vòng; `Quá bán (50%+1)` *(mặc định)* / `60%` / `Tùy chỉnh (4 đến tổng Thành thị)` / `Diệt sạch`; `Bật (8 vòng không đổi chủ → hạ Vote Draw 2/3; 12 vòng → tự động Hòa)` *(mặc định)* / `Tắt` |
| **3. Luật lõi & Bảo vật** | Chế độ quân số (`armyMode`); Vị trí sinh quân; Hệ thống Bảo vật; Nhịp rơi động; Trần điểm rơi cùng lúc; Túi đồ (sức chứa • hiển thị); Nội tại Thủ đô `+1`; Hiện sẵn loại Bảo vật ở Thành thị | `ELITE_CAP` *(Tinh binh, `eliteUnitCap: 3 / 4 / 5`, mặc định `4` ở `STANDARD`/`BLITZ`/`GRAND_12`)* / `CLASSIC_CITY_LINKED` *(Theo số Thành, mặc định ở `CLASSIC`)*; `Chỉ 3 Thành thị quê nhà` *(mặc định)* / `Mọi Thành thị trống`; `Đầy đủ` / `Chỉ Thành thị` / `Tắt (Cổ điển)`; `Mỗi 2 vòng` *(mặc định)* / `Mỗi vòng` / `Tắt`; `1 / 2 / 3` *(mặc định 3)*; `1 / 2 / 3 món` *(mặc định 2)* • `Ẩn` / `Công khai`; `Bật` / `Tắt`; `Tắt` *(mặc định)* / `Bật` |
| **4. Ngoại giao** | Chat Kín; Chat Tổng | `Bật (nhóm 2–3)` / `Chỉ 1-1` / `Tắt`; `Bật` / `Tắt` *(chế độ Câm: nhìn cờ đoán ý)* |

### Bốn Preset chọn nhanh

- **Chuẩn Cờ Ngoại Giao (mặc định):** Bản đồ Vừa (7) • Pha 1 `3p` / Pha 2 `30s` • Tinh binh (tối đa 4 quân) • Sinh quân tại 3 Thành thị quê nhà • Bảo vật Đầy đủ (rơi mỗi 2 vòng) • Ẩn danh • Thắng quá bán (`17`).
- **Đánh nhanh:** Bản đồ Nhỏ (5) • Pha 1 `90s` / Pha 2 `20s` • Tinh binh (tối đa 4 quân) • Sinh quân tại mọi Thành thị trống • Bảo vật Đầy đủ • Thắng quá bán (`13`).
- **Đại chiến 12 Sứ Quân:** Bản đồ Đầy đủ (12) • Pha 1 `5p–10p` / Pha 2 `45s–60s` • Tinh binh (tối đa 4 quân) • Sinh quân tại 3 Thành thị quê nhà • Rơi đồ **mỗi vòng** • Thắng quá bán (`27`).
- **Cổ điển (Thuần cờ):** Quân số theo số Thành • Tắt Bảo vật • Tắt Thủ đô `+1` • Sinh quân tại 3 Thành thị quê nhà • Giữ nguyên 2 hành động lõi **Tiến công – Phòng thủ** (tầm 1 cạnh `land`).

---

## 11. Phụ lục

### 11.1. Bảng thuật ngữ

| Thuật ngữ | Nghĩa |
| --- | --- |
| **Quân nước khác** | Quân của sứ quân khác. Game không có cơ chế liên minh chính thức nên không dùng “đồng minh” trong luật. |
| **Thành thị quê nhà** | 3 Thành thị khởi đầu (gồm 1 Thủ đô) của mỗi sứ quân; là các ô duy nhất được phép sinh quân mới theo luật mặc định. |
| **Giao tranh trên cạnh** | Chỉ được kích hoạt khi hai quân khác phe ở hai ô kề nhau cùng Cận chiến đi ngược chiều trên cạnh `land`. Sức công mỗi bên gồm mọi lệnh Cận chiến của phe đó nhắm vào ô xuất phát đối diện, kể cả hỗ trợ từ hướng khác; không tính Đột kích, Bắn xa hoặc phe thứ ba. Quân trực tiếp bên yếu/bằng sức bị Dội; Cận chiến trực tiếp bị Dội mất sức công tại ô đích. |
| **Giao tranh trên ô** | Giải quyết tranh chấp tại từng ô đích dựa trên tổng sức công các phe và sức thủ của quân đứng lại. |
| **Thứ tự đặt lệnh (`orderIndex`)** | Vị trí của lệnh trong mảng `Order[]` của mỗi phe; chọn quân Cận chiến/Đột kích nào tiến vào ô khi nhiều quân cùng phe cùng đủ điều kiện sau giao tranh. Không phải thứ tự ưu tiên giải quyết lệnh. |
| **Bounce (Hòa/Dội)** | Các bên không thành công, giữ nguyên vị trí, không ai mất quân. |
| **Ngắt (Cut)** | Hủy lệnh Bọc lót (thường hoặc Tăng viện) khi ô đứng bị bất kỳ lệnh Tiến công nào của phe khác nhắm vào. |
| **Pop Cap** | Trần quân cả nước = số Thành thị đang giữ. |
| **Chủ gốc** | Sứ quân sở hữu Thủ đô đó từ đầu ván; bonus `+1` sức thủ tồn tại khi Thủ đô vẫn thuộc chủ gốc, kể cả lúc ô trống. |

### 11.2. Ví dụ một vòng (bản đồ giả định)

Sứ quân **A** có quân `A1` ở Thành thị X, quân `A2` ở tỉnh kề X, quân `A3` đứng sau `A2`. Sứ quân **B** có quân `B1` ở tỉnh Y kề `A2`; `A1` có Nỏ Thần và Y cách X đúng 2 cạnh. Giả sử Y là **tỉnh thường, không phải Thủ đô**, nên sức thủ cơ bản của `B1` là `1`.

- **Pha 1:** A ra lệnh: `A2` **Tiến công** Y (Cận chiến); `A3` **Tiến công** vào ô `A2` (nối đuôi); `A1` **Phòng thủ** (tự thủ). B ra lệnh: `B1` **Phòng thủ** (tự thủ).
- **Pha 2, giải quyết:** (1) Không có đòn Ngắt. (2) Sức công của A vào Y là `1`; sức thủ `B1` là `1`. (3) Hòa ở Giao tranh trên ô nên `A2` Dội, **`A3` cũng bị chặn** theo luật Domino, không ai mất quân.
- **Biến thể 1 (Hợp kích & Ngắt):** Nếu A đổi lệnh `A1` thành **Tiến công + Nỏ Thần** (Bắn xa) vào Y cùng `A2`, tổng sức công tại ô Y là `2` so với sức thủ `1`: `B1` bị tiêu diệt, `A2` tiến vào Y, `A3` tiến vào ô `A2` vừa bỏ trống. Nếu B có thêm quân `B2` đứng kề Y ra lệnh **Phòng thủ** (bọc lót cho `B1`), sức thủ của `B1` tăng lên `2` nên hòa `2 vs 2`; nhưng nếu A có thêm quân khác **Tiến công** vào ô của `B2`, `B2` bị Ngắt quay về tự thủ, khiến `B1` chỉ còn thủ `1` và bị tiêu diệt. *(Đòn Bắn xa của `A1` không bị Ngắt.)*
- **Biến thể 2 (Cận chiến đối đầu trên cạnh):** Nếu `B1` đổi sang **Cận chiến** ngược lại ô xuất phát của `A2`, hai quân `A2` và `B1` tạo Giao tranh trên cạnh. Mỗi bên có sức công Cận chiến `1`, nên cả hai Dội về vị trí cũ. Theo Phương án A, sức công Cận chiến của `A2` và `B1` đã bị Dội không còn được tính tại ô đích; `A1` nếu dùng Nỏ Thần bắn vào Y vẫn được tính ở Giao tranh trên ô. Sức công Bắn xa `1` so với sức thủ `1` của `B1` tạo kết quả hòa, nên `B1` sống, `A2` không tiến vào Y và `A3` bị chặn theo Domino. Đòn Cận chiến của `B1` vào **ô xuất phát của `A2`** đã được tính trong cùng Giao tranh trên cạnh và bị loại khỏi sức công trên ô do `B1` bị Dội; không tạo thêm một pha Giao tranh trên cạnh riêng.
- **Biến thể 3 (Cận chiến đối đầu Đột kích):** Nếu `A2` Cận chiến vào Y trong khi một quân B khác dùng Ngựa Sắt Đột kích vào ô của `A2`, không có Giao tranh trên cạnh vì không có hai lệnh Cận chiến đi ngược chiều trên cùng cạnh. Hai đòn được giải quyết riêng tại ô đích: Y và ô của `A2`, căn cứ vào trạng thái rời ô thành công hay bị Dội của từng quân.
- **Biến thể 4 (`orderIndex`):** Nếu hai quân A cùng đủ điều kiện tiến vào một ô và quân đặt lệnh trước bị tiêu diệt hoặc không còn đủ điều kiện sau giao tranh, quân có `orderIndex` kế tiếp trong nhóm còn đủ điều kiện được chọn. Không chọn quân vào ô trước khi xác định tình trạng sống còn và điều kiện tiến của các ứng viên.

### 11.3. Việc cần làm tiếp

1. Thiết kế Data Schema (TypeScript), `MatchConfig`, hàm `validatePath` dùng chung và hiện thực `resolveOrders` kèm bộ 40 ca test tối thiểu (mục 5.1); tách Engine Specification để chứng minh vòng lặp phân xử toàn cục, xử lý `orderIndex` + Domino cho kết quả xác định và chứng minh điều kiện kết thúc.
2. Prototype chỉ có lõi (preset Cổ điển) để playtest nhịp ván và bế tắc.
3. Mô phỏng bot cho 3 cỡ bản đồ để kiểm tra cân bằng vị trí xuất phát, Đột kích, Tăng viện và Nỏ Thần.
4. Bật dần Bảo vật rồi Chat sau khi lõi ổn.

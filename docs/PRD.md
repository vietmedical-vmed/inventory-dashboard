# PRD – Dashboard báo cáo tồn kho

2026-12-17 · Bản gốc: [Claude Docs](https://claude.ai/artifact/R9pogCG8SP3N9w5PtBt9zS)

## Tổng quan và bối cảnh

Dashboard báo cáo tồn kho thay file Excel `BaoCao_TonKho_<Khoi>_dd_mm_yyyy.xlsx` bằng một web app đọc trực tiếp snapshot tồn kho, giữ nguyên bố cục báo cáo gốc và thêm luồng giải trình cho PM.

File Excel do phòng tài chính dựng mỗi kỳ cuối tháng, theo từng khối, từ dữ liệu tồn kho, danh mục hàng (`DuLieu_goc`) và GV bán TB. File chỉ cho số tổng: muốn biết lô nào cận date hay chậm luân chuyển thì phải lọc tay trên sheet dữ liệu, và không có chỗ ghi giải trình gắn với từng mã, kho hay lô.

Web app giải quyết 3 việc:

- Xem báo cáo tồn kho theo khối / BU / nhóm SP ở bất kỳ snapshot nào, không chờ file Excel.
- Đi từ số tổng xuống tận từng lô chỉ với một cú bấm.
- Ghi và theo dõi giải trình tồn kho ngay trên lô, dùng được trong cuộc họp hằng tháng.

Ứng dụng dùng React + Vite + Tailwind, dữ liệu ở Supabase (project DA), triển khai tĩnh trên GitHub Pages.

## Mục tiêu và chỉ số thành công

Mục tiêu chính: trước mỗi cuộc họp tồn kho hằng tháng, mọi lô cần giải trình đã có giải trình và tháng dự kiến xử lý.

| Chỉ số | Cách đo | Ngưỡng |
| --- | --- | --- |
| Tỷ lệ lô đã giải trình | Đã / tổng mã × kho (× lô) cần giải trình, tab Tiến độ giải trình | 100% trước họp (đề xuất) |
| Nhóm vượt hệ số tiêu chuẩn chưa giải trình | Số ô hệ số đỏ chưa có giải trình ở bảng Tổng quan | 0 (đề xuất) |
| Giải trình quá tháng dự kiến | Số mã lọc "Quá tháng dự kiến" ở tab Chi tiết giải trình | Giảm qua từng kỳ (đề xuất) |
| Hàng hết date, hỏng / tổng tồn | Thẻ KPI | ≤ 3% (`NGUONG.pct_xau`) |
| Chậm luân chuyển / tổng tồn | Thẻ KPI | ≤ 20% (`NGUONG.pct_clc`) |
| Hệ số tồn kho TB | Thẻ KPI | ≤ 6 tháng (`NGUONG.he_so`) |
| Số liệu khớp file tài chính | Chênh lệch tổng tồn theo khối khi đối chiếu cuối tháng | 0 sau khi loại kho và dòng âm như file tài chính |

Ngưỡng có ghi tên biến là ngưỡng cảnh báo đang cài trong app. Ngưỡng "đề xuất" cần chốt với người chủ trì cuộc họp.

## Người dùng và phân quyền

App dùng chung tài khoản `shared.users` với portal; quyền xem và ghi do Edge Function `inventory-api` kiểm tra ở server, không dựa vào giao diện.

| Vai trò | Phạm vi xem | Được ghi | Nhu cầu chính |
| --- | --- | --- | --- |
| `admin` | Mọi khối, BU, nhóm SP | Giải trình mọi nhóm (kể cả theo lô), nạp file Excel, sửa hệ số tiêu chuẩn | Quản trị dữ liệu, kiểm tra độ đầy đủ, chốt kỳ |
| `product_manager` (PM) | Chỉ BU mình phụ trách (`users.bu` + BU của nhóm trong `users.scope`) | Giải trình mã × kho trong BU; giải trình theo lô chỉ cho nhóm của mình (Cột sống Ulrich, Khớp UOC, BXMCS) | Giải trình tồn cận date, hết date, chậm luân chuyển, hệ số vượt chuẩn |
| `area_manager` | Chỉ BU mình phụ trách | Giải trình mã × kho trong BU | Theo dõi tồn kho vùng |
| Tài khoản active khác | Mọi BU (khi `ROLE_DUOC_XEM` rỗng) | Giải trình mã × kho | Xem báo cáo, dùng trong họp |

Quy tắc chung:

- Không xác định được BU nào thì không thấy dữ liệu nào.
- Tổng khối của PM và area manager chỉ cộng các BU được xem.
- Tab Kiểm tra dữ liệu, nạp Excel và sửa hệ số tiêu chuẩn chỉ dành cho `admin` (`RPC_ROLE`).
- Người cập nhật giải trình do server lấy từ token, người dùng không tự điền.

## Yêu cầu chức năng

App có 5 tab: Tổng quan, Xu hướng tồn kho, Báo cáo giải trình, Chi tiết giải trình và Kiểm tra dữ liệu (chỉ admin). Bộ lọc chung gồm tháng cập nhật (snapshot), BU và nhóm SP.

### Tổng quan

- FR-1. Bảng chính theo khối / BU / nhóm SP, cùng bố cục file Excel: phân loại HSD, hàng đang sử dụng, hết date / chờ hủy / lỗi KT, phân loại luân chuyển (CLC), GV bán TB, hệ số tồn kho, so sánh kỳ trước và 3 kỳ trước. BU có dòng riêng trong bảng hệ số.
- FR-2. Hàng 5 thẻ KPI: Cận date (HSD 6-12 tháng + dưới 6 tháng), Hàng hết date, hỏng (không gồm chờ hủy, lỗi / KT), Chậm luân chuyển, Tồn đọng / tổng tồn, Hệ số tồn kho TB. Thẻ vượt ngưỡng hiện đỏ.
- FR-3. Bấm ô số mở drawer chi tiết lô của ô đó.
- FR-4. Ô hệ số tồn kho TB lớn hơn hệ số tiêu chuẩn hiện đỏ; bấm ô mở panel giải trình hệ số theo sản phẩm.

### Chi tiết lô (drawer)

- FR-5. Gom lô theo dòng sản phẩm; mỗi dòng có tổng SL, giá trị và tiến độ giải trình (đã / tổng mã × kho hoặc lô). Thu gọn từng dòng hoặc "Thu gọn hết / Mở hết".
- FR-6. Lọc theo dòng sản phẩm, mã kho, "Chỉ chưa giải trình" và "Chỉ mã warning".
- FR-7. 4 cột đầu (Mã hàng, Mã NCC, Tên mặt hàng, Kho) cố định khi cuộn ngang. Nút "Cột" ẩn / hiện từng cột trừ Mã hàng; lựa chọn được nhớ giữa các lần mở.
- FR-8. Nhóm của PM CTCH1 có thêm Loại GP, Giấy phép (GPNK/ĐKLH, mỗi giấy phép một dòng) và Đơn vị sở hữu GP, lấy từ `dm_dklh` theo mã × số lô.
- FR-9. Rê chuột vào một dòng sản phẩm thì tô cả nhóm, dòng đang trỏ đậm hơn, để dễ chỉ khi họp.

### Giải trình tồn kho

- FR-10. Tích mã (hoặc cả dòng sản phẩm, hoặc cả danh sách đang lọc) rồi bấm "Giải trình". Nội dung và Tháng dự kiến bắt buộc; ô Warning không bắt buộc.
- FR-11. Giải trình lưu theo tháng + nhóm + mã Bravo × kho. Nhóm PM CTCH1 lưu theo từng lô; lô chưa có giải trình riêng dùng giải trình chung của mã × kho.
- FR-12. Lô vừa cận date vừa chậm luân chuyển dùng chung một giải trình giữa 2 loại; ghi hoặc xoá một bên thì bên kia đổi theo.
- FR-13. Giải trình từ Top 10 sản phẩm ghi vào nhiều loại cùng lúc trong một transaction.
- FR-14. Xoá giải trình bằng nút "Xoá giải trình".

### Giải trình hệ số tồn kho

- FR-15. Hệ số tiêu chuẩn = số tháng đặt + safety stock, đọc chung cấu hình với app Đặt hàng. Nhóm chưa ánh xạ danh mục (Others-NSCT, Máy chính, Part) không có hệ số tiêu chuẩn.
- FR-16. Panel liệt kê sản phẩm của nhóm theo giá trị tồn đang sử dụng; tích nhiều sản phẩm chưa giải trình và ghi chung một nội dung; sửa / xoá trên dòng.
- FR-17. Nhóm tính là đã giải trình khi có ít nhất một sản phẩm được giải trình, hoặc khi mọi lô cần giải trình của nhóm đã được giải trình.

### Báo cáo giải trình

- FR-18. Giải trình gom theo lý do, kế hoạch xử lý theo tháng, dùng khi họp. Bảng chi tiết mã theo lý do có HSD (sớm nhất – muộn nhất) và phân loại HSD / luân chuyển.
- FR-19. Bảng "Hệ số tồn kho TB so với hệ số tiêu chuẩn".

### Chi tiết giải trình

- FR-20. Top 10 sản phẩm giá trị lớn nhất; bấm sản phẩm mở chi tiết lô gộp mọi loại.
- FR-21. Bảng mã × kho (× lô) lọc theo Trạng thái (Chưa giải trình — mặc định, Đã giải trình, Quá tháng dự kiến, Tất cả) và tìm theo mã hàng, mã NCC, tên, số lô.
- FR-22. Danh sách mã warning mở bằng nút riêng.

### Xu hướng tồn kho

- FR-23. Tổng tồn hàng đang kinh doanh qua các kỳ theo BU → nhóm SP → loại hàng (cận date, hết date / chờ hủy / lỗi KT, chậm luân chuyển) → chi tiết; tối đa 6 kỳ liên tiếp, cột vs kỳ trước (chênh lệch và %), và bảng hệ số tồn kho TB theo nhóm SP so với hệ số tiêu chuẩn.

### Kiểm tra dữ liệu (admin)

- FR-24. Báo độ đầy đủ của snapshot, master, GV bán TB và chốt kỳ.
- FR-25. Nạp file Excel: đọc file trên trình duyệt, hiện số mã mới / đổi / giữ và danh sách thay đổi; chỉ ghi khi bấm "Nạp vào hệ thống". Mỗi lần nạp lưu lịch sử (người, file, kỳ, kết quả).
- FR-26. Sửa số tháng đặt và safety stock mặc định và riêng từng nhóm, có log thay đổi.

### Xuất dữ liệu

- FR-27. Nút "Xuất Excel" ở hàng bộ lọc xuất phần đang xem theo bố cục báo cáo gốc; tab giải trình xuất bảng giải trình. Tiến độ giải trình tải được CSV.
- FR-28. Ngày hiển thị dạng `yyyy-mm-dd`, tháng và kỳ báo cáo dạng `yyyy-mm`, cả trong file Excel.

## Dữ liệu nguồn và quy tắc nghiệp vụ

Số liệu của app phải tính đúng như công thức của file Excel tài chính, để đối chiếu được với các kỳ đã chốt.

| Dữ liệu | Nguồn |
| --- | --- |
| Tồn kho theo lô | `app_order.stock`, snapshot theo `cycledate` |
| Hàng ký gửi (kho `Sale.MB`, `Sale.MN`) | `app_order.logistics_input`, cột `hang_ktv_bv`; chỉ nhóm Khớp nhân tạo - UOC và Cột Sống Ulrich |
| Đơn giá, BU, nhóm SP, PL hàng hóa | `app_inventory.dm_hang_ton_kho`, nạp từ sheet `DuLieu_goc`, có phiên bản |
| Thứ tự nhóm, GV bán TB, số liệu kỳ đã chốt | `dm_nhom_bao_cao`, `gv_ban_tb`, `ton_kho_ky` |
| Mã kho không tính tồn | `app_inventory.kho_loai_tru`, từ Sheet2 của file tài chính |
| Giấy phép nhập khẩu / ĐKLH | `app_inventory.dm_dklh` |
| Số tháng đặt, safety stock | `app_order.app_config`, key `goi_y` (dùng chung với app Đặt hàng) |

Quy tắc phân loại:

1. Chỉ tính mặt hàng có `pl_hang_hoa = 'Hàng đang kinh doanh'`. Giá trị = `closeinventory × don_gia / 10^6` (triệu đồng).
2. Trạng thái theo đuôi mã kho: `GU` gửi, `HH` hết hạn, `HU*` chờ hủy, đuôi có `KT` lỗi / kiểm tra, còn lại đạt. Lô có HSD đã hết luôn tính vào "hết date".
3. HSD theo `warninghsd`: hết hạn, dưới 6 tháng, 6-12 tháng, trên 12 tháng / không HSD. Trống thì tính từ `expirydate`.
4. Luân chuyển theo `warnington` (chuẩn chính thức từ 2026-10-30): dưới 06T, trên 06T, trên 12T, trên 24T. Trống thì tính từ `docdate_n`.
5. Bỏ các kho trong `kho_loai_tru` và bỏ dòng tồn âm, như file tài chính từ kỳ 2026-11-30.
6. Hàng BU NSCT chỉ tính ở kho có đuôi `.NS`.
7. Phiên bản master cho một snapshot = bản có `updated_at` mới nhất không sau ngày snapshot.
8. Kỳ so sánh = 3 ngày cuối tháng trước tháng của snapshot. Kỳ đã chốt dùng số chốt; chưa chốt thì ước tính từ snapshot gần nhất trong 15 ngày trước cuối tháng.
9. Tên BU / nhóm SP theo danh mục dùng chung qua `map_bu`, `map_nhom`; nhóm ngoài danh mục giữ tên như file Excel.

Lô cần giải trình là lô thuộc 5 cột: HSD 6-12 tháng, HSD dưới 6 tháng, hết date / hỏng, tồn trên 24T, tồn trên 12T.

## Yêu cầu phi chức năng

Mọi lần đọc và ghi dữ liệu đi qua `inventory-api`; trình duyệt không gọi RPC trực tiếp.

**Bảo mật**

- Đăng nhập qua Edge Function `sale_target-login`, dùng chung token với portal. Khoá 15 phút sau 5 lần sai mật khẩu.
- Token HMAC sống 2 giờ; còn dưới 30 phút thì app tự xin token mới, hết hạn thì quay về màn đăng nhập.
- `inventory-api` kiểm tra token và tài khoản còn active, lọc dữ liệu theo BU ở server, rồi gọi RPC `security definer` bằng service role. Anon không gọi được RPC.
- Ghi giải trình ngoài BU được xem bị từ chối.

**Toàn vẹn dữ liệu**

- Nạp Excel chạy lại cùng file không sinh dòng trùng; mã không đổi giữ phiên bản cũ.
- Logic đọc file ở trình duyệt (`src/lib/docExcel.js`) và ở script (`scripts/nap_excel.py`) phải giống nhau.
- Ghi giải trình nhiều loại nằm trong một transaction.

**Khả dụng và triển khai**

- Frontend build tĩnh (`npm run build`, base `./`), deploy trên GitHub Pages.
- Migration áp bằng `supabase db query --linked -f`, không dùng `db push`, vì lịch sử migration trên remote thuộc repo khác.
- Schema `app_inventory` phải luôn nằm trong `pgrst.db_schemas` của role `authenticator`.

**Trải nghiệm**

- Giao diện tiếng Việt, dùng được khi chiếu trong cuộc họp (tô nhóm khi rê chuột, cột cố định, ẩn cột).
- Ngày dạng ISO trên toàn báo cáo.

## Ngoài phạm vi, rủi ro và câu hỏi mở

**Ngoài phạm vi**

- Sửa dữ liệu tồn kho gốc (`app_order.stock`): app chỉ đọc.
- Đặt hàng, điều chuyển hay hủy hàng: giải trình chỉ ghi kế hoạch, không tạo lệnh.
- Quản lý tài khoản và vai trò: thuộc portal (`shared.users`).

**Rủi ro**

| Rủi ro | Ảnh hưởng | Cách giảm |
| --- | --- | --- |
| Số liệu lệch file tài chính khi danh sách kho loại trừ hoặc master chưa nạp kịp | Mất tin cậy trong họp | Nạp file có Sheet2 và `DuLieu_goc` mỗi kỳ; dùng tab Kiểm tra dữ liệu trước họp |
| CLC theo `warnington` thấp hơn file Excel cũ (tính theo ngày nhập thực tế) | So sánh sai với kỳ trước 2026-10-29 | Không so CLC trực tiếp với các kỳ Excel cũ |
| Danh sách nhóm PM CTCH1 viết cứng trong SQL (`_nhom_gt_theo_lo()`, CTE `dsp` của `chi_tiet`) | Thêm nhóm mới phải sửa migration | Chuyển thành bảng cấu hình (đề xuất) |
| Cấu hình hệ số dùng chung với app Đặt hàng | Sửa ở một app đổi cả hai | Ghi `order_config_log` mỗi lần sửa |

**Câu hỏi mở**

- [ ] Ngưỡng 100% giải trình trước họp có áp cho mọi BU không, hạn chót là ngày nào trong tháng?
- [ ] Có giới hạn ai được ghi giải trình mã × kho (thêm `luu_giai_trinh` vào `RPC_ROLE`) không?
- [ ] Nhóm nào ngoài PM CTCH1 cần giải trình theo từng lô?
- [ ] Có cần thông báo (email, chat) cho PM khi có mã chưa giải trình hoặc quá tháng dự kiến không?
- [ ] Ai chốt kỳ (`chot_ky`) mỗi tháng, và có cần nút chốt kỳ trong app không?

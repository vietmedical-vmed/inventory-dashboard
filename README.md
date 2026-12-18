# Dashboard báo cáo tồn kho

Web app hiển thị báo cáo tồn kho theo khối / BU / nhóm SP, cùng format với file Excel
`BaoCao_TonKho_<Khoi>_dd_mm_yyyy.xlsx`:

- Bảng chính: phân loại theo HSD, hàng đang sử dụng, hết date / chờ hủy / lỗi KT, phân loại luân chuyển (CLC),
  GV bán TB, hệ số tồn kho, so sánh kỳ trước và 3 kỳ trước. Bấm vào ô số để xem chi tiết lô.
- Hàng 5 thẻ KPI: **Cận date** (HSD 6-12 tháng + dưới 6 tháng), **Hàng hết date, hỏng** (chỉ hàng hết date / hỏng,
  không gồm chờ hủy và lỗi / KT; vượt `NGUONG.pct_xau` thì báo đỏ), Chậm luân chuyển, Tồn đọng / tổng tồn, Hệ số
  tồn kho TB. Hai tab giải trình và tab Kiểm tra dữ liệu không hiện hàng thẻ này.
- Tab Xu hướng tồn kho: bảng tổng tồn qua các kỳ theo BU → nhóm SP → cây loại hàng, dòng con cộng đúng bằng dòng mẹ:
  Đang sử dụng (HSD trên 12T / không HSD + Cận date → HSD 6-12T, dưới 6T) + Hết date, chờ hủy, lỗi / KT (3 dòng) = tổng tồn.
  Chậm luân chuyển (tồn trên 24T / 12T / 06T) là cách chia khác của hàng đang sử dụng: hiện riêng, chữ nghiêng, không cộng.
  Bấm số bất kỳ (mọi dòng, mọi kỳ) mở chi tiết lô tương ứng; kỳ cũ mở theo snapshot của kỳ đó và chỉ xem, không giải trình
  (`drill.ky`). Dòng Cận date dùng `chi_tiet` với `p_cot = 'can_date'` (migration `20261030000033_chi_tiet_can_date.sql`).
  Ô bảng nhiệt hệ số mở lô đang sử dụng của kỳ. Số chi tiết
  của các kỳ trước lấy từ snapshot gần nhất của kỳ (`ton_kho_ky` không lưu), kỳ không có snapshot thì để trống.
  Cận date và chậm luân chuyển có thể trùng lô. Tối đa 6 kỳ liên tiếp (5 kỳ trước + kỳ này, `SO_KY_XU_HUONG`; bỏ các
  kỳ đầu chưa có số liệu). Cột "% trong tổng tồn" = giá trị kỳ này / tổng tồn các nhóm đang lọc; cột "vs kỳ trước"
  hiện chênh lệch và % (vd ▲ 21 (21,3%)). Bên dưới là bảng nhiệt **Hệ số tồn kho TB theo nhóm SP**: nhóm SP × kỳ, ô tô
  màu theo hệ số / hệ số tiêu chuẩn của nhóm (≤ 80% xanh, 80–100% vàng, vượt ≤ 1,5 lần đỏ nhạt, vượt hơn đỏ đậm; chưa có
  tiêu chuẩn thì so ngưỡng chung 6); nhóm xếp theo hệ số kỳ này giảm dần trong BU. Tổng quan, bảng so sánh và file Excel vẫn dùng 3 kỳ trước.
- Bộ lọc **Nhóm SP** chọn được nhiều nhóm cùng lúc, cả nhóm của nhiều BU (tick tên BU = chọn cả BU). Chi tiết lô chỉ
  lọc theo nhóm khi đang chọn đúng 1 nhóm.
- Xuất Excel theo bố cục báo cáo gốc (nút "Xuất Excel" nằm ở hàng bộ lọc). Header có logo công ty và tên tài khoản.
- Toàn báo cáo (cả file Excel) hiện ngày dạng `yyyy-mm-dd`, tháng và kỳ báo cáo dạng `yyyy-mm`.

**Stack:** React + Vite + Tailwind, Supabase (project DA).

## Đăng nhập

Dùng chung tài khoản và token với portal và các app khác (`shared.users`):

- Màn đăng nhập gọi Edge Function `sale_target-login` (giống portal), có đổi mật khẩu và khoá 15 phút
  sau 5 lần sai. Token HMAC sống 2h, lưu ở `localStorage['vmed_token']`: vào từ portal thì không phải
  đăng nhập lại. Còn dưới 30 phút thì app tự xin token mới; hết hạn thì quay về màn đăng nhập.
- Mọi lần đọc dữ liệu đi qua Edge Function `inventory-api` (`supabase/functions/inventory-api`):
  verify token, kiểm tra tài khoản còn active, rồi gọi RPC `security definer` trong `app_inventory`
  bằng service role. Anon không gọi RPC trực tiếp được (migration `20261030000006_chi_qua_api.sql`).
- Giới hạn role được xem: sửa `ROLE_DUOC_XEM` trong `inventory-api` (rỗng = mọi tài khoản active).
- Role `product_manager` và `area_manager` chỉ xem BU mình phụ trách, đủ mọi nhóm SP của BU đó (kể cả nhóm không có trong danh mục
  chung như Máy chính, Others-NSCT). BU = `users.bu` (`chcs` / `thnk` / `cttm`, đổi qua `map_bu`; `all` = mọi BU)
  cộng BU của các nhóm ghi ở `users.scope` (đổi qua `map_nhom`; `scope` ghi miền như của area manager thì bỏ qua). `inventory-api` lọc kết quả `bao_cao`, `chi_tiet`,
  `ds_ton_kho_ky`, `tong_hop_giai_trinh`, `ds_giai_trinh` (BU của mã lấy từ RPC `nhom_cua_ma`, migration
  `20261030000022_nhom_cua_ma.sql`) và từ chối `luu_giai_trinh` cho mã ngoài BU. Tổng khối của các role này chỉ cộng các BU
  được xem. Không xác định được BU nào = không thấy gì. Thêm role khác vào `ROLE_THEO_BU` nếu cần.
- Tab "Kiểm tra dữ liệu" chỉ role `admin` thấy; `inventory-api` cũng từ chối `kiem_tra` với role khác
  (`RPC_ROLE`).
- **Giải trình** (bảng `app_inventory.giai_trinh`, migration `20261030000007_giai_trinh.sql`): bấm ô của 5 cột
  HSD 6-12 tháng, dưới 6 tháng, hết date/hỏng, tồn kho trên 24T, trên 12T → drawer chi tiết lô có ô tích trước
  "Mã hàng" (tích ô tiêu đề = chọn tất cả mã đang lọc) và nút "Giải trình". Giải trình lưu theo
  tháng + nhóm + mã Bravo (các lô cùng mã dùng chung). Ghi qua `luu_giai_trinh` trong `inventory-api`; người
  cập nhật do server điền từ token. Muốn giới hạn người ghi: thêm `luu_giai_trinh` vào `RPC_ROLE`.
  Nội dung giải trình và "Tháng dự kiến" (chọn tháng) đều bắt buộc; xoá bằng nút "Xoá giải trình" (cột `thang_du_kien` lưu ngày đầu tháng,
  migration `20261030000010_thang_du_kien.sql`).
  Lô vừa cận date vừa chậm luân chuyển: giải trình của mã × kho dùng chung giữa nhóm HSD và nhóm CLC chứa
  lô đó (theo snapshot đang xem); ghi hoặc xoá một bên thì bên kia đổi theo (migration `20261030000017_giai_trinh_lien_ket.sql`).
  Ô tick **Warning** (không bắt buộc) ở popup giải trình đánh dấu mã × kho cần chú ý: dòng lô hiện chữ cam,
  lọc được bằng "Chỉ mã warning" ở chi tiết lô và tab Báo cáo giải trình (cột `canh_bao`, migration `20261030000021_giai_trinh_canh_bao.sql`).
  Chi tiết lô gom mã theo **dòng sản phẩm** (`shared.dm_vat_tu.san_pham`, bỏ hậu tố ", phải" / ", trái", cột `dong_sp`
  của RPC `chi_tiet`, migration `20261030000026_chi_tiet_dong_sp.sql`): tick dòng mẹ = chọn mọi mã × kho của dòng đó
  (trong danh sách đang lọc), bấm tên để thu gọn; nút "Thu gọn hết / Mở hết" áp cho mọi dòng đang hiện. Lọc thêm
  theo dòng sản phẩm và mã kho. 4 cột đầu (Mã hàng, Mã NCC, Tên mặt hàng, Kho) cố định khi cuộn ngang. Nút **Cột**
  ẩn / hiện từng cột (trừ Mã hàng), lựa chọn nhớ trong `localStorage['chi_tiet_lo_an_cot']`. Rê chuột vào một dòng
  sản phẩm thì tô cả nhóm, dòng đang trỏ đậm hơn (class `.nhom-sp` trong `index.css`).
  Panel "Cần chú ý" (tab Báo cáo giải trình) có **Top 10 sản phẩm** giá trị lớn nhất: xem mọi loại thì giá trị
  mã × kho tính mỗi lô một lần (cột `gia_tri_hop` của `tong_hop_giai_trinh`). Bấm sản phẩm mở chi tiết lô gộp mọi
  loại (`chi_tiet` với `p_cot = 'can_gt'`, `p_dong_sp`, cột "Loại"); giải trình ở đó ghi vào các loại được tick
  trong popup qua RPC `luu_giai_trinh_nhieu_loai` (một transaction, liên kết HSD - CLC vẫn áp dụng;
  migration `20261030000027_san_pham_giai_trinh_gop.sql`).
  Chi tiết lô có cột **Loại GP**, **Giấy phép (GPNK/ĐKLH)** và **Đơn vị sở hữu GP** cho nhóm của PM CTCH1 (Cột sống
  Ulrich, Khớp UOC, BXMCS theo `dm_vat_tu.nhom_san_pham`), lấy từ danh mục `app_inventory.dm_dklh` theo mã Bravo ×
  `so_lo_norm` (viết hoa, bỏ khoảng trắng 2 đầu và số 0 đầu); đổi nhóm thì sửa danh sách trong CTE `dsp` của
  `chi_tiet` (migration `20261030000028_chi_tiet_giay_phep.sql`, `20261030000029_chi_tiet_dm_dklh.sql`).
  Cũng 3 nhóm này giải trình **theo từng lô** (mã × kho × số lô, cột `so_lo` của `giai_trinh`; lô không số lưu `#`) và
  chỉ admin và PM của nhóm (product_manager có nhóm trong `users.scope` / `users.nhom_san_pham`) được tick lô để ghi, qua RPC
  `luu_giai_trinh_lo`; tài khoản khác thấy ô tick bị khoá. Lô chưa có giải trình riêng dùng giải trình chung mã × kho
  (dòng `so_lo = ''`, ghi trước khi đổi). `tong_hop_giai_trinh` tách dòng theo lô (cột `lo`), báo cáo và Excel hiện số
  lô. Đổi nhóm thì sửa `app_inventory._nhom_gt_theo_lo()` (migration `20261030000030_giai_trinh_theo_lo.sql`).
  Bảng chi tiết mã theo lý do có cột HSD (sớm nhất – muộn nhất khi các lô khác HSD); nhóm cận date thêm PL luân
  chuyển, nhóm chậm luân chuyển thêm PL HSD, hết date / hỏng có cả 2 (cột `hsd_min`, `hsd_max`, `pl_hsd`, `pl_ton`
  của `tong_hop_giai_trinh`, migration `20261030000031_tong_hop_hsd_pl.sql`).
  Tab **Chi tiết giải trình** không có header và thẻ chọn loại: luôn xem mọi loại. Bảng mã × kho (× lô)
  ở đó có số lô ở cột riêng, lọc **Trạng thái** (Chưa giải trình — mặc định, Đã giải trình, Quá tháng dự kiến, Tất cả)
  và ô tìm theo mã hàng, mã NCC, tên mặt hàng, số lô.
- **Giải trình sang kỳ mới** (migration `20261030000032_giai_trinh_ke_thua.sql`): giải trình vẫn lưu theo tháng, nhưng
  mã × kho (× lô) chưa có giải trình ở tháng đang xem dùng giải trình gần nhất của các tháng trước (cùng loại, không có
  thì cùng họ: cận date 6-12T / dưới 6T, chậm luân chuyển trên 24T / trên 12T; hết date riêng), qua `_gt_hieu_luc`.
  Tháng dự kiến từ tháng đang xem trở đi: **giữ nguyên**, tính là đã giải trình. Đã qua tháng dự kiến (quá hạn tính từ tháng sau)
  hoặc trống mà hàng còn: **quá hạn, cần cập nhật**, không tính là đã giải trình (nội dung cũ ở `noi_dung_cu`).
  Giải trình kỳ trước mà kỳ này hàng hết: **đã thực hiện** (RPC `gt_da_xu_ly`, kỳ trước = snapshot mới nhất tháng trước).
  Mã × kho (× lô) kỳ trước chưa phải giải trình ở họ loại đó: `moi_phat_sinh`, tô vàng + nhãn "Mới" ở tab Chi tiết giải trình.
  `tong_hop_giai_trinh` trả thêm `trang_thai_gt` (`chua` / `moi` / `cap_nhat` / `giu` / `qua_han`), `thang_gt`,
  `noi_dung_cu`, `thang_du_kien_cu`, `thang_gt_cu`, `moi_phat_sinh`. Xoá giải trình khi còn giải trình kế thừa thì ghi
  dòng chặn (`noi_dung = ''`). Mọi lần ghi / sửa / xoá lưu ở `app_inventory.giai_trinh_log` (trigger, kèm nội dung cũ
  và cờ quá hạn). Đầu tab Chi tiết giải trình có bảng **Giải trình so với kỳ trước** (theo BU, mở xuống nhóm SP): mới phát
  sinh, quá hạn, chưa GT từ kỳ trước, đã cập nhật, giải trình mới, đã thực hiện, giữ nguyên; bấm số thì danh sách
  bên dưới lọc trạng thái đó.
- **Hệ số tồn kho tiêu chuẩn / giải trình hệ số tồn kho** (migration `20261030000023_so_thang_dat.sql`,
  `20261030000024_giai_trinh_he_so_thang_du_kien.sql`, `20261030000025_he_so_tieu_chuan.sql`): hệ số tiêu chuẩn
  = số tháng đặt + safety stock (số tháng), cùng công thức với app Đặt hàng. Cả hai lấy từ `app_order.app_config`
  (key `goi_y`, cùng chỗ với màn Cấu hình → Công thức gợi ý của app Đặt hàng), nên sửa ở app nào thì app kia thấy ngay.
  Tab "Kiểm tra dữ liệu" (admin) có mục 4 để sửa số tháng đặt và safety stock mặc định và riêng từng nhóm
  (RPC `luu_he_so_tieu_chuan`, chỉ admin; ghi thêm `order_config_log` như app Đặt hàng, đổi số tháng đặt mặc định thì
  tính lại `usage_indicators`). Nhóm báo cáo đổi sang nhóm danh mục qua `map_nhom`; nhóm chưa ánh xạ (Others-NSCT, Máy chính, Part…) không có hệ số tiêu chuẩn, không phải giải trình.
  Ở bảng Tổng quan, hệ số tồn kho TB lớn hơn hệ số tiêu chuẩn hiện đỏ và PM phải giải trình (bấm ô hệ số). Thấp hơn
  vẫn giải trình được nhưng không bắt buộc. Nội dung và tháng dự kiến đều bắt buộc khi ghi.
  Giải trình theo **sản phẩm** (migration `20261030000028_giai_trinh_he_so_san_pham.sql`): bấm ô hệ số mở panel bên
  phải liệt kê mọi sản phẩm (dòng sản phẩm) của nhóm theo giá trị tồn đang sử dụng (RPC `he_so_san_pham`), tick các
  sản phẩm chưa giải trình rồi ghi chung một nội dung (RPC `luu_giai_trinh_he_so_sp`, bảng
  `app_inventory.giai_trinh_he_so_sp`); sản phẩm đã giải trình không tick được, sửa / xoá trên dòng. Bấm tên sản phẩm
  xem chi tiết theo mã. Nhóm tính là đã giải trình khi có ít nhất một sản phẩm được giải trình,
  hoặc khi nhóm có lô cần giải trình (cận date, hết date / hỏng, chậm luân chuyển) và đã giải trình hết 100% các lô đó
  (đếm từ `tong_hop_giai_trinh`, `tienDoLo` trong `HeSoTieuChuan.jsx`); panel hệ số hiện ghi chú "Đã giải trình 100% lô". Giải trình chung cả nhóm
  cũ (`app_inventory.giai_trinh_he_so`) vẫn hiện và xoá được trong panel. Tab Báo cáo giải trình có bảng
  "Hệ số tồn kho TB so với hệ số tiêu chuẩn".
- Tab **Tiến độ giải trình** (RPC `tong_hop_giai_trinh`, migration `20261030000008_tong_hop_giai_trinh.sql`):
  thẻ tiến độ theo loại hàng (cận date, hết date / hỏng, chậm luân chuyển; bấm thẻ để lọc), bảng đã/tổng mã theo
  BU / nhóm SP × loại (bấm ô mở drawer để giải trình) và danh sách mã chưa / đã giải trình, tải CSV được.
  Một mã thuộc nhiều loại được đếm ở từng loại. Đóng drawer thì tab tự tải lại tiến độ.
- Khi `npm run dev`, các function đi qua proxy `/fn` của Vite vì `sale_target-login` chỉ mở CORS cho
  GitHub Pages.

## Nguồn dữ liệu

| Dữ liệu | Nguồn |
|---|---|
| Tồn kho theo lô | `app_order.stock` (snapshot theo `cycledate`, nạp bởi `order/scripts/refresh_stock.py`) |
| Hàng ký gửi (kho `Sale.MB` / `Sale.MN`) | `app_order.logistics_input`, cột `hang_ktv_bv`, mốc `snapshot_date` gần nhất không sau ngày snapshot; chỉ nhóm Khớp nhân tạo - UOC và Cột Sống Ulrich. Tính là kho đạt, HSD trên 12T, tồn dưới 06T (migration `20261030000011_ky_gui_sale.sql`) |
| Đơn giá, BU, nhóm SP, PL hàng hóa | `app_inventory.dm_hang_ton_kho` — nạp từ sheet `DuLieu_goc`, **có phiên bản** |
| Thứ tự nhóm, GV bán TB, số liệu các kỳ đã chốt | `dm_nhom_bao_cao`, `gv_ban_tb`, `ton_kho_ky` |
| Mã kho không tính tồn | `app_inventory.kho_loai_tru` — mã kho "không lấy dữ liệu tồn kho" ở sheet `Mã kho` / `có lấy dữ liệu?` (Sheet2) của file tài chính, thay cả danh sách mỗi lần nạp file có sheet này. `_dong_ton_kho` bỏ các kho này và bỏ dòng tồn âm, như file tài chính từ kỳ 30/11/2026 (migration `20261030000018_kho_loai_tru.sql`). Màn kiểm tra dữ liệu vẫn thấy các dòng này |
| Kho của hàng NSCT | Hàng BU NSCT chỉ tính ở kho có đuôi `.NS`; tồn NSCT ở kho DA không có đuôi `.NS` bị bỏ (migration `20261030000020_nsct_kho_ns.sql`). Kho GU / HU / TS vẫn tính |

Quy tắc phân loại (giống công thức Excel):

- **Trạng thái** theo đuôi mã kho: `GU` gửi, `HH` hết hạn, `HU*` chờ hủy, đuôi có chữ `KT` (`KT`, `22KT`, `KT-CTCH`) lỗi/kiểm tra, còn lại đạt
  (đuôi = phần sau dấu chấm cuối; khớp cột "PL kho" của file tài chính, migration `20261030000009_kho_kiem_tra.sql`).
  Lô có HSD hết hạn luôn tính vào "hết date".
- **HSD** theo `warninghsd` (`Hết Hạn`, `< 6 Tháng`, `< 12 Tháng`, còn lại = trên 12T / không HSD);
  nếu trống mà có `expirydate` thì tính theo ngày snapshot.
- **Luân chuyển** theo `warnington` (`< 1 Năm` → trên 06T, `< 2 Năm` → trên 12T, `< 3 Năm`/`> 3 Năm` → trên 24T);
  nếu trống mà có `docdate_n` thì tính số ngày tồn; còn lại = dưới 06T.
  `warnington` là chuẩn chính thức cho CLC (chốt 30/10/2026). CLC tính theo cột này thấp hơn file Excel cũ,
  vì file Excel cũ tính theo "Ngày nhập thực tế". Từ 29/10/2026 không so CLC trực tiếp với các kỳ Excel cũ.
- Chỉ tính mặt hàng có `pl_hang_hoa = 'Hàng đang kinh doanh'`. Giá trị = `closeinventory × don_gia / 10^6`.
- **Tên hiển thị** BU / nhóm SP lấy theo danh mục dùng chung (`shared.dm_bu`, `shared.dm_nhom_san_pham`) qua
  `app_inventory.map_bu` và `map_nhom`; nhóm không có trong danh mục (Máy chính, Others-NSCT, Part) giữ tên và
  cách gom như file Excel để so sánh được với các kỳ đã chốt.
- Phiên bản master dùng cho một snapshot = bản có `updated_at` mới nhất ≤ ngày snapshot (chưa có thì lấy bản sớm nhất).

Chỉ dùng dữ liệu từ tháng 10/2026 (`THANG_BAT_DAU` trong `src/lib/report.js`): dữ liệu từ tháng 9/2026 trở về trước không
chính xác nên không chọn được các tháng đó, và kỳ so sánh trước mốc này để trống (tab Xu hướng bỏ hẳn các kỳ này).

Các kỳ so sánh = 3 ngày cuối tháng trước tháng của snapshot. Kỳ nào đã chốt (`ton_kho_ky`) thì dùng số chốt;
chưa chốt thì ước tính từ snapshot gần nhất trong vòng 15 ngày trước ngày cuối tháng.

## Chạy local

```bash
cp .env.example .env    # điền VITE_SUPABASE_URL + VITE_SUPABASE_KEY (publishable key)
npm install
npm run dev             # http://localhost:5180
```

## Cập nhật dữ liệu

Cần Supabase CLI đã đăng nhập và `supabase link --project-ref nrfxymnfmjhbsgpipvkb`.

**Nạp file báo cáo Excel mới** (master có phiên bản, GV bán TB, số liệu kỳ):

Trong app: tab "Kiểm tra dữ liệu" → nút **Nạp file Excel** (chỉ admin). Chọn hoặc kéo thả file, app đọc file trên
trình duyệt (`src/lib/docExcel.js`), so với DB và hiện số mã mới / đổi / giữ cùng danh sách thay đổi; chưa ghi gì cho
tới khi bấm "Nạp vào hệ thống". Ghi qua `nap_excel` trong `inventory-api` → RPC `app_inventory.nap_excel`
(migration `20261030000012_nap_excel.sql`), mỗi lần nạp lưu 1 dòng vào `app_inventory.lich_su_nap` (người, file, kỳ,
kết quả). Logic đọc file giống `scripts/nap_excel.py`: sửa một bên thì sửa cả bên kia.

Hoặc bằng script:

```bash
python scripts/nap_excel.py --file "BaoCao_TonKho_NgoaiKhoa_31_10_2026.xlsx"
```

File chỉ có sheet `DuLieu_goc` (không có sheet báo cáo) thì chỉ nạp master; cách viết nhóm SP lấy theo DB.
Mã không đổi thuộc tính giữ phiên bản cũ; mã mới hoặc đổi giá/phân loại sinh thêm 1 dòng với
`updated_at` = ngày báo cáo (lấy từ tên file, hoặc `--ky YYYY-MM-DD`). Chạy lại cùng file không sinh dòng trùng.

**Chốt số liệu cuối tháng từ snapshot** (để làm kỳ so sánh cho các tháng sau):

```bash
supabase db query --linked "select app_inventory.chot_ky('2026-10-31', '2026-10-25', 'NGOẠI KHOA')"
```

## Edge Function

```bash
supabase functions deploy inventory-api --no-verify-jwt --project-ref nrfxymnfmjhbsgpipvkb
```

Secrets `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `TOKEN_SECRET` đã có sẵn ở project (dùng chung với
`sale_target-login`). Thứ tự khi bật đăng nhập lần đầu: deploy `inventory-api` → deploy frontend →
áp `20261030000006_chi_qua_api.sql`.

## Schema

- `supabase/migrations/20261030000001_app_inventory.sql` — bảng, RPC, phân quyền.
- `supabase/migrations/20261030000002_expose_app_inventory.sql` — role `authenticator` có `pgrst.db_schemas`
  đặt trong DB, ghi đè cấu hình Dashboard. App nào thêm schema mới phải sửa dòng này và giữ `app_inventory`.

Áp bằng `supabase db query --linked -f <file>` (không dùng `db push`: lịch sử migration trên remote
thuộc các repo khác).

## Build / deploy

```bash
npm run build           # ra dist/, base './' nên deploy tĩnh được ở GitHub Pages
```

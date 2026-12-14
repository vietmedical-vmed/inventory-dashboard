-- =====================================================================
--  _dong_ton_kho chậm sau 20261030000018_kho_loai_tru.sql: bao_cao 30/11/2026 mất ~19 s,
--  quá statement_timeout của API.
--  Nguyên nhân: CTE m (master) không có thống kê nên planner ước 1 dòng sau lọc khối /
--  phân loại (thực tế ~1.300), cộng thêm điều kiện tồn >= 0 làm ước số dòng stock giảm,
--  nên chọn nested loop: quét index app_order.stock theo cycledate ~1.300 lần (~2,9 triệu buffer).
--  Tắt nested loop trong phạm vi hàm này để planner dùng hash join: còn ~0,25 s.
--  chi_tiet không lọc cột (xem tất cả) cũng gặp lỗi ước lượng tương tự ở plan chung của hàm:
--  ~4 s, tắt nested loop còn ~0,3 s (join lateral dm_vat_tu vẫn chạy nested loop, không ảnh hưởng).
--  SET của hàm chỉ có hiệu lực khi hàm chạy, không đổi truy vấn khác.
-- =====================================================================

alter function app_inventory._dong_ton_kho(date, text) set enable_nestloop = off;
alter function app_inventory.chi_tiet(date, text, text, text, text) set enable_nestloop = off;

analyze app_inventory.kho_loai_tru;

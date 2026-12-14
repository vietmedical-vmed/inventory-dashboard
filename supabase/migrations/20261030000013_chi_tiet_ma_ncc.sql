-- =====================================================================
--  Chi tiết lô: thêm cột ma_ncc (mã hàng của nhà cung cấp) sau ma_bravo.
--  Lấy từ app_order.stock.itemcode_ncc cùng ngày báo cáo; dòng ký gửi
--  Sale.MB / Sale.MN không có trong stock thì lấy shared.dm_vat_tu.ma_ncc.
--  Đổi kiểu trả về nên phải drop rồi tạo lại; quyền giữ như sau 20261030000006
--  (chỉ service_role, frontend gọi qua Edge Function inventory-api).
-- =====================================================================

drop function if exists app_inventory.chi_tiet(date, text, text, text, text);

create function app_inventory.chi_tiet(
  p_cycledate date, p_khoi text,
  p_bu text default null, p_nhom_sp text default null, p_cot text default null
)
returns table (
  ma_bravo text, ma_ncc text, ten_mat_hang text, bu text, nhom_sp text, hang text,
  warehousecode text, mien text, so_lo text, serialcode text, expirydate date,
  so_luong numeric, don_gia numeric, gia_tri numeric,
  pl_kho text, pl_hsd text, pl_ton text, nhom_trang_thai text
)
language sql stable security definer
set search_path = ''
as $$
  with r as (
    select r.*
    from app_inventory._dong_ton_kho(p_cycledate, p_khoi) r
    where (p_bu is null or r.bu = p_bu)
      and (p_nhom_sp is null or r.nhom_sp = p_nhom_sp)
      and r.so_luong <> 0
      and case p_cot
        when 'hsd_tren_12t' then r.nhom_trang_thai = 'USABLE' and r.pl_hsd = 'Trên 12T/Ko HSD'
        when 'hsd_6_12t'    then r.nhom_trang_thai = 'USABLE' and r.pl_hsd = 'Trên 06T'
        when 'hsd_duoi_6t'  then r.nhom_trang_thai = 'USABLE' and r.pl_hsd = 'Dưới 06T'
        when 'dang_sd'      then r.nhom_trang_thai = 'USABLE'
        when 'xau'          then r.nhom_trang_thai <> 'USABLE'
        when 'het_han'      then r.nhom_trang_thai = 'HET_HAN'
        when 'cho_huy'      then r.nhom_trang_thai = 'HUY'
        when 'loi_kt'       then r.nhom_trang_thai = 'LOI_KT'
        when 'clc_tren_24t' then r.nhom_trang_thai = 'USABLE' and r.pl_ton = 'Trên 24T'
        when 'clc_tren_12t' then r.nhom_trang_thai = 'USABLE' and r.pl_ton = 'Trên 12T'
        when 'clc_tren_06t' then r.nhom_trang_thai = 'USABLE' and r.pl_ton = 'Trên 06T'
        when 'clc'          then r.nhom_trang_thai = 'USABLE' and r.pl_ton in ('Trên 24T', 'Trên 12T', 'Trên 06T')
        else true
      end
    order by r.gia_tri desc nulls last
    limit 5000
  ),
  ncc as (
    select distinct on (st.ma_bravo) st.ma_bravo, st.itemcode_ncc
    from app_order.stock st
    where st.cycledate = p_cycledate
      and st.ma_bravo in (select r.ma_bravo from r)
      and coalesce(st.itemcode_ncc, '') <> ''
    order by st.ma_bravo
  )
  select r.ma_bravo, coalesce(ncc.itemcode_ncc, vt.ma_ncc), r.ten_mat_hang, r.bu, r.nhom_sp, r.hang,
         r.warehousecode, r.mien, r.so_lo, r.serialcode, r.expirydate,
         r.so_luong, r.don_gia, r.gia_tri,
         r.pl_kho, r.pl_hsd, r.pl_ton, r.nhom_trang_thai
  from r
  left join ncc on ncc.ma_bravo = r.ma_bravo
  left join lateral (
    select v.ma_ncc from shared.dm_vat_tu v
    where v.ma_bravo = r.ma_bravo and ncc.itemcode_ncc is null
    limit 1
  ) vt on true
  order by r.gia_tri desc nulls last;
$$;

revoke all on function app_inventory.chi_tiet(date, text, text, text, text) from public, anon, authenticated;
grant execute on function app_inventory.chi_tiet(date, text, text, text, text) to service_role;

notify pgrst, 'reload schema';

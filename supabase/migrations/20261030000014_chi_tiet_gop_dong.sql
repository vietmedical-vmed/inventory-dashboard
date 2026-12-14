-- =====================================================================
--  Chi tiết lô: gộp dòng trước khi cắt 5.000 dòng.
--  1. Dòng giống hệt nhau trừ số lượng: cộng SL, giá trị.
--  2. Dòng chỉ khác số lô / serial, một bên để trống: Bravo hay ghi dòng tồn không có
--     số lô, dòng xuất (SL âm) lại có (vd kho SG.05.18.GU). Nhóm (mọi thông tin trừ số lô,
--     serial) có tối đa 1 số lô và 1 serial khác trống thì gộp hết vào số lô / serial đó.
--     Nhóm có từ 2 số lô (hoặc 2 serial) trở lên thì không biết dòng trống thuộc lô nào:
--     chỉ gộp theo (1).
--  Gộp xong SL = 0 (nhập, xuất bù trừ hết) thì bỏ.
--  Trước đây gộp ở trình duyệt, nhưng RPC đã cắt 5.000 dòng theo giá trị giảm dần nên
--  dòng xuất âm bị cắt mất, không gộp được.
-- =====================================================================

create or replace function app_inventory.chi_tiet(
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
  ),
  -- số lô / serial khác trống trong nhóm "giống hết trừ số lô, serial":
  -- min = max nghĩa là nhóm có không quá 1 giá trị (window không cho count distinct)
  n as (
    select r.*,
           min(nullif(r.so_lo, '')) over w as lo_min,
           max(nullif(r.so_lo, '')) over w as lo_nhom,
           min(nullif(r.serialcode, '')) over w as serial_min,
           max(nullif(r.serialcode, '')) over w as serial_nhom
    from r
    window w as (partition by r.ma_bravo, r.ten_mat_hang, r.bu, r.nhom_sp, r.hang,
                              r.warehousecode, r.mien, r.expirydate, r.don_gia,
                              r.pl_kho, r.pl_hsd, r.pl_ton, r.nhom_trang_thai)
  ),
  k as (
    select n.*,
           case when n.mot then n.lo_nhom else n.so_lo end as lo_gop,
           case when n.mot then n.serial_nhom else n.serialcode end as serial_gop
    from (
      select n.*,
             n.lo_min is not distinct from n.lo_nhom and n.serial_min is not distinct from n.serial_nhom as mot
      from n
    ) n
  ),
  g as (
    select k.ma_bravo, k.ten_mat_hang, k.bu, k.nhom_sp, k.hang,
           k.warehousecode, k.mien, k.lo_gop as so_lo, k.serial_gop as serialcode, k.expirydate,
           sum(k.so_luong) as so_luong, k.don_gia, sum(k.gia_tri) as gia_tri,
           k.pl_kho, k.pl_hsd, k.pl_ton, k.nhom_trang_thai
    from k
    group by k.ma_bravo, k.ten_mat_hang, k.bu, k.nhom_sp, k.hang,
             k.warehousecode, k.mien, k.lo_gop, k.serial_gop, k.expirydate,
             k.don_gia, k.pl_kho, k.pl_hsd, k.pl_ton, k.nhom_trang_thai
    having sum(k.so_luong) <> 0
    order by sum(k.gia_tri) desc nulls last
    limit 5000
  ),
  ncc as (
    select distinct on (st.ma_bravo) st.ma_bravo, st.itemcode_ncc
    from app_order.stock st
    where st.cycledate = p_cycledate
      and st.ma_bravo in (select g.ma_bravo from g)
      and coalesce(st.itemcode_ncc, '') <> ''
    order by st.ma_bravo
  )
  select g.ma_bravo, coalesce(ncc.itemcode_ncc, vt.ma_ncc), g.ten_mat_hang, g.bu, g.nhom_sp, g.hang,
         g.warehousecode, g.mien, g.so_lo, g.serialcode, g.expirydate,
         g.so_luong, g.don_gia, g.gia_tri,
         g.pl_kho, g.pl_hsd, g.pl_ton, g.nhom_trang_thai
  from g
  left join ncc on ncc.ma_bravo = g.ma_bravo
  left join lateral (
    select v.ma_ncc from shared.dm_vat_tu v
    where v.ma_bravo = g.ma_bravo and ncc.itemcode_ncc is null
    limit 1
  ) vt on true
  order by g.gia_tri desc nulls last;
$$;

revoke all on function app_inventory.chi_tiet(date, text, text, text, text) from public, anon, authenticated;
grant execute on function app_inventory.chi_tiet(date, text, text, text, text) to service_role;

notify pgrst, 'reload schema';

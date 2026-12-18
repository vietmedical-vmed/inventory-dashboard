-- =====================================================================
--  chi_tiet: thêm p_cot = 'can_date' (cận date = HSD 6-12 tháng + dưới 6 tháng) để tab Xu hướng
--  mở chi tiết lô của dòng "Cận date". Thân hàm lấy từ định nghĩa đang chạy (migration 0030),
--  chỉ thêm một nhánh case.
-- =====================================================================

CREATE OR REPLACE FUNCTION app_inventory.chi_tiet(p_cycledate date, p_khoi text, p_bu text DEFAULT NULL::text, p_nhom_sp text DEFAULT NULL::text, p_cot text DEFAULT NULL::text, p_dong_sp text DEFAULT NULL::text)
 RETURNS TABLE(ma_bravo text, ma_ncc text, ten_mat_hang text, bu text, nhom_sp text, hang text, warehousecode text, mien text, so_lo text, serialcode text, expirydate date, so_luong numeric, don_gia numeric, gia_tri numeric, pl_kho text, pl_hsd text, pl_ton text, nhom_trang_thai text, dong_sp text, giay_phep text, loai_gp text, don_vi_gp text, co_giay_phep boolean, nhom_gt_lo text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET enable_nestloop TO 'off'
AS $function$
  with dsp as (  -- master: mã NCC dự phòng và dòng sản phẩm, mỗi mã 1 dòng (ưu tiên dòng có san_pham)
    select distinct on (v.ma_bravo) v.ma_bravo, v.ma_ncc, app_inventory._dong_sp(v.san_pham) as dong_sp,
           -- nhóm của PM CTCH1 (shared.users pm_ctch1): hiện giấy phép GPNK/ĐKLH và đơn vị sở hữu
           coalesce(v.nhom_san_pham in ('Cột sống Ulrich', 'Khớp UOC', 'BXMCS'), false) as co_giay_phep,
           -- nhóm giải trình theo lô (_nhom_gt_theo_lo): tên nhóm danh mục, khác thì null
           case when v.nhom_san_pham = any(app_inventory._nhom_gt_theo_lo()) then v.nhom_san_pham end as nhom_gt_lo
    from shared.dm_vat_tu v
    order by v.ma_bravo, (coalesce(btrim(v.san_pham), '') = ''), v.san_pham
  ),
  r as (
    select r.*
    from app_inventory._dong_ton_kho(p_cycledate, p_khoi) r
    left join dsp d on d.ma_bravo = r.ma_bravo
    where (p_bu is null or r.bu = p_bu)
      and (p_nhom_sp is null or r.nhom_sp = p_nhom_sp)
      -- '' = mã chưa có dòng sản phẩm
      and (p_dong_sp is null or coalesce(d.dong_sp, '') = p_dong_sp)
      and r.so_luong <> 0
      and case p_cot
        when 'hsd_tren_12t' then r.nhom_trang_thai = 'USABLE' and r.pl_hsd = 'Trên 12T/Ko HSD'
        when 'hsd_6_12t'    then r.nhom_trang_thai = 'USABLE' and r.pl_hsd = 'Trên 06T'
        when 'hsd_duoi_6t'  then r.nhom_trang_thai = 'USABLE' and r.pl_hsd = 'Dưới 06T'
        -- cận date = HSD 6-12T + dưới 6T (tab Xu hướng, migration 0033)
        when 'can_date'     then r.nhom_trang_thai = 'USABLE' and r.pl_hsd in ('Trên 06T', 'Dưới 06T')
        when 'dang_sd'      then r.nhom_trang_thai = 'USABLE'
        when 'xau'          then r.nhom_trang_thai <> 'USABLE'
        when 'het_han'      then r.nhom_trang_thai = 'HET_HAN'
        when 'cho_huy'      then r.nhom_trang_thai = 'HUY'
        when 'loi_kt'       then r.nhom_trang_thai = 'LOI_KT'
        when 'clc_tren_24t' then r.nhom_trang_thai = 'USABLE' and r.pl_ton = 'Trên 24T'
        when 'clc_tren_12t' then r.nhom_trang_thai = 'USABLE' and r.pl_ton = 'Trên 12T'
        when 'clc_tren_06t' then r.nhom_trang_thai = 'USABLE' and r.pl_ton = 'Trên 06T'
        when 'clc'          then r.nhom_trang_thai = 'USABLE' and r.pl_ton in ('Trên 24T', 'Trên 12T', 'Trên 06T')
        -- mọi lô thuộc ít nhất 1 loại phải giải trình (như tong_hop_giai_trinh), mỗi lô 1 lần
        when 'can_gt'       then r.nhom_trang_thai = 'HET_HAN'
                              or (r.nhom_trang_thai = 'USABLE'
                                  and (r.pl_hsd in ('Trên 06T', 'Dưới 06T') or r.pl_ton in ('Trên 24T', 'Trên 12T')))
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
  ),
  gp as (  -- giấy phép theo lô: app_inventory.dm_dklh theo mã × số lô chuẩn hoá (không theo kho)
    select l.ma_bravo, l.lo,
           string_agg(distinct nullif(btrim(d.giay_phep), ''), ', ') as giay_phep,
           string_agg(distinct nullif(btrim(d.loai_giay_phep), ''), ', ') as loai_gp,
           string_agg(distinct nullif(btrim(d.csh_dklh), ''), ', ') as don_vi_gp
    from (
      select distinct g.ma_bravo, coalesce(g.so_lo, '') as lo
      from g
      join dsp on dsp.ma_bravo = g.ma_bravo and dsp.co_giay_phep
    ) l
    -- cùng quy tắc với dm_dklh.so_lo_norm: bỏ khoảng trắng 2 đầu, số 0 đầu, viết hoa
    join app_inventory.dm_dklh d
      on d.ma_bravo = l.ma_bravo
     and d.so_lo_norm = upper(ltrim(btrim(l.lo), '0'))
    group by l.ma_bravo, l.lo
  )
  select g.ma_bravo, coalesce(ncc.itemcode_ncc, vt.ma_ncc), g.ten_mat_hang, g.bu, g.nhom_sp, g.hang,
         g.warehousecode, g.mien, g.so_lo, g.serialcode, g.expirydate,
         g.so_luong, g.don_gia, g.gia_tri,
         g.pl_kho, g.pl_hsd, g.pl_ton, g.nhom_trang_thai, vt.dong_sp,
         gp.giay_phep, gp.loai_gp, gp.don_vi_gp, coalesce(vt.co_giay_phep, false), vt.nhom_gt_lo
  from g
  left join ncc on ncc.ma_bravo = g.ma_bravo
  left join dsp vt on vt.ma_bravo = g.ma_bravo
  left join gp on gp.ma_bravo = g.ma_bravo and gp.lo = coalesce(g.so_lo, '')
  order by g.gia_tri desc nulls last;
$function$;

revoke all on function app_inventory.chi_tiet(date, text, text, text, text, text) from public, anon, authenticated;
grant execute on function app_inventory.chi_tiet(date, text, text, text, text, text) to service_role;

notify pgrst, 'reload schema';

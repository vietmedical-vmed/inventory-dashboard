-- =====================================================================
--  Hàng BU NSCT chỉ nằm ở kho có đuôi .NS (HN.01.14.DA.NS, SG.10.14.DA.NS...).
--  Tồn NSCT ở kho DA không có đuôi .NS (HN.01.14.DA, SG.10.14.DA, HN.01.06.DA...)
--  không tính: file tài chính 30/11/2026 không có các dòng này (lệch +2.587 tr).
--  Kho GU / HU / TS của NSCT vẫn tính. Hàng ký gửi Sale.MB / Sale.MN không phải NSCT.
--  _dong_ton_kho giữ nguyên như 20261030000018_kho_loai_tru.sql, chỉ thêm 1 điều kiện lọc
--  và giữ SET enable_nestloop = off của 20261030000019 (create or replace xoá SET cũ).
-- =====================================================================

CREATE OR REPLACE FUNCTION app_inventory._dong_ton_kho(p_cycledate date, p_khoi text)
 RETURNS TABLE(ma_bravo text, ten_mat_hang text, bu text, nhom_sp text, hang text, warehousecode text, mien text, so_lo text, serialcode text, expirydate date, so_luong numeric, don_gia numeric, gia_tri numeric, pl_kho text, pl_hsd text, pl_ton text, nhom_trang_thai text, warninghsd text, warnington text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
 SET enable_nestloop TO 'off'
AS $function$
  with m as (
    -- phiên bản master hiệu lực tại ngày báo cáo; chưa có thì lấy bản sớm nhất
    select distinct on (d.ma_bravo) d.*
    from app_inventory.dm_hang_ton_kho d
    order by d.ma_bravo,
             (d.updated_at::date <= p_cycledate) desc,
             case when d.updated_at::date <= p_cycledate then d.updated_at end desc nulls last,
             d.updated_at
  ),
  s as (
    select st.*,
           regexp_replace(coalesce(st.warehousecode, ''), '^.*\.', '') as sfx,
           coalesce(st.closeinventory, st.quantity, 0) as sl
    from app_order.stock st
    where st.cycledate = p_cycledate
      and not exists (select 1 from app_inventory.kho_loai_tru k where k.warehousecode = st.warehousecode)
      and coalesce(st.closeinventory, st.quantity, 0) >= 0
  ),
  c as (
    select s.*, m.ten_mat_hang, m.bu, m.nhom_sp, m.hang, m.don_gia,
      case
        when s.sfx = 'GU' then 'Gửi'
        when s.sfx = 'HH' then 'Hết hạn'
        when s.sfx like 'HU%' then 'Hủy'
        when s.sfx like '%KT%' then 'Kiểm tra'
        else 'Đạt'
      end as pl_kho,
      case
        when s.warninghsd = 'Hết Hạn' then 'Hết hạn'
        when s.warninghsd = '< 6 Tháng' then 'Dưới 06T'
        when s.warninghsd = '< 12 Tháng' then 'Trên 06T'
        when s.warninghsd is null and s.expirydate is not null then
          case
            when s.expirydate <= p_cycledate then 'Hết hạn'
            when s.expirydate < p_cycledate + interval '6 months' then 'Dưới 06T'
            when s.expirydate < p_cycledate + interval '12 months' then 'Trên 06T'
            else 'Trên 12T/Ko HSD'
          end
        else 'Trên 12T/Ko HSD'
      end as pl_hsd,
      case
        when s.warnington in ('< 1 Năm') then 'Trên 06T'
        when s.warnington in ('< 2 Năm') then 'Trên 12T'
        when s.warnington in ('< 3 Năm', '> 3 Năm') then 'Trên 24T'
        when s.warnington is null and s.docdate_n ~ '^\d{4}-\d{2}-\d{2}' then
          case
            when p_cycledate - left(s.docdate_n, 10)::date >= 730 then 'Trên 24T'
            when p_cycledate - left(s.docdate_n, 10)::date >= 365 then 'Trên 12T'
            when p_cycledate - left(s.docdate_n, 10)::date >= 180 then 'Trên 06T'
            else 'Dưới 06T'
          end
        else 'Dưới 06T'
      end as pl_ton
    from s
    join m on m.ma_bravo = s.ma_bravo
    where m.pl_hang_hoa = 'Hàng đang kinh doanh'
      and m.khoi = p_khoi
      -- hàng BU NSCT chỉ nằm ở kho .NS: tồn ở kho DA không có đuôi .NS thì bỏ
      and not (m.bu = 'NSCT' and s.warehousecode ~ '\.DA' and s.warehousecode not like '%.NS')
  ),
  -- Hàng ký gửi (kho Sale.MB / Sale.MN): cột hang_ktv_bv (hàng KTV / bệnh viện) của
  -- app_order.logistics_input, mốc snapshot_date gần nhất không sau ngày báo cáo.
  -- Chỉ nhóm Khớp nhân tạo - UOC và Cột Sống Ulrich. Không có số lô / HSD / ngày nhập:
  -- tính là kho Đạt, HSD trên 12T, tồn dưới 06T, như file báo cáo tài chính.
  kg as (
    select li.ma_bravo, m.ten_mat_hang, m.bu, m.nhom_sp, m.hang, m.don_gia,
           'Sale.' || li.mien as warehousecode,
           case li.mien when 'MB' then 'Miền Bắc' when 'MN' then 'Miền Nam' else li.mien end as mien,
           li.hang_ktv_bv as sl
    from app_order.logistics_input li
    join m on m.ma_bravo = li.ma_bravo
    where li.snapshot_date = (select max(l2.snapshot_date) from app_order.logistics_input l2
                              where l2.snapshot_date <= p_cycledate)
      and coalesce(li.hang_ktv_bv, 0) > 0
      and m.pl_hang_hoa = 'Hàng đang kinh doanh'
      and m.khoi = p_khoi
      and m.nhom_sp in ('Khớp nhân tạo - UOC', 'Cột Sống Ulrich')
  )
  select c.ma_bravo, c.ten_mat_hang, c.bu, c.nhom_sp, c.hang,
         c.warehousecode, c.mien, c.so_lo, c.serialcode,
         c.expirydate, c.sl, c.don_gia, c.sl * c.don_gia / 1e6,
         c.pl_kho, c.pl_hsd, c.pl_ton,
         case
           when c.pl_hsd = 'Hết hạn' or c.pl_kho = 'Hết hạn' then 'HET_HAN'
           when c.pl_kho = 'Hủy' then 'HUY'
           when c.pl_kho = 'Kiểm tra' then 'LOI_KT'
           else 'USABLE'
         end,
         c.warninghsd, c.warnington
  from c
  union all
  select kg.ma_bravo, kg.ten_mat_hang, kg.bu, kg.nhom_sp, kg.hang,
         kg.warehousecode, kg.mien, null::text, null::text,
         null::date, kg.sl, kg.don_gia, kg.sl * kg.don_gia / 1e6,
         'Đạt', 'Trên 12T/Ko HSD', 'Dưới 06T', 'USABLE',
         null::text, null::text
  from kg;
$function$;

notify pgrst, 'reload schema';

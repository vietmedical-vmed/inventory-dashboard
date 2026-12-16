-- =====================================================================
--  tong_hop_giai_trinh trả thêm HSD và phân loại của các lô trong dòng (lô còn tồn dương):
--  hsd_min / hsd_max: HSD sớm nhất / muộn nhất; pl_hsd, pl_ton: các phân loại HSD / luân chuyển
--  (nhiều giá trị nối ", "). Báo cáo giải trình hiện ở bảng chi tiết mã theo lý do.
--  Thân hàm như migration 0030, chỉ thêm 4 cột cuối.
-- =====================================================================

drop function if exists app_inventory.tong_hop_giai_trinh(date, text);

create or replace function app_inventory.tong_hop_giai_trinh(p_cycledate date, p_khoi text)
returns table (
  loai text, bu text, nhom_sp text, ma_bravo text, ma_ncc text, kho text, ten_mat_hang text,
  so_lo bigint, so_luong numeric, gia_tri numeric,
  noi_dung text, thang_du_kien date, nguoi_cap_nhat text, cap_nhat_luc timestamp with time zone, canh_bao boolean,
  dong_sp text, gia_tri_hop numeric, lo text, gt_rieng boolean,
  hsd_min date, hsd_max date, pl_hsd text, pl_ton text
)
language sql stable security definer
set search_path = ''
as $$
  with m as (  -- master: mã NCC dự phòng, dòng sản phẩm, mã có giải trình theo lô không
    select distinct on (v.ma_bravo) v.ma_bravo, v.ma_ncc, app_inventory._dong_sp(v.san_pham) as dong_sp,
           coalesce(v.nhom_san_pham = any(app_inventory._nhom_gt_theo_lo()), false) as theo_lo
    from shared.dm_vat_tu v
    order by v.ma_bravo, (coalesce(btrim(v.san_pham), '') = ''), v.san_pham
  ),
  r as (
    select x.*,
      case when m.theo_lo then app_inventory._khoa_lo(x.so_lo) else '' end as lo,
      case
        when x.nhom_trang_thai = 'HET_HAN' then array['het_han']
        when x.nhom_trang_thai = 'USABLE' then array_remove(array[
          case x.pl_hsd when 'Trên 06T' then 'hsd_6_12t' when 'Dưới 06T' then 'hsd_duoi_6t' end,
          case x.pl_ton when 'Trên 24T' then 'clc_tren_24t' when 'Trên 12T' then 'clc_tren_12t' end
        ], null)
      end as cac_loai
    from app_inventory._dong_ton_kho(p_cycledate, p_khoi) x
    left join m on m.ma_bravo = x.ma_bravo
    where x.so_luong <> 0
  ),
  g as (
    select l.loai, r.bu, r.nhom_sp, r.ma_bravo, coalesce(r.warehousecode, '') as kho, r.lo,
           min(r.ten_mat_hang) as ten_mat_hang,
           count(*) filter (where r.so_luong > 0) as so_lo,
           sum(r.so_luong) as so_luong,
           sum(r.gia_tri) as gia_tri,
           min(r.expirydate) filter (where r.so_luong > 0) as hsd_min,
           max(r.expirydate) filter (where r.so_luong > 0) as hsd_max,
           string_agg(distinct nullif(r.pl_hsd, ''), ', ') filter (where r.so_luong > 0) as pl_hsd,
           string_agg(distinct nullif(r.pl_ton, ''), ', ') filter (where r.so_luong > 0) as pl_ton
    from r
    cross join lateral unnest(r.cac_loai) as l(loai)
    group by l.loai, r.bu, r.nhom_sp, r.ma_bravo, coalesce(r.warehousecode, ''), r.lo
    having sum(r.so_luong) <> 0
  ),
  h as (  -- giá trị mã × kho (× lô) tính mỗi lô 1 lần dù lô thuộc nhiều loại (để cộng theo sản phẩm không trùng)
    select r.bu, r.nhom_sp, r.ma_bravo, coalesce(r.warehousecode, '') as kho, r.lo, sum(r.gia_tri) as gia_tri
    from r
    where cardinality(r.cac_loai) > 0
    group by r.bu, r.nhom_sp, r.ma_bravo, coalesce(r.warehousecode, ''), r.lo
  ),
  ncc as (  -- mã hàng NCC: stock cùng ngày, không có thì master shared.dm_vat_tu
    select distinct on (st.ma_bravo) st.ma_bravo, st.itemcode_ncc
    from app_order.stock st
    where st.cycledate = p_cycledate
      and st.ma_bravo in (select g.ma_bravo from g)
      and coalesce(st.itemcode_ncc, '') <> ''
    order by st.ma_bravo
  ),
  t as (  -- giải trình của tháng
    select gt.* from app_inventory.giai_trinh gt
    where gt.thang = date_trunc('month', p_cycledate)::date
  )
  select g.loai, g.bu, g.nhom_sp, g.ma_bravo, coalesce(ncc.itemcode_ncc, m.ma_ncc), g.kho, g.ten_mat_hang,
         g.so_lo, g.so_luong, g.gia_tri,
         case when tl.ma_bravo is not null then tl.noi_dung else t0.noi_dung end,
         case when tl.ma_bravo is not null then tl.thang_du_kien else t0.thang_du_kien end,
         case when tl.ma_bravo is not null then tl.nguoi_cap_nhat else t0.nguoi_cap_nhat end,
         case when tl.ma_bravo is not null then tl.cap_nhat_luc else t0.cap_nhat_luc end,
         coalesce(case when tl.ma_bravo is not null then tl.canh_bao else t0.canh_bao end, false),
         m.dong_sp, h.gia_tri, g.lo, tl.ma_bravo is not null,
         g.hsd_min, g.hsd_max, g.pl_hsd, g.pl_ton
  from g
  left join ncc on ncc.ma_bravo = g.ma_bravo
  left join m on m.ma_bravo = g.ma_bravo
  left join h on h.bu = g.bu and h.nhom_sp = g.nhom_sp and h.ma_bravo = g.ma_bravo and h.kho = g.kho and h.lo = g.lo
  left join t tl on g.lo <> '' and tl.loai = g.loai and tl.ma_bravo = g.ma_bravo and tl.kho = g.kho and tl.so_lo = g.lo
  left join t t0 on t0.loai = g.loai and t0.ma_bravo = g.ma_bravo and t0.kho = g.kho and t0.so_lo = ''
  order by g.loai, g.bu, g.nhom_sp, g.gia_tri desc;
$$;

revoke all on function app_inventory.tong_hop_giai_trinh(date, text) from public, anon, authenticated;
grant execute on function app_inventory.tong_hop_giai_trinh(date, text) to service_role;

notify pgrst, 'reload schema';

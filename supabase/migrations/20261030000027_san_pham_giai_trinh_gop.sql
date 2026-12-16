-- =====================================================================
--  Top 10 sản phẩm ở "Cần chú ý" (tab Báo cáo giải trình) và màn chi tiết gộp mọi loại.
--  1. app_inventory._dong_sp: dòng sản phẩm = dm_vat_tu.san_pham bỏ hậu tố ", phải" / ", trái"
--     (cùng quy tắc với 20261030000026_chi_tiet_dong_sp.sql).
--  2. tong_hop_giai_trinh thêm dong_sp và gia_tri_hop: giá trị của mã × kho tính mỗi lô một lần
--     dù lô thuộc nhiều loại (vd vừa HSD dưới 6T vừa tồn trên 24T), để cộng theo sản phẩm không trùng.
--  3. chi_tiet thêm p_dong_sp ('' = mã chưa có dòng sản phẩm) và p_cot = 'can_gt': mọi lô thuộc
--     ít nhất một loại phải giải trình, mỗi lô một dòng. Lọc trước khi cắt 5.000 dòng.
--  4. luu_giai_trinh_nhieu_loai: ghi cùng nội dung cho nhiều (loại, mã, kho) trong một transaction,
--     mỗi loại gọi luu_giai_trinh nên quy tắc liên kết HSD - CLC cùng lô (0017) vẫn áp dụng.
--  Đổi kiểu trả về / tham số nên drop rồi tạo lại.
-- =====================================================================

create or replace function app_inventory._dong_sp(p_san_pham text)
returns text
language sql immutable
set search_path = ''
as $$
  select nullif(btrim(regexp_replace(p_san_pham, ',\s*(phải|trái)\s*$', '', 'i')), '');
$$;

-- ---------- 2. tong_hop_giai_trinh ----------
drop function if exists app_inventory.tong_hop_giai_trinh(date, text);

create or replace function app_inventory.tong_hop_giai_trinh(p_cycledate date, p_khoi text)
 RETURNS TABLE(loai text, bu text, nhom_sp text, ma_bravo text, ma_ncc text, kho text, ten_mat_hang text, so_lo bigint, so_luong numeric, gia_tri numeric, noi_dung text, thang_du_kien date, nguoi_cap_nhat text, cap_nhat_luc timestamp with time zone, canh_bao boolean,
   dong_sp text, gia_tri_hop numeric)
language sql stable security definer
set search_path = ''
as $$
  with r as (
    select x.*,
      case
        when x.nhom_trang_thai = 'HET_HAN' then array['het_han']
        when x.nhom_trang_thai = 'USABLE' then array_remove(array[
          case x.pl_hsd when 'Trên 06T' then 'hsd_6_12t' when 'Dưới 06T' then 'hsd_duoi_6t' end,
          case x.pl_ton when 'Trên 24T' then 'clc_tren_24t' when 'Trên 12T' then 'clc_tren_12t' end
        ], null)
      end as cac_loai
    from app_inventory._dong_ton_kho(p_cycledate, p_khoi) x
    where x.so_luong <> 0
  ),
  g as (
    select l.loai, r.bu, r.nhom_sp, r.ma_bravo, coalesce(r.warehousecode, '') as kho,
           min(r.ten_mat_hang) as ten_mat_hang,
           count(*) filter (where r.so_luong > 0) as so_lo,
           sum(r.so_luong) as so_luong,
           sum(r.gia_tri) as gia_tri
    from r
    cross join lateral unnest(r.cac_loai) as l(loai)
    group by l.loai, r.bu, r.nhom_sp, r.ma_bravo, coalesce(r.warehousecode, '')
    having sum(r.so_luong) <> 0
  ),
  h as (  -- giá trị mã × kho tính mỗi lô 1 lần dù lô thuộc nhiều loại (để cộng theo sản phẩm không trùng)
    select r.bu, r.nhom_sp, r.ma_bravo, coalesce(r.warehousecode, '') as kho, sum(r.gia_tri) as gia_tri
    from r
    where cardinality(r.cac_loai) > 0
    group by r.bu, r.nhom_sp, r.ma_bravo, coalesce(r.warehousecode, '')
  ),
  dsp as (
    select distinct on (v.ma_bravo) v.ma_bravo, v.ma_ncc, app_inventory._dong_sp(v.san_pham) as dong_sp
    from shared.dm_vat_tu v
    where v.ma_bravo in (select g.ma_bravo from g)
    order by v.ma_bravo, (coalesce(btrim(v.san_pham), '') = ''), v.san_pham
  ),
  ncc as (  -- mã hàng NCC: stock cùng ngày, không có thì master shared.dm_vat_tu
    select distinct on (st.ma_bravo) st.ma_bravo, st.itemcode_ncc
    from app_order.stock st
    where st.cycledate = p_cycledate
      and st.ma_bravo in (select g.ma_bravo from g)
      and coalesce(st.itemcode_ncc, '') <> ''
    order by st.ma_bravo
  )
  select g.loai, g.bu, g.nhom_sp, g.ma_bravo, coalesce(ncc.itemcode_ncc, vt.ma_ncc), g.kho, g.ten_mat_hang,
         g.so_lo, g.so_luong, g.gia_tri,
         t.noi_dung, t.thang_du_kien, t.nguoi_cap_nhat, t.cap_nhat_luc, coalesce(t.canh_bao, false),
         vt.dong_sp, h.gia_tri
  from g
  left join ncc on ncc.ma_bravo = g.ma_bravo
  left join dsp vt on vt.ma_bravo = g.ma_bravo
  left join h on h.bu = g.bu and h.nhom_sp = g.nhom_sp and h.ma_bravo = g.ma_bravo and h.kho = g.kho
  left join app_inventory.giai_trinh t
    on t.thang = date_trunc('month', p_cycledate)::date
   and t.loai = g.loai
   and t.ma_bravo = g.ma_bravo
   and t.kho = g.kho
  order by g.loai, g.bu, g.nhom_sp, g.gia_tri desc;
$$;

revoke all on function app_inventory.tong_hop_giai_trinh(date, text) from public, anon, authenticated;
grant execute on function app_inventory.tong_hop_giai_trinh(date, text) to service_role;

-- ---------- 3. chi_tiet ----------
drop function if exists app_inventory.chi_tiet(date, text, text, text, text);

create or replace function app_inventory.chi_tiet(
  p_cycledate date, p_khoi text,
  p_bu text default null, p_nhom_sp text default null, p_cot text default null,
  p_dong_sp text default null
)
returns table (
  ma_bravo text, ma_ncc text, ten_mat_hang text, bu text, nhom_sp text, hang text,
  warehousecode text, mien text, so_lo text, serialcode text, expirydate date,
  so_luong numeric, don_gia numeric, gia_tri numeric,
  pl_kho text, pl_hsd text, pl_ton text, nhom_trang_thai text, dong_sp text
)
language sql stable security definer
set search_path = ''
as $$
  with dsp as (  -- master: mã NCC dự phòng và dòng sản phẩm, mỗi mã 1 dòng (ưu tiên dòng có san_pham)
    select distinct on (v.ma_bravo) v.ma_bravo, v.ma_ncc, app_inventory._dong_sp(v.san_pham) as dong_sp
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
  )
  select g.ma_bravo, coalesce(ncc.itemcode_ncc, vt.ma_ncc), g.ten_mat_hang, g.bu, g.nhom_sp, g.hang,
         g.warehousecode, g.mien, g.so_lo, g.serialcode, g.expirydate,
         g.so_luong, g.don_gia, g.gia_tri,
         g.pl_kho, g.pl_hsd, g.pl_ton, g.nhom_trang_thai, vt.dong_sp
  from g
  left join ncc on ncc.ma_bravo = g.ma_bravo
  left join dsp vt on vt.ma_bravo = g.ma_bravo
  order by g.gia_tri desc nulls last;
$$;

alter function app_inventory.chi_tiet(date, text, text, text, text, text) set enable_nestloop = off;

revoke all on function app_inventory.chi_tiet(date, text, text, text, text, text) from public, anon, authenticated;
grant execute on function app_inventory.chi_tiet(date, text, text, text, text, text) to service_role;

-- ---------- 4. luu_giai_trinh_nhieu_loai ----------
-- p_loai, p_ma_bravo, p_kho: mảng song song, mỗi phần tử là một đích ghi (loại, mã, kho).
create or replace function app_inventory.luu_giai_trinh_nhieu_loai(
  p_cycledate date, p_loai text[], p_ma_bravo text[], p_kho text[],
  p_noi_dung text, p_nguoi text, p_thang_du_kien date default null, p_canh_bao boolean default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loai text;
  v_ma text[];
  v_kho text[];
  v_n int := 0;
begin
  if coalesce(cardinality(p_loai), 0) = 0 then
    return 0;
  end if;
  if cardinality(p_loai) <> coalesce(cardinality(p_ma_bravo), 0) or cardinality(p_loai) <> coalesce(cardinality(p_kho), 0) then
    raise exception 'Danh sách loại, mã hàng, kho không khớp nhau. Tải lại trang (F5) rồi thử lại.';
  end if;
  for v_loai in select distinct u.loai from unnest(p_loai) as u(loai) order by 1 loop
    select array_agg(u.ma), array_agg(u.kho) into v_ma, v_kho
    from unnest(p_loai, p_ma_bravo, p_kho) as u(loai, ma, kho)
    where u.loai = v_loai;
    v_n := v_n + app_inventory.luu_giai_trinh(p_cycledate, v_loai, v_ma, p_noi_dung, p_nguoi, p_thang_du_kien, v_kho, p_canh_bao);
  end loop;
  return v_n;
end;
$$;

revoke all on function app_inventory.luu_giai_trinh_nhieu_loai(date, text[], text[], text[], text, text, date, boolean) from public, anon, authenticated;
grant execute on function app_inventory.luu_giai_trinh_nhieu_loai(date, text[], text[], text[], text, text, date, boolean) to service_role;

notify pgrst, 'reload schema';

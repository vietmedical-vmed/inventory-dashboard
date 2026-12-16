-- =====================================================================
--  Giải trình theo từng lô cho nhóm của PM CTCH1 (Cột sống Ulrich, Khớp UOC, BXMCS theo
--  shared.dm_vat_tu.nhom_san_pham). Các nhóm khác giữ giải trình theo mã × kho.
--  1. giai_trinh thêm so_lo: '' = giải trình mức mã × kho (như cũ); khác '' = giải trình riêng
--     của 1 lô (số lô đã bỏ khoảng trắng 2 đầu, lô không số lưu '#'). Khoá chính thêm so_lo.
--     Lô chưa có giải trình riêng dùng giải trình mức mã × kho (nếu có).
--  2. luu_giai_trinh chỉ ghi / xoá mức mã × kho (so_lo = ''), như cũ.
--  3. luu_giai_trinh_lo: ghi cùng nội dung cho nhiều (loại, mã, kho, lô) trong một transaction.
--     Lô vừa cận date vừa chậm luân chuyển thì loại còn lại của chính lô đó ghi theo
--     (liên kết như 0017 nhưng ở mức lô). Quyền ghi (chỉ PM của nhóm) do inventory-api kiểm.
--  4. ds_giai_trinh trả thêm so_lo; tong_hop_giai_trinh tách dòng theo lô (cột lo) cho các nhóm
--     này; chi_tiet trả thêm nhom_gt_lo (nhóm danh mục khi mã giải trình theo lô).
--  5. nhom_gt_lo(mã[]): mã nào giải trình theo lô và thuộc nhóm nào (inventory-api dùng để kiểm quyền).
--  Đổi nhóm: sửa _nhom_gt_theo_lo().
-- =====================================================================

create or replace function app_inventory._nhom_gt_theo_lo()
returns text[]
language sql immutable
set search_path = ''
as $$
  select array['Cột sống Ulrich', 'Khớp UOC', 'BXMCS'];
$$;

-- Khoá lô trong giai_trinh: số lô bỏ khoảng trắng 2 đầu, lô không số = '#'
create or replace function app_inventory._khoa_lo(p_so_lo text)
returns text
language sql immutable
set search_path = ''
as $$
  select coalesce(nullif(btrim(p_so_lo), ''), '#');
$$;

-- ---------- 1. Bảng ----------
alter table app_inventory.giai_trinh add column if not exists so_lo text not null default '';
alter table app_inventory.giai_trinh drop constraint if exists giai_trinh_pkey;
alter table app_inventory.giai_trinh add primary key (thang, loai, ma_bravo, kho, so_lo);

-- ---------- 5. Mã giải trình theo lô ----------
create or replace function app_inventory.nhom_gt_lo(p_ma_bravo text[])
returns table (ma_bravo text, nhom text)
language sql stable security definer
set search_path = ''
as $$
  select distinct on (v.ma_bravo) v.ma_bravo, v.nhom_san_pham
  from shared.dm_vat_tu v
  where v.ma_bravo = any(p_ma_bravo)
    and v.nhom_san_pham = any(app_inventory._nhom_gt_theo_lo())
  order by v.ma_bravo, v.nhom_san_pham;
$$;

revoke all on function app_inventory.nhom_gt_lo(text[]) from public, anon, authenticated;
grant execute on function app_inventory.nhom_gt_lo(text[]) to service_role;

-- ---------- 4a. ds_giai_trinh ----------
drop function if exists app_inventory.ds_giai_trinh(date, text);

create or replace function app_inventory.ds_giai_trinh(p_cycledate date, p_loai text default null)
returns table (loai text, ma_bravo text, kho text, noi_dung text, thang_du_kien date, nguoi_cap_nhat text,
               cap_nhat_luc timestamp with time zone, canh_bao boolean, so_lo text)
language sql stable security definer
set search_path = ''
as $$
  select g.loai, g.ma_bravo, g.kho, g.noi_dung, g.thang_du_kien, g.nguoi_cap_nhat, g.cap_nhat_luc, g.canh_bao, g.so_lo
  from app_inventory.giai_trinh g
  where g.thang = date_trunc('month', p_cycledate)::date
    and (p_loai is null or g.loai = p_loai)
  order by g.loai, g.ma_bravo, g.kho, g.so_lo;
$$;

revoke all on function app_inventory.ds_giai_trinh(date, text) from public, anon, authenticated;
grant execute on function app_inventory.ds_giai_trinh(date, text) to service_role;

-- ---------- 2. luu_giai_trinh: chỉ mức mã × kho ----------
create or replace function app_inventory.luu_giai_trinh(p_cycledate date, p_loai text, p_ma_bravo text[], p_noi_dung text, p_nguoi text, p_thang_du_kien date DEFAULT NULL::date, p_kho text[] DEFAULT NULL::text[], p_canh_bao boolean DEFAULT NULL::boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_thang date := date_trunc('month', p_cycledate)::date;
  v_noi_dung text := nullif(btrim(coalesce(p_noi_dung, '')), '');
  v_du_kien date := date_trunc('month', p_thang_du_kien)::date;
  v_loai text[];
  v_ma text[];
  v_kho text[];
  v_n int;
begin
  if p_loai not in ('hsd_6_12t', 'hsd_duoi_6t', 'het_han', 'clc_tren_24t', 'clc_tren_12t') then
    raise exception 'Nhóm % không cần giải trình', p_loai;
  end if;
  if coalesce(cardinality(p_ma_bravo), 0) = 0 then
    return 0;
  end if;
  if p_kho is null or cardinality(p_kho) <> cardinality(p_ma_bravo) then
    raise exception 'Giải trình nay tách theo mã hàng × kho. Tải lại trang (F5) rồi thử lại.';
  end if;

  -- Đích ghi: các cặp mã × kho ở p_loai, cộng các nhóm liên kết (hết date không liên kết)
  select array_agg(d.loai), array_agg(d.ma_bravo), array_agg(d.kho)
  into v_loai, v_ma, v_kho
  from (
    select p_loai as loai, c.ma as ma_bravo, coalesce(c.kho, '') as kho
    from unnest(p_ma_bravo, p_kho) as c(ma, kho)
    where nullif(btrim(c.ma), '') is not null
    union
    select l.loai, l.ma_bravo, l.kho
    from app_inventory._loai_lien_ket(p_cycledate, p_loai, p_ma_bravo, p_kho) l
    where p_loai <> 'het_han'
  ) d;
  if v_ma is null then
    return 0;
  end if;

  if v_noi_dung is null then
    delete from app_inventory.giai_trinh g
    using unnest(v_loai, v_ma, v_kho) as d(loai, ma_bravo, kho)
    where g.thang = v_thang and g.loai = d.loai and g.ma_bravo = d.ma_bravo and g.kho = d.kho
      and g.so_lo = '';  -- chỉ mức mã × kho; giải trình riêng của lô giữ nguyên
    get diagnostics v_n = row_count;
    return v_n;
  end if;

  insert into app_inventory.giai_trinh as g (thang, loai, ma_bravo, kho, noi_dung, thang_du_kien, nguoi_cap_nhat, cap_nhat_luc, canh_bao)
  select distinct v_thang, d.loai, d.ma_bravo, d.kho, v_noi_dung, v_du_kien, p_nguoi, now(), coalesce(p_canh_bao, false)
  from unnest(v_loai, v_ma, v_kho) as d(loai, ma_bravo, kho)
  on conflict (thang, loai, ma_bravo, kho, so_lo) do update
    set noi_dung = excluded.noi_dung,
        thang_du_kien = excluded.thang_du_kien,
        nguoi_cap_nhat = excluded.nguoi_cap_nhat,
        cap_nhat_luc = excluded.cap_nhat_luc,
        -- client cũ không gửi p_canh_bao: giữ cờ đang có
        canh_bao = coalesce(p_canh_bao, g.canh_bao);
  get diagnostics v_n = row_count;
  return v_n;
end;
$function$;

-- ---------- 3. luu_giai_trinh_lo ----------
-- p_loai, p_ma_bravo, p_kho, p_so_lo: mảng song song, mỗi phần tử là một lô cần ghi ở một loại.
create or replace function app_inventory.luu_giai_trinh_lo(
  p_cycledate date, p_loai text[], p_ma_bravo text[], p_kho text[], p_so_lo text[],
  p_noi_dung text, p_nguoi text, p_thang_du_kien date default null, p_canh_bao boolean default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_thang date := date_trunc('month', p_cycledate)::date;
  v_noi_dung text := nullif(btrim(coalesce(p_noi_dung, '')), '');
  v_du_kien date := date_trunc('month', p_thang_du_kien)::date;
  v_n int;
begin
  if coalesce(cardinality(p_loai), 0) = 0 then
    return 0;
  end if;
  if cardinality(p_loai) <> coalesce(cardinality(p_ma_bravo), 0)
     or cardinality(p_loai) <> coalesce(cardinality(p_kho), 0)
     or cardinality(p_loai) <> coalesce(cardinality(p_so_lo), 0) then
    raise exception 'Danh sách loại, mã hàng, kho, lô không khớp nhau. Tải lại trang (F5) rồi thử lại.';
  end if;
  if exists (select 1 from unnest(p_loai) u(l)
             where u.l is null or u.l not in ('hsd_6_12t', 'hsd_duoi_6t', 'het_han', 'clc_tren_24t', 'clc_tren_12t')) then
    raise exception 'Có loại không cần giải trình';
  end if;

  create temp table if not exists _dich_lo (loai text, ma_bravo text, kho text, so_lo text) on commit drop;
  truncate _dich_lo;

  insert into _dich_lo
  select distinct u.loai, u.ma, coalesce(u.kho, ''), app_inventory._khoa_lo(u.lo)
  from unnest(p_loai, p_ma_bravo, p_kho, p_so_lo) as u(loai, ma, kho, lo)
  where nullif(btrim(u.ma), '') is not null;

  -- Liên kết trong chính lô: lô vừa cận date vừa chậm luân chuyển thì ghi cả loại còn lại.
  -- Đọc tồn kho mỗi khối một lần cho mọi mã cần ghi.
  insert into _dich_lo
  with kh as (
    select distinct dm.khoi from app_inventory.dm_hang_ton_kho dm
    where dm.ma_bravo in (select d.ma_bravo from _dich_lo d)
  ),
  lk as (
    select distinct t.ma_bravo, coalesce(t.warehousecode, '') as kho, app_inventory._khoa_lo(t.so_lo) as so_lo, l.loai2
    from kh
    cross join lateral app_inventory._dong_ton_kho(p_cycledate, kh.khoi) t
    cross join lateral unnest(array[
      case t.pl_hsd when 'Trên 06T' then 'hsd_6_12t' when 'Dưới 06T' then 'hsd_duoi_6t' end,
      case t.pl_ton when 'Trên 24T' then 'clc_tren_24t' when 'Trên 12T' then 'clc_tren_12t' end
    ]) as l(loai2)
    where t.ma_bravo in (select d.ma_bravo from _dich_lo d)
      and t.nhom_trang_thai = 'USABLE'
      and t.so_luong <> 0
      and l.loai2 is not null
  )
  select distinct lk.loai2, d.ma_bravo, d.kho, d.so_lo
  from _dich_lo d
  join lk on lk.ma_bravo = d.ma_bravo and lk.kho = d.kho and lk.so_lo = d.so_lo
  where d.loai <> 'het_han'
    and not exists (select 1 from _dich_lo e
                    where e.loai = lk.loai2 and e.ma_bravo = d.ma_bravo and e.kho = d.kho and e.so_lo = d.so_lo);

  if v_noi_dung is null then
    delete from app_inventory.giai_trinh g
    using _dich_lo d
    where g.thang = v_thang and g.loai = d.loai and g.ma_bravo = d.ma_bravo and g.kho = d.kho and g.so_lo = d.so_lo;
    get diagnostics v_n = row_count;
    return v_n;
  end if;

  insert into app_inventory.giai_trinh as g
    (thang, loai, ma_bravo, kho, so_lo, noi_dung, thang_du_kien, nguoi_cap_nhat, cap_nhat_luc, canh_bao)
  select distinct v_thang, d.loai, d.ma_bravo, d.kho, d.so_lo, v_noi_dung, v_du_kien, p_nguoi, now(), coalesce(p_canh_bao, false)
  from _dich_lo d
  on conflict (thang, loai, ma_bravo, kho, so_lo) do update
    set noi_dung = excluded.noi_dung,
        thang_du_kien = excluded.thang_du_kien,
        nguoi_cap_nhat = excluded.nguoi_cap_nhat,
        cap_nhat_luc = excluded.cap_nhat_luc,
        canh_bao = coalesce(p_canh_bao, g.canh_bao);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function app_inventory.luu_giai_trinh_lo(date, text[], text[], text[], text[], text, text, date, boolean) from public, anon, authenticated;
grant execute on function app_inventory.luu_giai_trinh_lo(date, text[], text[], text[], text[], text, text, date, boolean) to service_role;

-- ---------- 4b. tong_hop_giai_trinh: tách dòng theo lô cho nhóm giải trình theo lô ----------
-- lo: '' = dòng mã × kho (như cũ); khác '' = một lô (_khoa_lo). Giải trình của dòng lô: riêng của lô,
-- không có thì mức mã × kho. gt_rieng = giải trình đang hiện là của riêng lô.
drop function if exists app_inventory.tong_hop_giai_trinh(date, text);

create or replace function app_inventory.tong_hop_giai_trinh(p_cycledate date, p_khoi text)
returns table (
  loai text, bu text, nhom_sp text, ma_bravo text, ma_ncc text, kho text, ten_mat_hang text,
  so_lo bigint, so_luong numeric, gia_tri numeric,
  noi_dung text, thang_du_kien date, nguoi_cap_nhat text, cap_nhat_luc timestamp with time zone, canh_bao boolean,
  dong_sp text, gia_tri_hop numeric, lo text, gt_rieng boolean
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
           sum(r.gia_tri) as gia_tri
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
         m.dong_sp, h.gia_tri, g.lo, tl.ma_bravo is not null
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

-- ---------- 4c. chi_tiet: thêm nhom_gt_lo ----------
drop function if exists app_inventory.chi_tiet(date, text, text, text, text, text);

create or replace function app_inventory.chi_tiet(
  p_cycledate date, p_khoi text,
  p_bu text default null, p_nhom_sp text default null, p_cot text default null,
  p_dong_sp text default null
)
returns table (
  ma_bravo text, ma_ncc text, ten_mat_hang text, bu text, nhom_sp text, hang text,
  warehousecode text, mien text, so_lo text, serialcode text, expirydate date,
  so_luong numeric, don_gia numeric, gia_tri numeric,
  pl_kho text, pl_hsd text, pl_ton text, nhom_trang_thai text, dong_sp text,
  giay_phep text, loai_gp text, don_vi_gp text, co_giay_phep boolean, nhom_gt_lo text
)
language sql stable security definer
set search_path = ''
as $$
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
$$;

alter function app_inventory.chi_tiet(date, text, text, text, text, text) set enable_nestloop = off;

revoke all on function app_inventory.chi_tiet(date, text, text, text, text, text) from public, anon, authenticated;
grant execute on function app_inventory.chi_tiet(date, text, text, text, text, text) to service_role;

notify pgrst, 'reload schema';

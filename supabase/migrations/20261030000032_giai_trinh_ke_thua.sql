-- =====================================================================
--  Giải trình sang kỳ mới (kế thừa giải trình kỳ cũ).
--  Giải trình vẫn lưu theo tháng của snapshot (giai_trinh.thang). Khi sang tháng M:
--  1. Mã × kho (× lô) chưa có giải trình tháng M dùng giải trình gần nhất của các tháng trước
--     (cùng loại; không có thì cùng họ loại: cận date = HSD 6-12T + dưới 6T, chậm luân chuyển =
--     trên 24T + trên 12T, hết date riêng). Hàng 6-12T sang dưới 6T vẫn giữ giải trình.
--     - Tháng dự kiến từ tháng M trở đi: "giữ nguyên", tính là đã giải trình.
--     - Đã qua tháng dự kiến (tháng dự kiến < tháng M) hoặc trống mà hàng vẫn còn: "quá hạn", cần cập nhật,
--       không tính là đã giải trình. Nội dung cũ trả ở cột noi_dung_cu.
--  2. Giải trình kỳ trước mà kỳ này hàng không còn trong loại đó: "đã thực hiện" (RPC gt_da_xu_ly).
--  3. Mã × kho (× lô) kỳ trước không phải giải trình ở họ loại đó (vd HSD trên 12T sang 6-12T):
--     moi_phat_sinh = true (kỳ trước = snapshot mới nhất của tháng trước).
--  4. Xoá giải trình ở tháng M khi còn giải trình kế thừa: ghi dòng chặn (noi_dung = '') để không
--     kế thừa lại. Dòng chặn không hiện ở đâu.
--  5. Log mọi lần ghi / sửa / xoá: app_inventory.giai_trinh_log (trigger), gồm nội dung trước đó
--     (kể cả giải trình kế thừa từ tháng trước và cờ quá hạn).
-- =====================================================================

-- ---------- Họ loại ----------
create or replace function app_inventory._loai_cung_ho(p_loai text)
returns text[]
language sql immutable
set search_path = ''
as $$
  select case
    when p_loai in ('hsd_6_12t', 'hsd_duoi_6t') then array['hsd_6_12t', 'hsd_duoi_6t']
    when p_loai in ('clc_tren_24t', 'clc_tren_12t') then array['clc_tren_24t', 'clc_tren_12t']
    else array[p_loai]
  end;
$$;

create or replace function app_inventory._ho_loai(p_loai text)
returns text
language sql immutable
set search_path = ''
as $$
  select case
    when p_loai in ('hsd_6_12t', 'hsd_duoi_6t') then 'hsd'
    when p_loai in ('clc_tren_24t', 'clc_tren_12t') then 'clc'
    else p_loai
  end;
$$;

-- ---------- Kỳ trước: snapshot mới nhất của tháng trước tháng của p_cycledate ----------
create or replace function app_inventory._ky_truoc_gt(p_cycledate date)
returns date
language sql stable
set search_path = ''
as $$
  select max(st.cycledate) from app_order.stock st
  where st.cycledate < date_trunc('month', p_cycledate)::date
    and st.cycledate >= (date_trunc('month', p_cycledate) - interval '1 month')::date;
$$;

-- ---------- Tập mã × kho (× lô) cần giải trình của một snapshot ----------
create or replace function app_inventory._tap_can_gt(p_cycledate date, p_khoi text)
returns table (loai text, bu text, nhom_sp text, ma_bravo text, kho text, lo text, ten_mat_hang text, gia_tri numeric)
language sql stable
set search_path = ''
as $$
  with m as (
    select distinct on (v.ma_bravo) v.ma_bravo,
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
  )
  select l.loai, r.bu, r.nhom_sp, r.ma_bravo, coalesce(r.warehousecode, ''), r.lo,
         min(r.ten_mat_hang), sum(r.gia_tri)
  from r
  cross join lateral unnest(r.cac_loai) as l(loai)
  group by l.loai, r.bu, r.nhom_sp, r.ma_bravo, coalesce(r.warehousecode, ''), r.lo
  having sum(r.so_luong) <> 0;
$$;

-- ---------- Giải trình hiệu lực của tháng (kể cả kế thừa) ----------
-- nguon: 'ky_nay' (ghi ở tháng p_thang) / 'ke_thua' (gần nhất trước tháng p_thang).
-- qua_han: kế thừa mà tháng dự kiến < p_thang (quá hạn tính từ tháng sau tháng dự kiến) hoặc trống.
-- *_cu: giải trình gần nhất trước tháng p_thang (với dòng ky_nay: để biết đã cập nhật hay giữ nguyên).
create or replace function app_inventory._gt_hieu_luc(p_thang date)
returns table (
  loai text, ma_bravo text, kho text, so_lo text,
  noi_dung text, thang_du_kien date, nguoi_cap_nhat text, cap_nhat_luc timestamp with time zone, canh_bao boolean,
  thang_gt date, nguon text, qua_han boolean,
  noi_dung_cu text, thang_du_kien_cu date, thang_gt_cu date
)
language sql stable
set search_path = ''
as $$
  with ky as (
    select g.* from app_inventory.giai_trinh g
    where g.thang = date_trunc('month', p_thang)::date
  ),
  cu0 as (  -- mỗi loại đích: dòng gần nhất trước tháng (ưu tiên cùng loại), kể cả dòng chặn
    select distinct on (l.loai, g.ma_bravo, g.kho, g.so_lo)
           l.loai, g.ma_bravo, g.kho, g.so_lo, g.noi_dung, g.thang_du_kien, g.nguoi_cap_nhat,
           g.cap_nhat_luc, g.canh_bao, g.thang
    from app_inventory.giai_trinh g
    cross join lateral unnest(app_inventory._loai_cung_ho(g.loai)) as l(loai)
    where g.thang < date_trunc('month', p_thang)::date
    order by l.loai, g.ma_bravo, g.kho, g.so_lo, g.thang desc, (g.loai = l.loai) desc, g.cap_nhat_luc desc
  ),
  cu as (select * from cu0 where cu0.noi_dung <> '')
  select k.loai, k.ma_bravo, k.kho, k.so_lo, k.noi_dung, k.thang_du_kien, k.nguoi_cap_nhat, k.cap_nhat_luc,
         k.canh_bao, k.thang, 'ky_nay', false, c.noi_dung, c.thang_du_kien, c.thang
  from ky k
  left join cu c on c.loai = k.loai and c.ma_bravo = k.ma_bravo and c.kho = k.kho and c.so_lo = k.so_lo
  where k.noi_dung <> ''
  union all
  select c.loai, c.ma_bravo, c.kho, c.so_lo, c.noi_dung, c.thang_du_kien, c.nguoi_cap_nhat, c.cap_nhat_luc,
         c.canh_bao, c.thang, 'ke_thua',
         c.thang_du_kien is null or c.thang_du_kien < date_trunc('month', p_thang)::date,
         null, null, null
  from cu c
  where not exists (select 1 from ky k
                    where k.loai = c.loai and k.ma_bravo = c.ma_bravo and k.kho = c.kho and k.so_lo = c.so_lo);
$$;

-- ---------- Log ----------
create table if not exists app_inventory.giai_trinh_log (
  id                 bigint generated always as identity primary key,
  luc                timestamptz not null default now(),
  thao_tac           text not null,  -- them / cap_nhat_ke_thua / sua / xoa
  thang              date not null,
  loai               text not null,
  ma_bravo           text not null,
  kho                text not null,
  so_lo              text not null,
  noi_dung_cu        text,
  thang_du_kien_cu   date,
  thang_gt_cu        date,           -- tháng của giải trình cũ (khác thang = kế thừa)
  qua_han_cu         boolean,        -- giải trình cũ đã tới tháng dự kiến
  noi_dung_moi       text,
  thang_du_kien_moi  date,
  canh_bao_moi       boolean,
  nguoi              text
);
create index if not exists giai_trinh_log_khoa on app_inventory.giai_trinh_log (ma_bravo, kho, thang);
alter table app_inventory.giai_trinh_log enable row level security;
revoke all on table app_inventory.giai_trinh_log from public, anon, authenticated;
grant select, insert on table app_inventory.giai_trinh_log to service_role;

create or replace function app_inventory._giai_trinh_ghi_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cu record;
begin
  if tg_op = 'INSERT' then
    if new.noi_dung = '' then  -- dòng chặn: đã log khi xoá
      return null;
    end if;
    select g.noi_dung, g.thang_du_kien, g.thang into v_cu
    from app_inventory.giai_trinh g
    where g.thang < new.thang and g.loai = any(app_inventory._loai_cung_ho(new.loai))
      and g.ma_bravo = new.ma_bravo and g.kho = new.kho and g.so_lo = new.so_lo
    order by g.thang desc, (g.loai = new.loai) desc, g.cap_nhat_luc desc
    limit 1;
    if v_cu.noi_dung = '' then
      v_cu := null;
    end if;
    insert into app_inventory.giai_trinh_log
      (thao_tac, thang, loai, ma_bravo, kho, so_lo, noi_dung_cu, thang_du_kien_cu, thang_gt_cu, qua_han_cu,
       noi_dung_moi, thang_du_kien_moi, canh_bao_moi, nguoi)
    values (case when v_cu.noi_dung is null then 'them' else 'cap_nhat_ke_thua' end,
            new.thang, new.loai, new.ma_bravo, new.kho, new.so_lo,
            v_cu.noi_dung, v_cu.thang_du_kien, v_cu.thang,
            case when v_cu.noi_dung is null then null else v_cu.thang_du_kien is null or v_cu.thang_du_kien < new.thang end,
            new.noi_dung, new.thang_du_kien, new.canh_bao, new.nguoi_cap_nhat);
    return null;
  elsif tg_op = 'UPDATE' then
    if new.noi_dung is not distinct from old.noi_dung
       and new.thang_du_kien is not distinct from old.thang_du_kien
       and new.canh_bao is not distinct from old.canh_bao then
      return null;
    end if;
    insert into app_inventory.giai_trinh_log
      (thao_tac, thang, loai, ma_bravo, kho, so_lo, noi_dung_cu, thang_du_kien_cu, thang_gt_cu, qua_han_cu,
       noi_dung_moi, thang_du_kien_moi, canh_bao_moi, nguoi)
    values (case when old.noi_dung = '' then 'them' else 'sua' end,
            new.thang, new.loai, new.ma_bravo, new.kho, new.so_lo,
            nullif(old.noi_dung, ''), old.thang_du_kien, case when old.noi_dung <> '' then old.thang end, false,
            new.noi_dung, new.thang_du_kien, new.canh_bao, new.nguoi_cap_nhat);
    return null;
  else  -- DELETE
    if old.noi_dung <> '' then
      insert into app_inventory.giai_trinh_log
        (thao_tac, thang, loai, ma_bravo, kho, so_lo, noi_dung_cu, thang_du_kien_cu, thang_gt_cu, qua_han_cu,
         noi_dung_moi, thang_du_kien_moi, canh_bao_moi, nguoi)
      values ('xoa', old.thang, old.loai, old.ma_bravo, old.kho, old.so_lo,
              old.noi_dung, old.thang_du_kien, old.thang, false, null, null, null,
              nullif(current_setting('app_inventory.nguoi', true), ''));
    end if;
    -- Còn giải trình kế thừa từ tháng trước: ghi dòng chặn để xoá có tác dụng ở tháng này
    if exists (
      select 1 from (
        select g.noi_dung from app_inventory.giai_trinh g
        where g.thang < old.thang and g.loai = any(app_inventory._loai_cung_ho(old.loai))
          and g.ma_bravo = old.ma_bravo and g.kho = old.kho and g.so_lo = old.so_lo
        order by g.thang desc, (g.loai = old.loai) desc, g.cap_nhat_luc desc
        limit 1
      ) c where c.noi_dung <> ''
    ) then
      insert into app_inventory.giai_trinh
        (thang, loai, ma_bravo, kho, so_lo, noi_dung, thang_du_kien, nguoi_cap_nhat, cap_nhat_luc, canh_bao)
      values (old.thang, old.loai, old.ma_bravo, old.kho, old.so_lo, '', null, old.nguoi_cap_nhat, now(), false)
      on conflict (thang, loai, ma_bravo, kho, so_lo) do nothing;
    end if;
    return null;
  end if;
end;
$$;

drop trigger if exists giai_trinh_log on app_inventory.giai_trinh;
create trigger giai_trinh_log
after insert or update or delete on app_inventory.giai_trinh
for each row execute function app_inventory._giai_trinh_ghi_log();

-- ---------- ds_giai_trinh: thêm giải trình kế thừa chưa quá hạn ----------
drop function if exists app_inventory.ds_giai_trinh(date, text);

create or replace function app_inventory.ds_giai_trinh(p_cycledate date, p_loai text default null)
returns table (loai text, ma_bravo text, kho text, noi_dung text, thang_du_kien date, nguoi_cap_nhat text,
               cap_nhat_luc timestamp with time zone, canh_bao boolean, so_lo text,
               ke_thua boolean, thang_gt date)
language sql stable security definer
set search_path = ''
as $$
  select e.loai, e.ma_bravo, e.kho, e.noi_dung, e.thang_du_kien, e.nguoi_cap_nhat, e.cap_nhat_luc, e.canh_bao, e.so_lo,
         e.nguon = 'ke_thua', e.thang_gt
  from app_inventory._gt_hieu_luc(p_cycledate) e
  where (p_loai is null or e.loai = p_loai)
    and not e.qua_han
  order by e.loai, e.ma_bravo, e.kho, e.so_lo;
$$;

revoke all on function app_inventory.ds_giai_trinh(date, text) from public, anon, authenticated;
grant execute on function app_inventory.ds_giai_trinh(date, text) to service_role;

-- ---------- tong_hop_giai_trinh: kế thừa, trạng thái kỳ, mới phát sinh ----------
-- Thân như migration 0031; giải trình lấy từ _gt_hieu_luc. Cột thêm:
--   trang_thai_gt: chua / moi (giải trình lần đầu ở kỳ này) / cap_nhat (kỳ này sửa giải trình cũ) /
--                  giu (kế thừa chưa tới hạn, hoặc kỳ này ghi lại y nguyên) / qua_han (kế thừa đã tới hạn,
--                  noi_dung = null để không tính là đã giải trình)
--   thang_gt: tháng của giải trình đang dùng; noi_dung_cu, thang_du_kien_cu, thang_gt_cu: giải trình cũ
--   moi_phat_sinh: kỳ trước mã × kho (× lô) không phải giải trình ở họ loại này
drop function if exists app_inventory.tong_hop_giai_trinh(date, text);

create or replace function app_inventory.tong_hop_giai_trinh(p_cycledate date, p_khoi text)
returns table (
  loai text, bu text, nhom_sp text, ma_bravo text, ma_ncc text, kho text, ten_mat_hang text,
  so_lo bigint, so_luong numeric, gia_tri numeric,
  noi_dung text, thang_du_kien date, nguoi_cap_nhat text, cap_nhat_luc timestamp with time zone, canh_bao boolean,
  dong_sp text, gia_tri_hop numeric, lo text, gt_rieng boolean,
  hsd_min date, hsd_max date, pl_hsd text, pl_ton text,
  trang_thai_gt text, thang_gt date, noi_dung_cu text, thang_du_kien_cu date, thang_gt_cu date,
  moi_phat_sinh boolean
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
  t as materialized (  -- giải trình hiệu lực của tháng (kể cả kế thừa)
    select e.* from app_inventory._gt_hieu_luc(p_cycledate) e
  ),
  kt as (select app_inventory._ky_truoc_gt(p_cycledate) as cd),
  pv as materialized (  -- kỳ trước: mã × kho (× lô) cần giải trình theo họ loại
    select distinct app_inventory._ho_loai(x.loai) as ho, x.ma_bravo, x.kho, x.lo
    from kt cross join lateral app_inventory._tap_can_gt(kt.cd, p_khoi) x
    where kt.cd is not null
  )
  select g.loai, g.bu, g.nhom_sp, g.ma_bravo, coalesce(ncc.itemcode_ncc, m.ma_ncc), g.kho, g.ten_mat_hang,
         g.so_lo, g.so_luong, g.gia_tri,
         case when not e.qua_han then e.noi_dung end,
         case when not e.qua_han then e.thang_du_kien end,
         case when not e.qua_han then e.nguoi_cap_nhat end,
         case when not e.qua_han then e.cap_nhat_luc end,
         coalesce(e.canh_bao, false),
         m.dong_sp, h.gia_tri, g.lo, coalesce(e.so_lo <> '' and not e.qua_han, false),
         g.hsd_min, g.hsd_max, g.pl_hsd, g.pl_ton,
         case
           when e.loai is null then 'chua'
           when e.qua_han then 'qua_han'
           when e.nguon = 'ke_thua' then 'giu'
           when e.noi_dung_cu is null then 'moi'
           when lower(btrim(e.noi_dung)) = lower(btrim(e.noi_dung_cu))
                and e.thang_du_kien is not distinct from e.thang_du_kien_cu then 'giu'
           else 'cap_nhat'
         end,
         e.thang_gt,
         case when e.qua_han then e.noi_dung else e.noi_dung_cu end,
         case when e.qua_han then e.thang_du_kien else e.thang_du_kien_cu end,
         case when e.qua_han then e.thang_gt else e.thang_gt_cu end,
         (select kt.cd from kt) is not null
           and not exists (select 1 from pv
                           where pv.ho = app_inventory._ho_loai(g.loai) and pv.ma_bravo = g.ma_bravo
                             and pv.kho = g.kho and pv.lo = g.lo)
  from g
  left join ncc on ncc.ma_bravo = g.ma_bravo
  left join m on m.ma_bravo = g.ma_bravo
  left join h on h.bu = g.bu and h.nhom_sp = g.nhom_sp and h.ma_bravo = g.ma_bravo and h.kho = g.kho and h.lo = g.lo
  -- giải trình của dòng: kỳ này trước kế thừa; trong cùng nguồn, riêng của lô trước mức mã × kho
  left join lateral (
    select t.* from t
    where t.loai = g.loai and t.ma_bravo = g.ma_bravo and t.kho = g.kho
      and (t.so_lo = '' or (g.lo <> '' and t.so_lo = g.lo))
    order by (t.nguon = 'ky_nay') desc, (t.so_lo <> '') desc
    limit 1
  ) e on true
  order by g.loai, g.bu, g.nhom_sp, g.gia_tri desc;
$$;

revoke all on function app_inventory.tong_hop_giai_trinh(date, text) from public, anon, authenticated;
grant execute on function app_inventory.tong_hop_giai_trinh(date, text) to service_role;

-- ---------- gt_da_xu_ly: giải trình kỳ trước, kỳ này hàng không còn trong họ loại đó ----------
-- ket_qua: da_xu_ly (mã × kho (× lô) không còn ở loại nào phải giải trình) /
--          chuyen_loai (còn nhưng sang họ loại khác, vd cận date thành hết date).
-- gia_tri: giá trị ở kỳ trước (triệu VNĐ).
create or replace function app_inventory.gt_da_xu_ly(p_cycledate date, p_khoi text)
returns table (
  loai text, bu text, nhom_sp text, ma_bravo text, kho text, lo text, ten_mat_hang text, gia_tri numeric,
  noi_dung text, thang_du_kien date, nguoi_cap_nhat text, thang_gt date, ket_qua text, ky_truoc date
)
language sql stable security definer
set search_path = ''
as $$
  with kt as (select app_inventory._ky_truoc_gt(p_cycledate) as cd),
  pv as materialized (
    select x.* from kt cross join lateral app_inventory._tap_can_gt(kt.cd, p_khoi) x
    where kt.cd is not null
  ),
  nay as materialized (
    select distinct app_inventory._ho_loai(x.loai) as ho, x.ma_bravo, x.kho, x.lo
    from app_inventory._tap_can_gt(p_cycledate, p_khoi) x
  ),
  t as materialized (
    select e.* from app_inventory._gt_hieu_luc((select kt.cd from kt)) e
    where (select kt.cd from kt) is not null
  )
  select pv.loai, pv.bu, pv.nhom_sp, pv.ma_bravo, pv.kho, pv.lo, pv.ten_mat_hang, pv.gia_tri,
         e.noi_dung, e.thang_du_kien, e.nguoi_cap_nhat, e.thang_gt,
         case when exists (select 1 from nay where nay.ma_bravo = pv.ma_bravo and nay.kho = pv.kho and nay.lo = pv.lo)
              then 'chuyen_loai' else 'da_xu_ly' end,
         (select kt.cd from kt)
  from pv
  join lateral (
    select t.* from t
    where t.loai = pv.loai and t.ma_bravo = pv.ma_bravo and t.kho = pv.kho
      and (t.so_lo = '' or (pv.lo <> '' and t.so_lo = pv.lo))
    order by (t.nguon = 'ky_nay') desc, (t.so_lo <> '') desc
    limit 1
  ) e on true
  where not exists (select 1 from nay
                    where nay.ho = app_inventory._ho_loai(pv.loai) and nay.ma_bravo = pv.ma_bravo
                      and nay.kho = pv.kho and nay.lo = pv.lo)
  order by pv.gia_tri desc;
$$;

revoke all on function app_inventory.gt_da_xu_ly(date, text) from public, anon, authenticated;
grant execute on function app_inventory.gt_da_xu_ly(date, text) to service_role;

revoke all on function app_inventory._gt_hieu_luc(date) from public, anon, authenticated;
revoke all on function app_inventory._tap_can_gt(date, text) from public, anon, authenticated;
revoke all on function app_inventory._ky_truoc_gt(date) from public, anon, authenticated;

notify pgrst, 'reload schema';

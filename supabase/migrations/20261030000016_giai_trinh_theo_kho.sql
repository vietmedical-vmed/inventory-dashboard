-- =====================================================================
--  Giải trình theo mã hàng × kho (trước đây theo mã hàng, chung cho mọi kho).
--  Khoá: (thang, loai, ma_bravo, kho). kho = warehousecode của dòng tồn.
--
--  Giải trình cũ (kho = '') được chép sang từng kho mà mã đó đang có trong cùng nhóm
--  ở snapshot cuối của tháng đó, rồi xoá bản chung. Bản nào không tìm thấy kho nào
--  thì giữ nguyên với kho = '' (không hiện ở đâu, chỉ để không mất dữ liệu).
--
--  luu_giai_trinh nhận thêm p_kho (mảng cùng độ dài p_ma_bravo, phần tử i là kho của
--  mã i). Client cũ không gửi p_kho thì báo lỗi để người dùng tải lại trang, không
--  ghi nhầm cho cả mã.
-- =====================================================================

-- ---------- Bảng ----------
alter table app_inventory.giai_trinh add column if not exists kho text not null default '';
alter table app_inventory.giai_trinh drop constraint if exists giai_trinh_pkey;
alter table app_inventory.giai_trinh add primary key (thang, loai, ma_bravo, kho);

-- ---------- Đọc giải trình của 1 tháng ----------
drop function if exists app_inventory.ds_giai_trinh(date, text);
create function app_inventory.ds_giai_trinh(p_cycledate date, p_loai text default null)
returns table (
  loai text, ma_bravo text, kho text, noi_dung text, thang_du_kien date,
  nguoi_cap_nhat text, cap_nhat_luc timestamptz
)
language sql stable security definer
set search_path = ''
as $$
  select g.loai, g.ma_bravo, g.kho, g.noi_dung, g.thang_du_kien, g.nguoi_cap_nhat, g.cap_nhat_luc
  from app_inventory.giai_trinh g
  where g.thang = date_trunc('month', p_cycledate)::date
    and (p_loai is null or g.loai = p_loai)
  order by g.loai, g.ma_bravo, g.kho;
$$;

-- ---------- Ghi cùng nội dung cho nhiều cặp mã × kho; nội dung rỗng = xoá ----------
drop function if exists app_inventory.luu_giai_trinh(date, text, text[], text, text, date);
create function app_inventory.luu_giai_trinh(
  p_cycledate date, p_loai text, p_ma_bravo text[], p_noi_dung text, p_nguoi text,
  p_thang_du_kien date default null, p_kho text[] default null
)
returns int
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_thang date := date_trunc('month', p_cycledate)::date;
  v_noi_dung text := nullif(btrim(coalesce(p_noi_dung, '')), '');
  v_du_kien date := date_trunc('month', p_thang_du_kien)::date;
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

  if v_noi_dung is null then
    delete from app_inventory.giai_trinh g
    using unnest(p_ma_bravo, p_kho) as c(ma, kho)
    where g.thang = v_thang and g.loai = p_loai and g.ma_bravo = c.ma and g.kho = coalesce(c.kho, '');
    get diagnostics v_n = row_count;
    return v_n;
  end if;

  insert into app_inventory.giai_trinh as g (thang, loai, ma_bravo, kho, noi_dung, thang_du_kien, nguoi_cap_nhat, cap_nhat_luc)
  select distinct v_thang, p_loai, c.ma, coalesce(c.kho, ''), v_noi_dung, v_du_kien, p_nguoi, now()
  from unnest(p_ma_bravo, p_kho) as c(ma, kho)
  where nullif(btrim(c.ma), '') is not null
  on conflict (thang, loai, ma_bravo, kho) do update
    set noi_dung = excluded.noi_dung,
        thang_du_kien = excluded.thang_du_kien,
        nguoi_cap_nhat = excluded.nguoi_cap_nhat,
        cap_nhat_luc = excluded.cap_nhat_luc;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ---------- Tổng hợp tiến độ: mỗi dòng = 1 mã × kho trong 1 nhóm cần giải trình ----------
-- Giữ logic của 20261030000015: bỏ mã × kho có tổng SL = 0 (nhập, xuất bù trừ hết),
-- so_lo đếm dòng SL dương. Thêm ma_ncc (như chi_tiet) và so_luong (tổng SL).
drop function if exists app_inventory.tong_hop_giai_trinh(date, text);
create function app_inventory.tong_hop_giai_trinh(p_cycledate date, p_khoi text)
returns table (
  loai text, bu text, nhom_sp text, ma_bravo text, ma_ncc text, kho text, ten_mat_hang text,
  so_lo bigint, so_luong numeric, gia_tri numeric,
  noi_dung text, thang_du_kien date, nguoi_cap_nhat text, cap_nhat_luc timestamptz
)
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
         t.noi_dung, t.thang_du_kien, t.nguoi_cap_nhat, t.cap_nhat_luc
  from g
  left join ncc on ncc.ma_bravo = g.ma_bravo
  left join lateral (
    select v.ma_ncc from shared.dm_vat_tu v
    where v.ma_bravo = g.ma_bravo and ncc.itemcode_ncc is null
    limit 1
  ) vt on true
  left join app_inventory.giai_trinh t
    on t.thang = date_trunc('month', p_cycledate)::date
   and t.loai = g.loai
   and t.ma_bravo = g.ma_bravo
   and t.kho = g.kho
  order by g.loai, g.bu, g.nhom_sp, g.gia_tri desc;
$$;

-- ---------- Chép giải trình cũ (chung mã) sang từng kho ----------
with cu as (
  select * from app_inventory.giai_trinh where kho = ''
),
snap as (  -- snapshot cuối của mỗi tháng có giải trình cũ
  select t.thang, max(s.cycledate) as cycledate
  from (select distinct thang from cu) t
  join app_order.stock s
    on s.cycledate >= t.thang and s.cycledate < (t.thang + interval '1 month')
  group by t.thang
),
kho_moi as (
  select distinct cu.thang, cu.loai, cu.ma_bravo, th.kho,
         cu.noi_dung, cu.thang_du_kien, cu.nguoi_cap_nhat, cu.cap_nhat_luc
  from cu
  join snap on snap.thang = cu.thang
  cross join (select k.khoi from app_inventory.ds_khoi() k) kh
  cross join lateral app_inventory.tong_hop_giai_trinh(snap.cycledate, kh.khoi) th
  where th.loai = cu.loai and th.ma_bravo = cu.ma_bravo and th.kho <> ''
)
insert into app_inventory.giai_trinh (thang, loai, ma_bravo, kho, noi_dung, thang_du_kien, nguoi_cap_nhat, cap_nhat_luc)
select thang, loai, ma_bravo, kho, noi_dung, thang_du_kien, nguoi_cap_nhat, cap_nhat_luc
from kho_moi
on conflict (thang, loai, ma_bravo, kho) do nothing;

delete from app_inventory.giai_trinh g
where g.kho = ''
  and exists (
    select 1 from app_inventory.giai_trinh x
    where x.thang = g.thang and x.loai = g.loai and x.ma_bravo = g.ma_bravo and x.kho <> ''
  );

-- ---------- Quyền ----------
revoke all on function app_inventory.ds_giai_trinh(date, text) from public, anon, authenticated;
revoke all on function app_inventory.luu_giai_trinh(date, text, text[], text, text, date, text[]) from public, anon, authenticated;
revoke all on function app_inventory.tong_hop_giai_trinh(date, text) from public, anon, authenticated;
grant execute on function app_inventory.ds_giai_trinh(date, text) to service_role;
grant execute on function app_inventory.luu_giai_trinh(date, text, text[], text, text, date, text[]) to service_role;
grant execute on function app_inventory.tong_hop_giai_trinh(date, text) to service_role;

notify pgrst, 'reload schema';

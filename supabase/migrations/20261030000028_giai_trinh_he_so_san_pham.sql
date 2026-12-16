-- =====================================================================
--  Giải trình hệ số tồn kho theo sản phẩm (dòng sản phẩm = dm_vat_tu.san_pham bỏ ", phải" / ", trái").
--  Màn giải trình hệ số của 1 nhóm SP liệt kê mọi sản phẩm của nhóm theo giá trị tồn đang sử dụng
--  (tử số của hệ số tồn kho TB), PM tick các sản phẩm chưa giải trình rồi ghi chung một nội dung.
--  1. Bảng giai_trinh_he_so_sp: mỗi (tháng, BU, nhóm SP, sản phẩm) một giải trình. dong_sp = '' là các mã
--     chưa có dòng sản phẩm. Giải trình cả nhóm cũ (giai_trinh_he_so) giữ nguyên.
--  2. he_so_san_pham: giá trị tồn đang sử dụng của từng sản phẩm trong 1 nhóm SP, lớn trước.
--  3. ds_giai_trinh_he_so_sp / luu_giai_trinh_he_so_sp: đọc / ghi (nội dung rỗng = xoá).
-- =====================================================================

create table if not exists app_inventory.giai_trinh_he_so_sp (
  thang             date not null,   -- ngày đầu tháng của snapshot
  bu                text not null,   -- BU trong file Excel
  nhom_sp           text not null,   -- nhóm SP trong file Excel
  dong_sp           text not null,   -- dòng sản phẩm; '' = mã chưa có dòng sản phẩm
  noi_dung          text not null,
  thang_du_kien     date not null,   -- ngày đầu tháng dự kiến hệ số về mức tiêu chuẩn
  gia_tri           numeric,         -- giá trị tồn đang sử dụng của sản phẩm lúc giải trình (triệu)
  he_so             numeric,         -- hệ số tồn kho TB của nhóm lúc giải trình
  he_so_tieu_chuan  numeric,         -- hệ số tiêu chuẩn của nhóm lúc giải trình
  nguoi_cap_nhat    text,
  cap_nhat_luc      timestamptz not null default now(),
  primary key (thang, bu, nhom_sp, dong_sp)
);
alter table app_inventory.giai_trinh_he_so_sp enable row level security;
revoke all on table app_inventory.giai_trinh_he_so_sp from public, anon, authenticated;
grant select, insert, update, delete on table app_inventory.giai_trinh_he_so_sp to service_role;

-- ---------- 2. he_so_san_pham ----------
create or replace function app_inventory.he_so_san_pham(p_cycledate date, p_khoi text, p_bu text, p_nhom_sp text)
returns table (bu text, nhom_sp text, dong_sp text, so_ma bigint, so_luong numeric, gia_tri numeric)
language sql stable security definer
set search_path = ''
as $$
  with r as (
    select r.ma_bravo, r.so_luong, r.gia_tri
    from app_inventory._dong_ton_kho(p_cycledate, p_khoi) r
    where r.bu = p_bu
      and r.nhom_sp = p_nhom_sp
      and r.nhom_trang_thai = 'USABLE'   -- cùng phạm vi cột "Đang sử dụng" (tử số hệ số)
      and r.so_luong <> 0
  ),
  dsp as (  -- mỗi mã 1 dòng sản phẩm, ưu tiên dòng có san_pham (như chi_tiet)
    select distinct on (v.ma_bravo) v.ma_bravo, app_inventory._dong_sp(v.san_pham) as dong_sp
    from shared.dm_vat_tu v
    where v.ma_bravo in (select r.ma_bravo from r)
    order by v.ma_bravo, (coalesce(btrim(v.san_pham), '') = ''), v.san_pham
  )
  select p_bu, p_nhom_sp, coalesce(d.dong_sp, ''), count(distinct r.ma_bravo), sum(r.so_luong), sum(r.gia_tri)
  from r
  left join dsp d on d.ma_bravo = r.ma_bravo
  group by coalesce(d.dong_sp, '')
  having sum(r.so_luong) <> 0
  order by sum(r.gia_tri) desc nulls last;
$$;

alter function app_inventory.he_so_san_pham(date, text, text, text) set enable_nestloop = off;

-- ---------- 3. đọc / ghi ----------
create or replace function app_inventory.ds_giai_trinh_he_so_sp(p_cycledate date)
returns table (bu text, nhom_sp text, dong_sp text, noi_dung text, thang_du_kien date, gia_tri numeric,
               he_so numeric, he_so_tieu_chuan numeric, nguoi_cap_nhat text, cap_nhat_luc timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select g.bu, g.nhom_sp, g.dong_sp, g.noi_dung, g.thang_du_kien, g.gia_tri, g.he_so, g.he_so_tieu_chuan,
         g.nguoi_cap_nhat, g.cap_nhat_luc
  from app_inventory.giai_trinh_he_so_sp g
  where g.thang = date_trunc('month', p_cycledate)::date
  order by g.bu, g.nhom_sp, g.dong_sp;
$$;

-- p_dong_sp, p_gia_tri: mảng song song, mỗi phần tử một sản phẩm. Nội dung rỗng = xoá các sản phẩm đó.
-- Trả về số dòng đã ghi / xoá.
create or replace function app_inventory.luu_giai_trinh_he_so_sp(
  p_cycledate date, p_bu text, p_nhom_sp text, p_dong_sp text[], p_noi_dung text, p_thang_du_kien date,
  p_he_so numeric, p_he_so_tieu_chuan numeric, p_gia_tri numeric[], p_nguoi text
)
returns int
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_thang date := date_trunc('month', p_cycledate)::date;
  v_noi_dung text := nullif(btrim(coalesce(p_noi_dung, '')), '');
  v_n int;
begin
  if nullif(btrim(coalesce(p_bu, '')), '') is null or nullif(btrim(coalesce(p_nhom_sp, '')), '') is null then
    raise exception 'Thiếu BU / nhóm SP';
  end if;
  if coalesce(cardinality(p_dong_sp), 0) = 0 then
    raise exception 'Chọn ít nhất một sản phẩm';
  end if;
  if p_gia_tri is not null and cardinality(p_gia_tri) <> cardinality(p_dong_sp) then
    raise exception 'Danh sách sản phẩm và giá trị không khớp nhau. Tải lại trang (F5) rồi thử lại.';
  end if;
  if v_noi_dung is null then
    delete from app_inventory.giai_trinh_he_so_sp g
    where g.thang = v_thang and g.bu = p_bu and g.nhom_sp = p_nhom_sp
      and g.dong_sp = any (select coalesce(u, '') from unnest(p_dong_sp) as u);
    get diagnostics v_n = row_count;
    return v_n;
  end if;
  if p_thang_du_kien is null then
    raise exception 'Chọn tháng dự kiến';
  end if;
  insert into app_inventory.giai_trinh_he_so_sp as g
    (thang, bu, nhom_sp, dong_sp, noi_dung, thang_du_kien, gia_tri, he_so, he_so_tieu_chuan, nguoi_cap_nhat, cap_nhat_luc)
  select distinct on (coalesce(u.dong_sp, ''))
         v_thang, p_bu, p_nhom_sp, coalesce(u.dong_sp, ''), v_noi_dung, date_trunc('month', p_thang_du_kien)::date,
         u.gia_tri, p_he_so, p_he_so_tieu_chuan, p_nguoi, now()
  from unnest(p_dong_sp, coalesce(p_gia_tri, array_fill(null::numeric, array[cardinality(p_dong_sp)]))) as u(dong_sp, gia_tri)
  on conflict (thang, bu, nhom_sp, dong_sp) do update
    set noi_dung = excluded.noi_dung,
        thang_du_kien = excluded.thang_du_kien,
        gia_tri = excluded.gia_tri,
        he_so = excluded.he_so,
        he_so_tieu_chuan = excluded.he_so_tieu_chuan,
        nguoi_cap_nhat = excluded.nguoi_cap_nhat,
        cap_nhat_luc = excluded.cap_nhat_luc;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function app_inventory.he_so_san_pham(date, text, text, text) from public, anon, authenticated;
revoke all on function app_inventory.ds_giai_trinh_he_so_sp(date) from public, anon, authenticated;
revoke all on function app_inventory.luu_giai_trinh_he_so_sp(date, text, text, text[], text, date, numeric, numeric, numeric[], text) from public, anon, authenticated;
grant execute on function app_inventory.he_so_san_pham(date, text, text, text) to service_role;
grant execute on function app_inventory.ds_giai_trinh_he_so_sp(date) to service_role;
grant execute on function app_inventory.luu_giai_trinh_he_so_sp(date, text, text, text[], text, date, numeric, numeric, numeric[], text) to service_role;

notify pgrst, 'reload schema';

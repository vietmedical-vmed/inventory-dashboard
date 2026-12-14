-- =====================================================================
--  Nạp file báo cáo Excel từ app (màn Kiểm tra dữ liệu, chỉ admin).
--
--  Trình duyệt đọc file (src/lib/docExcel.js, cùng logic với scripts/nap_excel.py) rồi gửi JSON:
--    { ky, khoi, nguon, master: [...], thu_tu: [...], gv: [...], tkk: [...] }
--  qua inventory-api → app_inventory.nap_excel(p_du_lieu, p_ghi, p_nguoi).
--    p_ghi = false: chỉ so với DB, trả số mã mới / đổi / giữ và danh sách thay đổi (không ghi gì).
--    p_ghi = true : ghi giống nap_excel.py (master có phiên bản, thứ tự nhóm, GV bán TB, ton_kho_ky)
--                   và lưu 1 dòng vào lich_su_nap.
--  Tên nhóm SP chuẩn hoá theo sheet báo cáo; file chỉ có DuLieu_goc thì theo DB (như nap_excel.py).
--  row_hash tính ở đây, cùng công thức với Python: md5 của các thuộc tính nối bằng '|',
--  đơn giá viết như str(float) của Python (số nguyên có '.0').
-- =====================================================================

create table if not exists app_inventory.lich_su_nap (
  id          bigint generated always as identity primary key,
  thoi_gian   timestamptz not null default now(),
  nguoi       text,
  nguon       text,           -- tên file
  ky          date,
  khoi        text,
  ket_qua     jsonb           -- số mã mới / đổi / giữ, số dòng nhóm, GV, ton_kho_ky
);
alter table app_inventory.lich_su_nap enable row level security;
grant select, insert on app_inventory.lich_su_nap to service_role;

-- str(round(x, 6)) của Python cho đơn giá (không xử lý dạng mũ 1e-05 / 1e+16: đơn giá không có).
create or replace function app_inventory._so_py(p numeric)
returns text
language sql immutable
set search_path = ''
as $$
  select case when p = trunc(p) then trunc(p)::text || '.0' else trim_scale(p)::text end
$$;

create or replace function app_inventory.nap_excel(p_du_lieu jsonb, p_ghi boolean default false, p_nguoi text default null)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ky       date := (p_du_lieu->>'ky')::date;
  v_khoi     text := nullif(trim(p_du_lieu->>'khoi'), '');
  v_nguon    text := nullif(trim(p_du_lieu->>'nguon'), '');
  v_hieu_luc timestamptz;
  v_co_bc    boolean := jsonb_array_length(coalesce(p_du_lieu->'thu_tu', '[]')) > 0;
  v_kq       jsonb;
  v_ds       jsonb;
begin
  if v_ky is null or v_khoi is null or v_nguon is null then
    raise exception 'Thiếu ngày báo cáo, khối hoặc tên file';
  end if;
  if jsonb_array_length(coalesce(p_du_lieu->'master', '[]')) = 0 then
    raise exception 'File không có mã hàng nào trong sheet DuLieu_goc';
  end if;
  v_hieu_luc := (v_ky::text || ' 00:00:00+07')::timestamptz;

  -- tên nhóm SP chuẩn, khoá chữ thường
  create temp table _ten (k text primary key, ten text) on commit drop;
  if v_co_bc then
    -- theo sheet báo cáo; trùng thì dòng sau thắng (như dict của Python)
    insert into _ten
    select distinct on (lower(x.nhom_sp)) lower(x.nhom_sp), x.nhom_sp
    from jsonb_to_recordset(p_du_lieu->'thu_tu') as x(bu text, nhom_sp text, thu_tu int)
    where coalesce(x.nhom_sp, '') <> ''
    order by lower(x.nhom_sp), x.thu_tu desc;
  else
    -- theo DB: thứ tự báo cáo trước, rồi master hiện có
    insert into _ten
    select distinct on (lower(t.nhom_sp)) lower(t.nhom_sp), t.nhom_sp
    from (
      select n.nhom_sp, 1 as uu_tien, n.thu_tu from app_inventory.dm_nhom_bao_cao n where n.khoi = v_khoi
      union all
      select distinct d.nhom_sp, 2, 0 from app_inventory.dm_hang_ton_kho d where d.khoi = v_khoi
    ) t
    where coalesce(t.nhom_sp, '') <> ''
    order by lower(t.nhom_sp), t.uu_tien, t.thu_tu;
  end if;

  create temp table _m on commit drop as
  with src as (
    select distinct on (x.ma_bravo)
      x.ma_bravo, coalesce(x.ten_mat_hang, '') ten_mat_hang, coalesce(x.khoi, '') khoi, coalesce(x.bu, '') bu,
      coalesce(t.ten, x.nhom_sp, '') nhom_sp, coalesce(x.hang, '') hang, coalesce(x.pl_hang_hoa, '') pl_hang_hoa,
      round(coalesce(x.don_gia, 0), 6) don_gia
    from rows from (jsonb_to_recordset(p_du_lieu->'master') as (
      ma_bravo text, ten_mat_hang text, khoi text, bu text, nhom_sp text, hang text, pl_hang_hoa text,
      don_gia numeric)) with ordinality as x(ma_bravo, ten_mat_hang, khoi, bu, nhom_sp, hang, pl_hang_hoa, don_gia, ord)
    left join _ten t on t.k = lower(x.nhom_sp)
    where coalesce(x.ma_bravo, '') <> ''
    order by x.ma_bravo, x.ord
  ),
  cur as (
    select distinct on (d.ma_bravo) d.*
    from app_inventory.dm_hang_ton_kho d
    where d.ma_bravo in (select ma_bravo from src)
    order by d.ma_bravo, d.updated_at desc
  )
  select s.*,
         md5(concat_ws('|', s.ten_mat_hang, s.khoi, s.bu, s.nhom_sp, s.hang, s.pl_hang_hoa,
                       app_inventory._so_py(s.don_gia))) as row_hash,
         case when c.ma_bravo is null then 'moi'
              when c.row_hash <> md5(concat_ws('|', s.ten_mat_hang, s.khoi, s.bu, s.nhom_sp, s.hang, s.pl_hang_hoa,
                                               app_inventory._so_py(s.don_gia))) then 'doi'
              else 'giu' end as loai,
         array_remove(array[
           case when c.ten_mat_hang is distinct from s.ten_mat_hang then 'Tên' end,
           case when c.bu is distinct from s.bu then 'BU' end,
           case when c.nhom_sp is distinct from s.nhom_sp then 'Nhóm SP' end,
           case when c.hang is distinct from s.hang then 'Hãng' end,
           case when c.pl_hang_hoa is distinct from s.pl_hang_hoa then 'PL hàng hóa' end,
           case when c.khoi is distinct from s.khoi then 'Khối' end,
           case when c.don_gia is distinct from s.don_gia then 'Đơn giá' end
         ], null) as truong,
         c.don_gia as don_gia_cu, c.nhom_sp as nhom_sp_cu, c.pl_hang_hoa as pl_hang_hoa_cu
  from src s left join cur c on c.ma_bravo = s.ma_bravo;

  create temp table _tkk on commit drop as
  select distinct on (x.ky, coalesce(x.bu, ''), coalesce(x.nhom_sp, ''), x.chi_tieu)
    x.ky, coalesce(x.bu, '') bu, coalesce(x.nhom_sp, '') nhom_sp, x.chi_tieu, x.gia_tri
  from rows from (jsonb_to_recordset(coalesce(p_du_lieu->'tkk', '[]')) as (
    ky date, bu text, nhom_sp text, chi_tieu text, gia_tri numeric)) with ordinality as x(ky, bu, nhom_sp, chi_tieu, gia_tri, ord)
  where x.ky is not null and x.chi_tieu is not null and x.gia_tri is not null
  order by x.ky, coalesce(x.bu, ''), coalesce(x.nhom_sp, ''), x.chi_tieu, x.ord desc;

  select jsonb_build_object(
    'ky', v_ky, 'khoi', v_khoi, 'nguon', v_nguon, 'co_sheet_bao_cao', v_co_bc,
    'so_ma',  (select count(*) from _m),
    'ma_moi', (select count(*) from _m where loai = 'moi'),
    'ma_doi', (select count(*) from _m where loai = 'doi'),
    'ma_giu', (select count(*) from _m where loai = 'giu'),
    'so_nhom', jsonb_array_length(coalesce(p_du_lieu->'thu_tu', '[]')),
    'so_gv', jsonb_array_length(coalesce(p_du_lieu->'gv', '[]')),
    'so_tkk', (select count(*) from _tkk),
    'tkk_ky', (select coalesce(jsonb_agg(distinct ky order by ky), '[]') from _tkk),
    'tkk_ghi_de', (select count(*) from _tkk t join app_inventory.ton_kho_ky k
                     on k.ky = t.ky and k.khoi = v_khoi and k.bu = t.bu and k.nhom_sp = t.nhom_sp
                    and k.chi_tieu = t.chi_tieu and k.gia_tri <> t.gia_tri)
  ) into v_kq;

  if not p_ghi then
    select coalesce(jsonb_agg(jsonb_build_object(
             'ma_bravo', ma_bravo, 'ten', ten_mat_hang, 'loai', loai,
             'truong', case when loai = 'doi' then to_jsonb(truong) else '[]' end,
             'bu', bu, 'nhom_sp', nhom_sp, 'nhom_sp_cu', nhom_sp_cu, 'pl_hang_hoa', pl_hang_hoa,
             'pl_hang_hoa_cu', pl_hang_hoa_cu, 'don_gia', don_gia, 'don_gia_cu', don_gia_cu)
             order by loai desc, ma_bravo), '[]')
      into v_ds
    from _m where loai <> 'giu';
    return v_kq || jsonb_build_object('da_ghi', false, 'thay_doi', v_ds);
  end if;

  -- 1. master: chỉ thêm phiên bản cho mã mới hoặc mã đổi thuộc tính
  insert into app_inventory.dm_hang_ton_kho
    (ma_bravo, ten_mat_hang, khoi, bu, nhom_sp, hang, pl_hang_hoa, don_gia, row_hash, nguon, updated_at)
  select ma_bravo, ten_mat_hang, khoi, bu, nhom_sp, hang, pl_hang_hoa, don_gia, row_hash, v_nguon, v_hieu_luc
  from _m where loai <> 'giu'
  on conflict (ma_bravo, updated_at) do update
    set ten_mat_hang = excluded.ten_mat_hang, khoi = excluded.khoi, bu = excluded.bu,
        nhom_sp = excluded.nhom_sp, hang = excluded.hang, pl_hang_hoa = excluded.pl_hang_hoa,
        don_gia = excluded.don_gia, row_hash = excluded.row_hash, nguon = excluded.nguon;

  -- 2. thứ tự nhóm báo cáo
  insert into app_inventory.dm_nhom_bao_cao (khoi, bu, nhom_sp, thu_tu)
  select distinct on (x.bu, x.nhom_sp) v_khoi, x.bu, x.nhom_sp, x.thu_tu
  from jsonb_to_recordset(coalesce(p_du_lieu->'thu_tu', '[]')) as x(bu text, nhom_sp text, thu_tu int)
  where coalesce(x.bu, '') <> '' and coalesce(x.nhom_sp, '') <> ''
  order by x.bu, x.nhom_sp, x.thu_tu desc
  on conflict (khoi, bu, nhom_sp) do update set thu_tu = excluded.thu_tu;

  -- 3. GV bán TB
  insert into app_inventory.gv_ban_tb (ky, bu, nhom_sp, gia_tri)
  select distinct on (x.ky, x.bu, x.nhom_sp) x.ky, x.bu, x.nhom_sp, x.gia_tri
  from rows from (jsonb_to_recordset(coalesce(p_du_lieu->'gv', '[]')) as (
    ky date, bu text, nhom_sp text, gia_tri numeric)) with ordinality as x(ky, bu, nhom_sp, gia_tri, ord)
  where x.ky is not null and coalesce(x.bu, '') <> '' and coalesce(x.nhom_sp, '') <> '' and x.gia_tri is not null
  order by x.ky, x.bu, x.nhom_sp, x.ord desc
  on conflict (ky, bu, nhom_sp) do update set gia_tri = excluded.gia_tri;

  -- 4. số liệu kỳ
  insert into app_inventory.ton_kho_ky (ky, khoi, bu, nhom_sp, chi_tieu, gia_tri, nguon)
  select ky, v_khoi, bu, nhom_sp, chi_tieu, gia_tri, 'excel ' || v_nguon from _tkk
  on conflict (ky, khoi, bu, nhom_sp, chi_tieu) do update
    set gia_tri = excluded.gia_tri, nguon = excluded.nguon, updated_at = now();

  insert into app_inventory.lich_su_nap (nguoi, nguon, ky, khoi, ket_qua)
  values (p_nguoi, v_nguon, v_ky, v_khoi, v_kq);

  return v_kq || jsonb_build_object('da_ghi', true);
end;
$$;

revoke all on function app_inventory._so_py(numeric) from public, anon, authenticated;
revoke all on function app_inventory.nap_excel(jsonb, boolean, text) from public, anon, authenticated;
grant execute on function app_inventory._so_py(numeric) to service_role;
grant execute on function app_inventory.nap_excel(jsonb, boolean, text) to service_role;

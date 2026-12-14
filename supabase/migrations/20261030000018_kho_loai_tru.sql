-- =====================================================================
--  Áp quy tắc của file báo cáo tài chính từ kỳ 30/11/2026 (tính lại cả các kỳ trước):
--    1. Bỏ các mã kho "không lấy dữ liệu tồn kho" theo sheet Mã kho / có lấy dữ liệu?
--       (Sheet2 của file): kho KT cũ (SG.05.22KT, HN.08KT, HN.01.KT...), kho sale CTCH,
--       một số kho DA/GU. Danh sách lưu ở bảng kho_loai_tru, nạp file Excel thì thay mới.
--    2. Bỏ dòng tồn âm.
--  Cả hai lọc trong _dong_ton_kho, nên báo cáo, chi tiết, giải trình mọi snapshot đổi theo.
--  Màn kiểm tra dữ liệu (kiem_tra) vẫn đọc thẳng app_order.stock, vẫn thấy các dòng này.
--  _dong_ton_kho giữ nguyên như 20261030000011_ky_gui_sale.sql, chỉ thêm 2 điều kiện lọc.
-- =====================================================================

create table if not exists app_inventory.kho_loai_tru (
  warehousecode text primary key,
  nguon         text,
  updated_at    timestamptz not null default now()
);
alter table app_inventory.kho_loai_tru enable row level security;
revoke all on table app_inventory.kho_loai_tru from public, anon, authenticated;
grant select, insert, update, delete on table app_inventory.kho_loai_tru to service_role;

-- 48 mã kho theo Sheet2 của BaoCao_TonKho_NgoaiKhoa_30_11_2026.xlsx
insert into app_inventory.kho_loai_tru (warehousecode, nguon)
select x, 'BaoCao_TonKho_NgoaiKhoa_30_11_2026.xlsx'
from unnest(array[
  'DN.01.25', 'HN.01.14.QC', 'HN.01.18.KT-CTCH', 'HN.01.KT', 'HN.08.12.DA', 'HN.08.18.DA',
  'HN.08.18.GU', 'HN.08KT', 'HN.CTCH.180014', 'HN.CTCH.180061', 'HN.CTCH.180200', 'HN.CTCH.180211',
  'HN.CTCH.180221', 'HN.CTCH.360072', 'HN.CTCH1.180239', 'HN.CTCH1.180259', 'HN.CTCH1.220047',
  'HN.CTCH1.220085', 'HN.CTCH1.360096', 'HN.CTCH1.360191', 'HN.CTCH2.180102', 'HN.CTCH2.180178',
  'HN.CTCH2.180200', 'HN.CTCH2.180209', 'HN.CTCH2.180259', 'HN.CTCH2.220024', 'HN.CTCH2.220057',
  'HN.CTCH2.220092', 'HN.CTCH2.360096', 'HN.CTCH2.360110', 'HN.CTCH2.360118', 'SG.05.18.DA',
  'SG.05.18.GU', 'SG.05.18.KT-CTCH', 'SG.05.18KT', 'SG.05.22.KT', 'SG.05.22KT', 'SG.11.18.DA-CCDC',
  'SG.11.23KT', 'SG.12.06KT', 'SG.12.14KT', 'SG.12.18.DA', 'SG.12.18KT', 'SG.CTCH1.180191',
  'SG.CTCH2.180207', 'SG.CTCH2.180219', 'SG.CTCH2.220028', 'SG.CTCH2.220072'
]) as x
on conflict (warehousecode) do nothing;

CREATE OR REPLACE FUNCTION app_inventory._dong_ton_kho(p_cycledate date, p_khoi text)
 RETURNS TABLE(ma_bravo text, ten_mat_hang text, bu text, nhom_sp text, hang text, warehousecode text, mien text, so_lo text, serialcode text, expirydate date, so_luong numeric, don_gia numeric, gia_tri numeric, pl_kho text, pl_hsd text, pl_ton text, nhom_trang_thai text, warninghsd text, warnington text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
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
  -- mã kho "không lấy dữ liệu tồn kho" (sheet Mã kho / có lấy dữ liệu?); null = file không có sheet này
  v_kho      text[] := case when jsonb_typeof(p_du_lieu->'kho_loai_tru') = 'array' then
                         array(select distinct btrim(x) from jsonb_array_elements_text(p_du_lieu->'kho_loai_tru') as x
                               where btrim(x) <> '' order by 1) end;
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
  if v_kho is not null then
    v_kq := v_kq || jsonb_build_object(
      'so_kho_loai_tru', cardinality(v_kho),
      'kho_loai_tru_moi', (select coalesce(jsonb_agg(x order by x), '[]') from unnest(v_kho) as x
                           where not exists (select 1 from app_inventory.kho_loai_tru k where k.warehousecode = x)),
      'kho_loai_tru_bo', (select coalesce(jsonb_agg(k.warehousecode order by k.warehousecode), '[]')
                          from app_inventory.kho_loai_tru k where k.warehousecode <> all (v_kho)));
  end if;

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

  -- 5. danh sách kho loại trừ: thay bằng danh sách trong file (file không có sheet thì giữ nguyên)
  if v_kho is not null then
    delete from app_inventory.kho_loai_tru k where k.warehousecode <> all (v_kho);
    insert into app_inventory.kho_loai_tru (warehousecode, nguon)
    select x, v_nguon from unnest(v_kho) as x
    on conflict (warehousecode) do nothing;
  end if;

  insert into app_inventory.lich_su_nap (nguoi, nguon, ky, khoi, ket_qua)
  values (p_nguoi, v_nguon, v_ky, v_khoi, v_kq);

  return v_kq || jsonb_build_object('da_ghi', true);
end;
$$;

notify pgrst, 'reload schema';

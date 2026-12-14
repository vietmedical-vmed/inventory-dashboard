-- =====================================================================
--  Giải trình dùng chung giữa cận date và chậm luân chuyển.
--
--  Một lô hàng USABLE có thể vừa cận date (hsd_6_12t / hsd_duoi_6t) vừa chậm luân
--  chuyển (clc_tren_24t / clc_tren_12t). Khi đó giải trình của mã × kho ở nhóm này
--  cũng là giải trình ở nhóm kia: ghi (hoặc xoá) một bên thì bên còn lại đổi theo.
--
--  Liên kết theo lô, ở snapshot người dùng đang xem: hai nhóm liên kết khi có ít nhất
--  một lô của mã × kho thuộc cả hai nhóm. Liên kết bắc cầu: hsd_duoi_6t – clc_tren_24t
--  (lô A) và clc_tren_24t – hsd_6_12t (lô B) thì cả ba nhóm dùng chung một giải trình.
--  Hai nhóm chỉ gặp nhau qua các lô khác nhau thì không liên kết.
--
--  Chữ ký luu_giai_trinh không đổi, inventory-api và client giữ nguyên.
-- =====================================================================

-- ---------- Các nhóm liên kết với p_loai của từng mã × kho (không gồm p_loai) ----------
create or replace function app_inventory._loai_lien_ket(
  p_cycledate date, p_loai text, p_ma_bravo text[], p_kho text[]
)
returns table (loai text, ma_bravo text, kho text)
language sql stable
set search_path = ''
as $$
  with recursive c as (
    select distinct u.ma, coalesce(u.kho, '') as kho
    from unnest(p_ma_bravo, p_kho) as u(ma, kho)
    where nullif(btrim(u.ma), '') is not null
  ),
  kh as (  -- chỉ tính các khối có mã cần ghi
    select distinct d.khoi from app_inventory.dm_hang_ton_kho d
    where d.ma_bravo in (select c.ma from c)
  ),
  lo as (
    select x.ma_bravo, coalesce(x.warehousecode, '') as kho,
      case x.pl_hsd when 'Trên 06T' then 'hsd_6_12t' when 'Dưới 06T' then 'hsd_duoi_6t' end as h,
      case x.pl_ton when 'Trên 24T' then 'clc_tren_24t' when 'Trên 12T' then 'clc_tren_12t' end as cl
    from kh
    cross join lateral app_inventory._dong_ton_kho(p_cycledate, kh.khoi) x
    join c on c.ma = x.ma_bravo and c.kho = coalesce(x.warehousecode, '')
    where x.nhom_trang_thai = 'USABLE' and x.so_luong <> 0
  ),
  canh as (  -- cạnh 2 chiều giữa nhóm cận date và nhóm CLC của cùng một lô
    select distinct lo.ma_bravo, lo.kho, lo.h as tu, lo.cl as den from lo where lo.h is not null and lo.cl is not null
    union
    select distinct lo.ma_bravo, lo.kho, lo.cl, lo.h from lo where lo.h is not null and lo.cl is not null
  ),
  t (ma_bravo, kho, loai) as (
    select c.ma, c.kho, p_loai from c
    union
    select t.ma_bravo, t.kho, canh.den
    from t join canh on canh.ma_bravo = t.ma_bravo and canh.kho = t.kho and canh.tu = t.loai
  )
  select t.loai, t.ma_bravo, t.kho from t where t.loai <> p_loai;
$$;

-- ---------- Ghi / xoá giải trình, kèm các nhóm liên kết ----------
create or replace function app_inventory.luu_giai_trinh(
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
    where g.thang = v_thang and g.loai = d.loai and g.ma_bravo = d.ma_bravo and g.kho = d.kho;
    get diagnostics v_n = row_count;
    return v_n;
  end if;

  insert into app_inventory.giai_trinh as g (thang, loai, ma_bravo, kho, noi_dung, thang_du_kien, nguoi_cap_nhat, cap_nhat_luc)
  select distinct v_thang, d.loai, d.ma_bravo, d.kho, v_noi_dung, v_du_kien, p_nguoi, now()
  from unnest(v_loai, v_ma, v_kho) as d(loai, ma_bravo, kho)
  on conflict (thang, loai, ma_bravo, kho) do update
    set noi_dung = excluded.noi_dung,
        thang_du_kien = excluded.thang_du_kien,
        nguoi_cap_nhat = excluded.nguoi_cap_nhat,
        cap_nhat_luc = excluded.cap_nhat_luc;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ---------- Quyền ----------
revoke all on function app_inventory._loai_lien_ket(date, text, text[], text[]) from public, anon, authenticated;
revoke all on function app_inventory.luu_giai_trinh(date, text, text[], text, text, date, text[]) from public, anon, authenticated;
grant execute on function app_inventory.luu_giai_trinh(date, text, text[], text, text, date, text[]) to service_role;

notify pgrst, 'reload schema';

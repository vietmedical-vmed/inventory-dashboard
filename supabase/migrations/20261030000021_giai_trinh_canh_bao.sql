-- =====================================================================
--  Cờ cảnh báo (warning) cho giải trình, không bắt buộc.
--
--  Người giải trình tick "Warning" ở popup giải trình để đánh dấu mã × kho cần chú ý;
--  dòng lô của các mã này hiện chữ màu cam và lọc riêng được. Cờ đi cùng giải trình:
--  ghi theo cùng các nhóm liên kết (cận date ↔ CLC, migration 20261030000017), xoá
--  giải trình thì cờ mất theo.
--
--  luu_giai_trinh nhận thêm p_canh_bao (mặc định null = giữ cờ đang có, mã mới = false)
--  để client cũ chưa tải lại trang vẫn ghi được mà không xoá cờ.
--  ds_giai_trinh và tong_hop_giai_trinh trả thêm cột canh_bao.
-- =====================================================================

-- ---------- Bảng ----------
alter table app_inventory.giai_trinh add column if not exists canh_bao boolean not null default false;

-- ---------- Đọc giải trình của 1 tháng ----------
drop function if exists app_inventory.ds_giai_trinh(date, text);
create function app_inventory.ds_giai_trinh(p_cycledate date, p_loai text default null)
returns table (
  loai text, ma_bravo text, kho text, noi_dung text, thang_du_kien date,
  nguoi_cap_nhat text, cap_nhat_luc timestamptz, canh_bao boolean
)
language sql stable security definer
set search_path = ''
as $$
  select g.loai, g.ma_bravo, g.kho, g.noi_dung, g.thang_du_kien, g.nguoi_cap_nhat, g.cap_nhat_luc, g.canh_bao
  from app_inventory.giai_trinh g
  where g.thang = date_trunc('month', p_cycledate)::date
    and (p_loai is null or g.loai = p_loai)
  order by g.loai, g.ma_bravo, g.kho;
$$;

-- ---------- Ghi / xoá giải trình, kèm các nhóm liên kết và cờ cảnh báo ----------
drop function if exists app_inventory.luu_giai_trinh(date, text, text[], text, text, date, text[]);
create function app_inventory.luu_giai_trinh(
  p_cycledate date, p_loai text, p_ma_bravo text[], p_noi_dung text, p_nguoi text,
  p_thang_du_kien date default null, p_kho text[] default null, p_canh_bao boolean default null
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

  insert into app_inventory.giai_trinh as g (thang, loai, ma_bravo, kho, noi_dung, thang_du_kien, nguoi_cap_nhat, cap_nhat_luc, canh_bao)
  select distinct v_thang, d.loai, d.ma_bravo, d.kho, v_noi_dung, v_du_kien, p_nguoi, now(), coalesce(p_canh_bao, false)
  from unnest(v_loai, v_ma, v_kho) as d(loai, ma_bravo, kho)
  on conflict (thang, loai, ma_bravo, kho) do update
    set noi_dung = excluded.noi_dung,
        thang_du_kien = excluded.thang_du_kien,
        nguoi_cap_nhat = excluded.nguoi_cap_nhat,
        cap_nhat_luc = excluded.cap_nhat_luc,
        -- client cũ không gửi p_canh_bao: giữ cờ đang có
        canh_bao = coalesce(p_canh_bao, g.canh_bao);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;


-- ---------- Tổng hợp tiến độ: thêm canh_bao (giữ nguyên logic của 20261030000016) ----------
drop function if exists app_inventory.tong_hop_giai_trinh(date, text);
create function app_inventory.tong_hop_giai_trinh(p_cycledate date, p_khoi text)
returns table (
  loai text, bu text, nhom_sp text, ma_bravo text, ma_ncc text, kho text, ten_mat_hang text,
  so_lo bigint, so_luong numeric, gia_tri numeric,
  noi_dung text, thang_du_kien date, nguoi_cap_nhat text, cap_nhat_luc timestamptz,
  canh_bao boolean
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
         t.noi_dung, t.thang_du_kien, t.nguoi_cap_nhat, t.cap_nhat_luc, coalesce(t.canh_bao, false)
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

-- ---------- Quyền ----------
revoke all on function app_inventory.ds_giai_trinh(date, text) from public, anon, authenticated;
revoke all on function app_inventory.luu_giai_trinh(date, text, text[], text, text, date, text[], boolean) from public, anon, authenticated;
revoke all on function app_inventory.tong_hop_giai_trinh(date, text) from public, anon, authenticated;
grant execute on function app_inventory.ds_giai_trinh(date, text) to service_role;
grant execute on function app_inventory.luu_giai_trinh(date, text, text[], text, text, date, text[], boolean) to service_role;
grant execute on function app_inventory.tong_hop_giai_trinh(date, text) to service_role;

notify pgrst, 'reload schema';

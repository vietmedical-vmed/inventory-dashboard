-- =====================================================================
--  Số tháng đặt theo nhóm SP (dùng chung với app Đặt hàng) và giải trình
--  hệ số tồn kho TB vượt số tháng đặt.
--
--  Số tháng đặt lưu ở app_order.app_config (key 'goi_y'), cùng chỗ với màn
--  Cấu hình của app Đặt hàng: so_thang_dat_default = mặc định,
--  groups.<nhóm danh mục>.so_thang_dat = riêng của nhóm. Sửa ở app nào thì
--  app kia thấy ngay. Nhóm báo cáo tồn kho (bu, nhom_sp) đổi sang nhóm danh
--  mục qua app_inventory.map_nhom; nhóm chưa ánh xạ dùng mặc định.
--
--  Giải trình hệ số: theo tháng của snapshot × BU × nhóm SP báo cáo. Bắt buộc
--  khi hệ số tồn kho TB > số tháng đặt (dashboard đánh dấu), không bắt buộc
--  khi thấp hơn. Ghi / đọc chỉ qua inventory-api (service_role).
-- =====================================================================

-- ---------- Số tháng đặt ----------
-- { mac_dinh, nhom: { <nhóm danh mục>: số tháng }, map: [{ bu, nhom_sp, nhom_san_pham }] }
create or replace function app_inventory.so_thang_dat()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with c as (
    select coalesce((select a.value from app_order.app_config a where a.key = 'goi_y'), '{}'::jsonb) as v
  )
  select jsonb_build_object(
    'mac_dinh', coalesce((c.v ->> 'so_thang_dat_default')::numeric, 3),
    'nhom', coalesce((
      select jsonb_object_agg(e.key, (e.value ->> 'so_thang_dat')::numeric)
      from jsonb_each(case when jsonb_typeof(c.v -> 'groups') = 'object' then c.v -> 'groups' else '{}'::jsonb end) e
      where jsonb_typeof(e.value) = 'object' and nullif(e.value ->> 'so_thang_dat', '') is not null
    ), '{}'::jsonb),
    'map', coalesce((
      select jsonb_agg(jsonb_build_object('bu', m.bu, 'nhom_sp', m.nhom_sp, 'nhom_san_pham', m.nhom_san_pham) order by m.bu, m.nhom_sp)
      from app_inventory.map_nhom m
    ), '[]'::jsonb)
  )
  from c;
$$;

-- Sửa số tháng đặt, giữ nguyên các khoá khác của cấu hình (k1, k2, leadtime...).
--   p_mac_dinh: số tháng đặt mặc định; null = giữ nguyên.
--   p_nhom    : { <nhóm danh mục>: số tháng | null }; null = bỏ số riêng, dùng mặc định.
-- Ghi thêm 1 bản vào app_order.order_config_log như khi lưu ở app Đặt hàng.
-- Trả về cấu hình mới (cùng dạng so_thang_dat()).
create or replace function app_inventory.luu_so_thang_dat(p_mac_dinh numeric, p_nhom jsonb, p_nguoi text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v jsonb;
  g jsonb;
  e record;
  n numeric;
begin
  if p_mac_dinh is not null and (p_mac_dinh < 1 or p_mac_dinh > 36) then
    raise exception 'Số tháng đặt mặc định phải từ 1 đến 36';
  end if;

  select a.value into v from app_order.app_config a where a.key = 'goi_y' for update;
  v := coalesce(v, '{"k1":0.8,"k2":0.2,"so_thang_dat_default":3,"groups":{}}'::jsonb);
  g := case when jsonb_typeof(v -> 'groups') = 'object' then v -> 'groups' else '{}'::jsonb end;

  if p_mac_dinh is not null then
    v := jsonb_set(v, '{so_thang_dat_default}', to_jsonb(p_mac_dinh));
  end if;

  for e in select * from jsonb_each(case when jsonb_typeof(p_nhom) = 'object' then p_nhom else '{}'::jsonb end) loop
    if nullif(btrim(e.key), '') is null then
      continue;
    end if;
    if jsonb_typeof(e.value) = 'null' or nullif(e.value #>> '{}', '') is null then
      -- bỏ số riêng; nhóm không còn khoá nào thì bỏ hẳn
      if g ? e.key then
        g := jsonb_set(g, array[e.key], (g -> e.key) - 'so_thang_dat');
        if g -> e.key = '{}'::jsonb then
          g := g - e.key;
        end if;
      end if;
    else
      n := (e.value #>> '{}')::numeric;
      if n < 1 or n > 36 then
        raise exception 'Số tháng đặt của nhóm "%" phải từ 1 đến 36', e.key;
      end if;
      g := jsonb_set(g, array[e.key],
        (case when jsonb_typeof(g -> e.key) = 'object' then g -> e.key else '{}'::jsonb end)
          || jsonb_build_object('so_thang_dat', n));
    end if;
  end loop;

  v := jsonb_set(v, '{groups}', g);
  insert into app_order.app_config (key, value) values ('goi_y', v)
  on conflict (key) do update set value = excluded.value;
  insert into app_order.order_config_log (cfg_key, value, created_by) values ('goi_y', v, p_nguoi);
  insert into app_order.audit_log (username, action, session_id, detail)
  values (p_nguoi, 'SAVE_CONFIG', '', 'inventory-dashboard: so_thang_dat ' || coalesce(p_nhom::text, '{}')
    || coalesce(' default=' || p_mac_dinh::text, ''));
  return app_inventory.so_thang_dat();
end;
$$;

-- ---------- Giải trình hệ số tồn kho ----------
create table if not exists app_inventory.giai_trinh_he_so (
  thang           date not null,   -- ngày đầu tháng của snapshot
  bu              text not null,   -- BU trong file Excel
  nhom_sp         text not null,   -- nhóm SP trong file Excel
  noi_dung        text not null,
  he_so           numeric,         -- hệ số tồn kho TB lúc giải trình
  so_thang_dat    numeric,         -- số tháng đặt lúc giải trình
  nguoi_cap_nhat  text,
  cap_nhat_luc    timestamptz not null default now(),
  primary key (thang, bu, nhom_sp)
);
alter table app_inventory.giai_trinh_he_so enable row level security;
revoke all on table app_inventory.giai_trinh_he_so from public, anon, authenticated;
grant select, insert, update, delete on table app_inventory.giai_trinh_he_so to service_role;

create or replace function app_inventory.ds_giai_trinh_he_so(p_cycledate date)
returns table (bu text, nhom_sp text, noi_dung text, he_so numeric, so_thang_dat numeric, nguoi_cap_nhat text, cap_nhat_luc timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select g.bu, g.nhom_sp, g.noi_dung, g.he_so, g.so_thang_dat, g.nguoi_cap_nhat, g.cap_nhat_luc
  from app_inventory.giai_trinh_he_so g
  where g.thang = date_trunc('month', p_cycledate)::date
  order by g.bu, g.nhom_sp;
$$;

-- Nội dung rỗng = xoá. Trả về số dòng đã ghi / xoá.
create or replace function app_inventory.luu_giai_trinh_he_so(
  p_cycledate date, p_bu text, p_nhom_sp text, p_noi_dung text, p_he_so numeric, p_so_thang_dat numeric, p_nguoi text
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
  if v_noi_dung is null then
    delete from app_inventory.giai_trinh_he_so g
    where g.thang = v_thang and g.bu = p_bu and g.nhom_sp = p_nhom_sp;
    get diagnostics v_n = row_count;
    return v_n;
  end if;
  insert into app_inventory.giai_trinh_he_so as g (thang, bu, nhom_sp, noi_dung, he_so, so_thang_dat, nguoi_cap_nhat, cap_nhat_luc)
  values (v_thang, p_bu, p_nhom_sp, v_noi_dung, p_he_so, p_so_thang_dat, p_nguoi, now())
  on conflict (thang, bu, nhom_sp) do update
    set noi_dung = excluded.noi_dung,
        he_so = excluded.he_so,
        so_thang_dat = excluded.so_thang_dat,
        nguoi_cap_nhat = excluded.nguoi_cap_nhat,
        cap_nhat_luc = excluded.cap_nhat_luc;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function app_inventory.so_thang_dat() from public, anon, authenticated;
revoke all on function app_inventory.luu_so_thang_dat(numeric, jsonb, text) from public, anon, authenticated;
revoke all on function app_inventory.ds_giai_trinh_he_so(date) from public, anon, authenticated;
revoke all on function app_inventory.luu_giai_trinh_he_so(date, text, text, text, numeric, numeric, text) from public, anon, authenticated;
grant execute on function app_inventory.so_thang_dat() to service_role;
grant execute on function app_inventory.luu_so_thang_dat(numeric, jsonb, text) to service_role;
grant execute on function app_inventory.ds_giai_trinh_he_so(date) to service_role;
grant execute on function app_inventory.luu_giai_trinh_he_so(date, text, text, text, numeric, numeric, text) to service_role;

notify pgrst, 'reload schema';

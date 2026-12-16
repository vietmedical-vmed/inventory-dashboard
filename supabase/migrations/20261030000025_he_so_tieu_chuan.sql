-- =====================================================================
--  Hệ số tồn kho tiêu chuẩn theo nhóm SP, cùng công thức với app Đặt hàng:
--    hệ số tiêu chuẩn = số tháng đặt + safety stock (số tháng)
--  Cả hai lấy từ app_order.app_config (key 'goi_y'): mặc định
--  so_thang_dat_default / safety_stock_default, riêng nhóm
--  groups.<nhóm danh mục>.so_thang_dat / .safety_stock.
--  Thay so_thang_dat() / luu_so_thang_dat() của migration 23.
--  Giải trình hệ số lưu hệ số tiêu chuẩn lúc giải trình (cột he_so_tieu_chuan).
-- =====================================================================

drop function if exists app_inventory.so_thang_dat();
drop function if exists app_inventory.luu_so_thang_dat(numeric, jsonb, text);

-- { so_thang_dat, safety_stock (mặc định), nhom: { <nhóm danh mục>: { so_thang_dat?, safety_stock? } },
--   map: [{ bu, nhom_sp, nhom_san_pham }] }
create or replace function app_inventory.he_so_tieu_chuan()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with c as (
    select coalesce((select a.value from app_order.app_config a where a.key = 'goi_y'), '{}'::jsonb) as v
  )
  select jsonb_build_object(
    'so_thang_dat', coalesce(nullif(c.v ->> 'so_thang_dat_default', '')::numeric, 3),
    'safety_stock', coalesce(nullif(c.v ->> 'safety_stock_default', '')::numeric, 1),
    'nhom', coalesce((
      select jsonb_object_agg(e.key, jsonb_strip_nulls(jsonb_build_object(
        'so_thang_dat', nullif(e.value ->> 'so_thang_dat', '')::numeric,
        'safety_stock', nullif(e.value ->> 'safety_stock', '')::numeric)))
      from jsonb_each(case when jsonb_typeof(c.v -> 'groups') = 'object' then c.v -> 'groups' else '{}'::jsonb end) e
      where jsonb_typeof(e.value) = 'object'
        and (nullif(e.value ->> 'so_thang_dat', '') is not null or nullif(e.value ->> 'safety_stock', '') is not null)
    ), '{}'::jsonb),
    'map', coalesce((
      select jsonb_agg(jsonb_build_object('bu', m.bu, 'nhom_sp', m.nhom_sp, 'nhom_san_pham', m.nhom_san_pham) order by m.bu, m.nhom_sp)
      from app_inventory.map_nhom m
    ), '[]'::jsonb)
  )
  from c;
$$;

-- Sửa số tháng đặt / safety stock, giữ nguyên các khoá khác (k1, k2, leadtime...).
--   p_so_thang_dat, p_safety_stock: mặc định; null = giữ nguyên.
--   p_nhom: { <nhóm danh mục>: { so_thang_dat?: số | null, safety_stock?: số | null } };
--           khoá có mặt với giá trị null = bỏ số riêng (dùng mặc định), khoá vắng mặt = giữ nguyên.
-- Ghi thêm 1 bản vào app_order.order_config_log như khi lưu ở app Đặt hàng.
create or replace function app_inventory.luu_he_so_tieu_chuan(
  p_so_thang_dat numeric, p_safety_stock numeric, p_nhom jsonb, p_nguoi text
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v jsonb;
  g jsonb;
  e record;
  f record;
  ge jsonb;
  n numeric;
begin
  if p_so_thang_dat is not null and (p_so_thang_dat < 1 or p_so_thang_dat > 36) then
    raise exception 'Số tháng đặt mặc định phải từ 1 đến 36';
  end if;
  if p_safety_stock is not null and (p_safety_stock < 0 or p_safety_stock > 12) then
    raise exception 'Safety stock mặc định phải từ 0 đến 12';
  end if;

  select a.value into v from app_order.app_config a where a.key = 'goi_y' for update;
  v := coalesce(v, '{"k1":0.8,"k2":0.2,"so_thang_dat_default":3,"safety_stock_default":1,"groups":{}}'::jsonb);
  g := case when jsonb_typeof(v -> 'groups') = 'object' then v -> 'groups' else '{}'::jsonb end;

  if p_so_thang_dat is not null then
    v := jsonb_set(v, '{so_thang_dat_default}', to_jsonb(p_so_thang_dat));
  end if;
  if p_safety_stock is not null then
    v := jsonb_set(v, '{safety_stock_default}', to_jsonb(p_safety_stock));
  end if;

  for e in select * from jsonb_each(case when jsonb_typeof(p_nhom) = 'object' then p_nhom else '{}'::jsonb end) loop
    if nullif(btrim(e.key), '') is null or jsonb_typeof(e.value) <> 'object' then
      continue;
    end if;
    ge := case when jsonb_typeof(g -> e.key) = 'object' then g -> e.key else '{}'::jsonb end;
    for f in select * from jsonb_each(e.value) loop
      if f.key not in ('so_thang_dat', 'safety_stock') then
        continue;
      end if;
      if jsonb_typeof(f.value) = 'null' or nullif(f.value #>> '{}', '') is null then
        ge := ge - f.key;
      else
        n := (f.value #>> '{}')::numeric;
        if f.key = 'so_thang_dat' and (n < 1 or n > 36) then
          raise exception 'Số tháng đặt của nhóm "%" phải từ 1 đến 36', e.key;
        end if;
        if f.key = 'safety_stock' and (n < 0 or n > 12) then
          raise exception 'Safety stock của nhóm "%" phải từ 0 đến 12', e.key;
        end if;
        ge := ge || jsonb_build_object(f.key, n);
      end if;
    end loop;
    if ge = '{}'::jsonb then
      g := g - e.key;
    else
      g := jsonb_set(g, array[e.key], ge);
    end if;
  end loop;

  v := jsonb_set(v, '{groups}', g);
  insert into app_order.app_config (key, value) values ('goi_y', v)
  on conflict (key) do update set value = excluded.value;
  insert into app_order.order_config_log (cfg_key, value, created_by) values ('goi_y', v, p_nguoi);
  insert into app_order.audit_log (username, action, session_id, detail)
  values (p_nguoi, 'SAVE_CONFIG', '', 'inventory-dashboard: he_so_tieu_chuan ' || coalesce(p_nhom::text, '{}')
    || coalesce(' so_thang_dat_default=' || p_so_thang_dat::text, '')
    || coalesce(' safety_stock_default=' || p_safety_stock::text, ''));
  return app_inventory.he_so_tieu_chuan();
end;
$$;

-- ---------- Giải trình: lưu hệ số tiêu chuẩn thay cho số tháng đặt ----------
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'app_inventory' and table_name = 'giai_trinh_he_so' and column_name = 'so_thang_dat') then
    alter table app_inventory.giai_trinh_he_so rename column so_thang_dat to he_so_tieu_chuan;
  end if;
end $$;

drop function if exists app_inventory.ds_giai_trinh_he_so(date);
create function app_inventory.ds_giai_trinh_he_so(p_cycledate date)
returns table (bu text, nhom_sp text, noi_dung text, thang_du_kien date, he_so numeric, he_so_tieu_chuan numeric,
               nguoi_cap_nhat text, cap_nhat_luc timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select g.bu, g.nhom_sp, g.noi_dung, g.thang_du_kien, g.he_so, g.he_so_tieu_chuan, g.nguoi_cap_nhat, g.cap_nhat_luc
  from app_inventory.giai_trinh_he_so g
  where g.thang = date_trunc('month', p_cycledate)::date
  order by g.bu, g.nhom_sp;
$$;

drop function if exists app_inventory.luu_giai_trinh_he_so(date, text, text, text, date, numeric, numeric, text);
create function app_inventory.luu_giai_trinh_he_so(
  p_cycledate date, p_bu text, p_nhom_sp text, p_noi_dung text, p_thang_du_kien date,
  p_he_so numeric, p_he_so_tieu_chuan numeric, p_nguoi text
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
  if p_thang_du_kien is null then
    raise exception 'Chọn tháng dự kiến';
  end if;
  insert into app_inventory.giai_trinh_he_so as g
    (thang, bu, nhom_sp, noi_dung, thang_du_kien, he_so, he_so_tieu_chuan, nguoi_cap_nhat, cap_nhat_luc)
  values (v_thang, p_bu, p_nhom_sp, v_noi_dung, date_trunc('month', p_thang_du_kien)::date, p_he_so, p_he_so_tieu_chuan, p_nguoi, now())
  on conflict (thang, bu, nhom_sp) do update
    set noi_dung = excluded.noi_dung,
        thang_du_kien = excluded.thang_du_kien,
        he_so = excluded.he_so,
        he_so_tieu_chuan = excluded.he_so_tieu_chuan,
        nguoi_cap_nhat = excluded.nguoi_cap_nhat,
        cap_nhat_luc = excluded.cap_nhat_luc;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function app_inventory.he_so_tieu_chuan() from public, anon, authenticated;
revoke all on function app_inventory.luu_he_so_tieu_chuan(numeric, numeric, jsonb, text) from public, anon, authenticated;
revoke all on function app_inventory.ds_giai_trinh_he_so(date) from public, anon, authenticated;
revoke all on function app_inventory.luu_giai_trinh_he_so(date, text, text, text, date, numeric, numeric, text) from public, anon, authenticated;
grant execute on function app_inventory.he_so_tieu_chuan() to service_role;
grant execute on function app_inventory.luu_he_so_tieu_chuan(numeric, numeric, jsonb, text) to service_role;
grant execute on function app_inventory.ds_giai_trinh_he_so(date) to service_role;
grant execute on function app_inventory.luu_giai_trinh_he_so(date, text, text, text, date, numeric, numeric, text) to service_role;

notify pgrst, 'reload schema';

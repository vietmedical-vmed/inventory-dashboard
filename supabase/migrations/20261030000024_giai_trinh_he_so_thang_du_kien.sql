-- =====================================================================
--  Giải trình hệ số tồn kho: thêm "Tháng dự kiến" (ngày đầu tháng), bắt buộc
--  khi ghi như giải trình theo mã (migration 20261030000010_thang_du_kien.sql).
-- =====================================================================
alter table app_inventory.giai_trinh_he_so add column if not exists thang_du_kien date;

drop function if exists app_inventory.ds_giai_trinh_he_so(date);
create function app_inventory.ds_giai_trinh_he_so(p_cycledate date)
returns table (bu text, nhom_sp text, noi_dung text, thang_du_kien date, he_so numeric, so_thang_dat numeric,
               nguoi_cap_nhat text, cap_nhat_luc timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select g.bu, g.nhom_sp, g.noi_dung, g.thang_du_kien, g.he_so, g.so_thang_dat, g.nguoi_cap_nhat, g.cap_nhat_luc
  from app_inventory.giai_trinh_he_so g
  where g.thang = date_trunc('month', p_cycledate)::date
  order by g.bu, g.nhom_sp;
$$;

-- Nội dung rỗng = xoá. Có nội dung thì phải có tháng dự kiến. Trả về số dòng đã ghi / xoá.
drop function if exists app_inventory.luu_giai_trinh_he_so(date, text, text, text, numeric, numeric, text);
create function app_inventory.luu_giai_trinh_he_so(
  p_cycledate date, p_bu text, p_nhom_sp text, p_noi_dung text, p_thang_du_kien date,
  p_he_so numeric, p_so_thang_dat numeric, p_nguoi text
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
    (thang, bu, nhom_sp, noi_dung, thang_du_kien, he_so, so_thang_dat, nguoi_cap_nhat, cap_nhat_luc)
  values (v_thang, p_bu, p_nhom_sp, v_noi_dung, date_trunc('month', p_thang_du_kien)::date, p_he_so, p_so_thang_dat, p_nguoi, now())
  on conflict (thang, bu, nhom_sp) do update
    set noi_dung = excluded.noi_dung,
        thang_du_kien = excluded.thang_du_kien,
        he_so = excluded.he_so,
        so_thang_dat = excluded.so_thang_dat,
        nguoi_cap_nhat = excluded.nguoi_cap_nhat,
        cap_nhat_luc = excluded.cap_nhat_luc;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function app_inventory.ds_giai_trinh_he_so(date) from public, anon, authenticated;
revoke all on function app_inventory.luu_giai_trinh_he_so(date, text, text, text, date, numeric, numeric, text) from public, anon, authenticated;
grant execute on function app_inventory.ds_giai_trinh_he_so(date) to service_role;
grant execute on function app_inventory.luu_giai_trinh_he_so(date, text, text, text, date, numeric, numeric, text) to service_role;

notify pgrst, 'reload schema';

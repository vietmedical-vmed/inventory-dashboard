-- =====================================================================
--  Giải trình: thêm "Tháng dự kiến" (tháng dự kiến xử lý xong), lưu ngày đầu tháng.
--  Không bắt buộc. Ghi cùng nội dung giải trình qua luu_giai_trinh.
--  Tương thích ngược: p_thang_du_kien có default null, client cũ gọi 4 tham số vẫn chạy
--  (khi đó tháng dự kiến bị xoá về null như client cũ không biết trường này).
-- =====================================================================
alter table app_inventory.giai_trinh add column if not exists thang_du_kien date;

-- Kiểu trả về đổi nên phải drop rồi tạo lại.
drop function if exists app_inventory.ds_giai_trinh(date, text);
create function app_inventory.ds_giai_trinh(p_cycledate date, p_loai text default null)
returns table (
  loai text, ma_bravo text, noi_dung text, thang_du_kien date,
  nguoi_cap_nhat text, cap_nhat_luc timestamptz
)
language sql stable security definer
set search_path = ''
as $$
  select g.loai, g.ma_bravo, g.noi_dung, g.thang_du_kien, g.nguoi_cap_nhat, g.cap_nhat_luc
  from app_inventory.giai_trinh g
  where g.thang = date_trunc('month', p_cycledate)::date
    and (p_loai is null or g.loai = p_loai)
  order by g.loai, g.ma_bravo;
$$;

-- Bỏ bản 5 tham số để PostgREST không gặp 2 hàm trùng tên.
drop function if exists app_inventory.luu_giai_trinh(date, text, text[], text, text);
create function app_inventory.luu_giai_trinh(
  p_cycledate date, p_loai text, p_ma_bravo text[], p_noi_dung text, p_nguoi text,
  p_thang_du_kien date default null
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

  if v_noi_dung is null then
    delete from app_inventory.giai_trinh g
    where g.thang = v_thang and g.loai = p_loai and g.ma_bravo = any (p_ma_bravo);
    get diagnostics v_n = row_count;
    return v_n;
  end if;

  insert into app_inventory.giai_trinh as g (thang, loai, ma_bravo, noi_dung, thang_du_kien, nguoi_cap_nhat, cap_nhat_luc)
  select distinct v_thang, p_loai, m, v_noi_dung, v_du_kien, p_nguoi, now()
  from unnest(p_ma_bravo) as m
  where nullif(btrim(m), '') is not null
  on conflict (thang, loai, ma_bravo) do update
    set noi_dung = excluded.noi_dung,
        thang_du_kien = excluded.thang_du_kien,
        nguoi_cap_nhat = excluded.nguoi_cap_nhat,
        cap_nhat_luc = excluded.cap_nhat_luc;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Tổng hợp tiến độ: thêm cột thang_du_kien (giữ nguyên logic của migration 08).
drop function if exists app_inventory.tong_hop_giai_trinh(date, text);
create function app_inventory.tong_hop_giai_trinh(p_cycledate date, p_khoi text)
returns table (
  loai text, bu text, nhom_sp text, ma_bravo text, ten_mat_hang text,
  so_lo bigint, gia_tri numeric,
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
    select l.loai, r.bu, r.nhom_sp, r.ma_bravo,
           min(r.ten_mat_hang) as ten_mat_hang,
           count(*) as so_lo,
           sum(r.gia_tri) as gia_tri
    from r
    cross join lateral unnest(r.cac_loai) as l(loai)
    group by l.loai, r.bu, r.nhom_sp, r.ma_bravo
  )
  select g.loai, g.bu, g.nhom_sp, g.ma_bravo, g.ten_mat_hang, g.so_lo, g.gia_tri,
         t.noi_dung, t.thang_du_kien, t.nguoi_cap_nhat, t.cap_nhat_luc
  from g
  left join app_inventory.giai_trinh t
    on t.thang = date_trunc('month', p_cycledate)::date
   and t.loai = g.loai
   and t.ma_bravo = g.ma_bravo
  order by g.loai, g.bu, g.nhom_sp, g.gia_tri desc;
$$;

revoke all on function app_inventory.ds_giai_trinh(date, text) from public, anon, authenticated;
revoke all on function app_inventory.luu_giai_trinh(date, text, text[], text, text, date) from public, anon, authenticated;
revoke all on function app_inventory.tong_hop_giai_trinh(date, text) from public, anon, authenticated;
grant execute on function app_inventory.ds_giai_trinh(date, text) to service_role;
grant execute on function app_inventory.luu_giai_trinh(date, text, text[], text, text, date) to service_role;
grant execute on function app_inventory.tong_hop_giai_trinh(date, text) to service_role;

notify pgrst, 'reload schema';

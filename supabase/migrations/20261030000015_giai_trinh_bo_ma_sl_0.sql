-- =====================================================================
--  Tổng hợp giải trình: bỏ mã có tổng SL = 0 trong nhóm.
--  Bravo hay ghi dòng tồn (SL dương, không số lô) và dòng xuất (SL âm, có số lô) riêng,
--  vd kho SG.05.18.GU. Hàm cũ lọc từng dòng SL <> 0 rồi mới cộng theo mã, nên mã nhập
--  xuất bù trừ hết vẫn bị tính là cần giải trình (giá trị 0). Bảng chi tiết lô đã ẩn các
--  dòng này (migration 0014), nên tổng hợp cũng bỏ cho khớp.
--  so_lo chỉ đếm dòng SL dương (dòng xuất âm không phải một lô tồn).
--  Phần còn lại giữ nguyên như 20261030000010_thang_du_kien.sql.
-- =====================================================================

create or replace function app_inventory.tong_hop_giai_trinh(p_cycledate date, p_khoi text)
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
           count(*) filter (where r.so_luong > 0) as so_lo,
           sum(r.gia_tri) as gia_tri
    from r
    cross join lateral unnest(r.cac_loai) as l(loai)
    group by l.loai, r.bu, r.nhom_sp, r.ma_bravo
    having sum(r.so_luong) <> 0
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

revoke all on function app_inventory.tong_hop_giai_trinh(date, text) from public, anon, authenticated;
grant execute on function app_inventory.tong_hop_giai_trinh(date, text) to service_role;

notify pgrst, 'reload schema';

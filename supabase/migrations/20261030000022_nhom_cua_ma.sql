-- =====================================================================
--  BU / nhóm SP của mã Bravo tại ngày snapshot, để inventory-api giới hạn product manager
--  theo BU mình phụ trách ở phần giải trình (bảng giai_trinh không lưu BU / nhóm).
--
--  Dùng cùng cách chọn phiên bản master với _dong_ton_kho: bản có updated_at mới nhất
--  <= ngày snapshot, chưa có thì lấy bản sớm nhất.
-- =====================================================================

drop function if exists app_inventory.nhom_cua_ma(date, text[]);
create function app_inventory.nhom_cua_ma(p_cycledate date, p_ma_bravo text[])
returns table (ma_bravo text, bu text, nhom_sp text)
language sql stable security definer
set search_path = ''
as $$
  select distinct on (d.ma_bravo) d.ma_bravo, d.bu, d.nhom_sp
  from app_inventory.dm_hang_ton_kho d
  where d.ma_bravo = any (p_ma_bravo)
  order by d.ma_bravo,
           (d.updated_at::date <= p_cycledate) desc,
           case when d.updated_at::date <= p_cycledate then d.updated_at end desc nulls last,
           d.updated_at;
$$;

revoke all on function app_inventory.nhom_cua_ma(date, text[]) from public, anon, authenticated;
grant execute on function app_inventory.nhom_cua_ma(date, text[]) to service_role;

notify pgrst, 'reload schema';

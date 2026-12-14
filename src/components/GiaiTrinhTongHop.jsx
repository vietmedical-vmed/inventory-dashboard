import { useEffect, useMemo, useState } from 'react'
import { NHOM_GIAI_TRINH, fmtThang, layTongHopGiaiTrinh } from '../lib/report'
import { fmtPct, fmtSo, fmtTr } from '../lib/format'
import { taiCsv } from '../lib/exportExcel'
import { Check, ChevronRight, Download, FilterSelect, LoadingBlock, Panel, RefreshingBar, Search, TH } from './ui'

// loai -> { label, nhom }
const LOAI = new Map(NHOM_GIAI_TRINH.flatMap((n) => n.loai.map((l) => [l.key, { ...l, nhom: n }])))
const HIEN_TOI_DA = 500

// Triệu VNĐ; 0 hiện "0" (fmtTr hiện "-")
const tr = (v) => (Math.abs(v) < 0.5 ? '0' : fmtTr(v))
const fmtLuc = (s) => (s ? new Date(s).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '')

/** Đếm số mã × kho và giá trị, tổng / đã giải trình. */
function tinh(list) {
  const t = { ma: 0, maDa: 0, gt: 0, gtDa: 0 }
  for (const r of list) {
    t.ma++
    t.gt += r.gia_tri
    if (r.noi_dung) {
      t.maDa++
      t.gtDa += r.gia_tri
    }
  }
  return t
}

function Thanh({ v, color, h = 'h-1.5' }) {
  return (
    <div className={`${h} overflow-hidden rounded-full bg-slate-100`}>
      <div className="h-full rounded-full" style={{ width: `${Math.min(100, (v || 0) * 100)}%`, background: color }} />
    </div>
  )
}

/** Thẻ tiến độ của 1 loại hàng; bấm để lọc. */
function TheTienDo({ label, color, t, chiTiet, chon, onClick }) {
  const xong = t.ma > 0 && t.maDa === t.ma
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={chon}
      className={`rounded-xl border bg-white p-3.5 text-left transition-colors ${chon ? 'border-blue-500 ring-2 ring-blue-100' : 'border-slate-200 hover:border-slate-300'}`}
    >
      <div className="mb-2 flex items-center gap-1.5 text-[11px] tracking-wide text-slate-400">
        {color && <span className="h-2 w-2 rounded-sm" style={{ background: color }} aria-hidden />}
        {label}
      </div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <span className={`num text-[20px] font-bold ${xong ? 'text-emerald-700' : 'text-slate-800'}`}>
          {fmtSo(t.maDa)}
          <span className="text-[13px] font-semibold text-slate-400">/{fmtSo(t.ma)} mã</span>
        </span>
        <span className={`num text-[13px] font-semibold ${xong ? 'text-emerald-700' : 'text-slate-500'}`}>
          {t.ma ? fmtPct(t.maDa / t.ma) : '–'}
        </span>
      </div>
      <Thanh v={t.ma ? t.maDa / t.ma : 0} color={xong ? 'var(--good)' : color || 'var(--s1)'} />
      <div className="mt-1.5 text-[11px] text-slate-500">
        Giá trị đã giải trình <span className="num font-semibold text-slate-700">{tr(t.gtDa)}</span>/
        <span className="num">{tr(t.gt)}</span> tr ({t.gt ? fmtPct(t.gtDa / t.gt) : '–'})
      </div>
      {chiTiet?.length > 1 && (
        <div className="mt-1.5 space-y-0.5 border-t border-slate-100 pt-1.5 text-[11px] text-slate-500">
          {chiTiet.map((c) => (
            <div key={c.label} className="flex justify-between gap-2">
              <span>{c.label}</span>
              <span className="num">
                {fmtSo(c.t.maDa)}/{fmtSo(c.t.ma)}
              </span>
            </div>
          ))}
        </div>
      )}
    </button>
  )
}

// Màu ô theo mức hoàn thành: chưa có mã nào / đang làm dở / xong
const muc = (t) => (t.maDa === t.ma ? 'xong' : t.maDa ? 'do' : 'chua')
const MAU_O = {
  xong: 'bg-emerald-50 text-emerald-700',
  do: 'bg-amber-50 text-amber-800',
  chua: 'bg-red-50 text-red-700',
}
const MAU_THANH = { xong: 'var(--good)', do: 'var(--st-warning)', chua: 'var(--bad)' }
const tyLe = (t) => (t.ma ? t.maDa / t.ma : 1)
const conLai = (t) => t.ma - t.maDa

/** Ô "đã/tổng" của 1 loại hàng, tô màu theo mức hoàn thành. */
function OTienDo({ t, onClick, dam }) {
  if (!t || !t.ma) return <td className="border-l border-slate-100 px-2 py-1.5 text-center text-slate-300">·</td>
  const m = muc(t)
  return (
    <td
      onClick={onClick}
      title={`Đã giải trình ${t.maDa}/${t.ma} mã × kho · ${tr(t.gtDa)}/${tr(t.gt)} triệu VNĐ${onClick ? ' — bấm để xem lô và giải trình' : ''}`}
      className={`border-l border-white px-2 py-1.5 text-center ${MAU_O[m]} ${onClick ? 'cursor-pointer hover:brightness-95 hover:ring-1 hover:ring-inset hover:ring-blue-400' : ''}`}
    >
      <span className={`num inline-flex items-center gap-1 text-[12px] ${dam ? 'font-bold' : 'font-medium'}`}>
        {m === 'xong' && <Check size={11} aria-hidden />}
        {fmtSo(t.maDa)}
        <span className="font-normal opacity-60">/{fmtSo(t.ma)}</span>
      </span>
    </td>
  )
}

/** Cột tổng: thanh tiến độ + %, số mã còn lại. */
function OTong({ t, dam }) {
  if (!t.ma) return <td className="px-3 py-1.5 text-center text-slate-300">·</td>
  const m = muc(t)
  return (
    <td className="border-l border-slate-200 px-3 py-1.5">
      <div className="flex items-center gap-2">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full rounded-full" style={{ width: `${tyLe(t) * 100}%`, background: MAU_THANH[m] }} />
        </div>
        <span className={`num w-10 text-right text-[12px] ${dam ? 'font-bold' : 'font-semibold'} ${m === 'xong' ? 'text-emerald-700' : 'text-slate-700'}`}>
          {fmtPct(tyLe(t))}
        </span>
      </div>
      <div className="num mt-0.5 flex justify-between text-[11px] text-slate-400">
        <span>
          {fmtSo(t.maDa)}/{fmtSo(t.ma)} mã
        </span>
        {m === 'xong' ? <span className="text-emerald-700">Xong</span> : <span className="text-red-600">còn {fmtSo(conLai(t))}</span>}
      </div>
    </td>
  )
}

/** Cột giá trị: đã giải trình / tổng (triệu) + %. */
function OGiaTri({ t, dam }) {
  if (!t.ma) return <td className="px-3 py-1.5 text-center text-slate-300">·</td>
  return (
    <td className="num whitespace-nowrap px-3 py-1.5 text-right">
      <div className={`text-[12px] ${dam ? 'font-bold text-slate-800' : 'text-slate-700'}`}>{t.gt ? fmtPct(t.gtDa / t.gt) : '–'}</div>
      <div className="text-[11px] text-slate-400">
        {tr(t.gtDa)}/{tr(t.gt)} tr
      </div>
    </td>
  )
}

const SAP_XEP = [
  { value: 'bao_cao', label: 'Thứ tự báo cáo' },
  { value: 'tien_do', label: 'Tiến độ thấp trước' },
  { value: 'con_lai', label: 'Còn nhiều mã trước' },
]
const soSanh = {
  tien_do: (a, b) => tyLe(a.tong) - tyLe(b.tong) || conLai(b.tong) - conLai(a.tong),
  con_lai: (a, b) => conLai(b.tong) - conLai(a.tong) || tyLe(a.tong) - tyLe(b.tong),
}

export default function GiaiTrinhTongHop({ cycledate, khoi, model, phienBan, onDrill }) {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState(null)
  const [loading, setLoading] = useState(false)
  const [nhom, setNhom] = useState('all')
  const [trangThai, setTrangThai] = useState('chua')
  const [bu, setBu] = useState('all')
  const [q, setQ] = useState('')
  const [sapXep, setSapXep] = useState('bao_cao')
  const [anXong, setAnXong] = useState(false)
  const [dong, setDong] = useState(() => new Set()) // BU đang thu gọn

  useEffect(() => {
    let huy = false
    setLoading(true)
    setErr(null)
    layTongHopGiaiTrinh(cycledate, khoi)
      .then((r) => !huy && setRows(r))
      .catch((e) => !huy && setErr(e.message))
      .finally(() => !huy && setLoading(false))
    return () => {
      huy = true
    }
  }, [cycledate, khoi, phienBan])

  // Thứ tự + tên hiển thị BU / nhóm SP theo bảng báo cáo
  const ten = useMemo(() => {
    const bu = new Map(model.bus.map((g, i) => [g.bu, { ten: g.ten, i }]))
    const nhom = new Map(model.bus.flatMap((g) => g.nhom.map((r, j) => [`${g.bu}|${r.nhom_sp}`, { ten: r.ten, j }])))
    return {
      bu: (b) => bu.get(b)?.ten || b,
      nhom: (b, n) => nhom.get(`${b}|${n}`)?.ten || n,
      thuTuBu: (b) => bu.get(b)?.i ?? 999,
      thuTuNhom: (b, n) => nhom.get(`${b}|${n}`)?.j ?? 999,
    }
  }, [model])

  const nhomChon = NHOM_GIAI_TRINH.find((n) => n.key === nhom)
  const nhomHien = nhomChon ? [nhomChon] : NHOM_GIAI_TRINH
  const loaiHien = nhomHien.flatMap((n) => n.loai)
  const theoNhom = useMemo(() => (rows || []).filter((r) => !nhomChon || LOAI.get(r.loai)?.nhom === nhomChon), [rows, nhomChon])

  const the = useMemo(() => {
    if (!rows) return null
    return {
      all: tinh(rows),
      ...Object.fromEntries(
        NHOM_GIAI_TRINH.map((n) => [
          n.key,
          {
            t: tinh(rows.filter((r) => LOAI.get(r.loai)?.nhom === n)),
            chiTiet: n.loai.map((l) => ({ label: l.label, t: tinh(rows.filter((r) => r.loai === l.key)) })),
          },
        ]),
      ),
    }
  }, [rows])

  // Bảng BU -> nhóm SP -> loại
  const tongLoai = (list) => ({
    tong: tinh(list),
    loai: Object.fromEntries(loaiHien.map((l) => [l.key, tinh(list.filter((r) => r.loai === l.key))])),
  })
  const bang = useMemo(() => {
    const m = new Map()
    for (const r of theoNhom) {
      if (!m.has(r.bu)) m.set(r.bu, new Map())
      const g = m.get(r.bu)
      if (!g.has(r.nhom_sp)) g.set(r.nhom_sp, [])
      g.get(r.nhom_sp).push(r)
    }
    const ss = soSanh[sapXep]
    return [...m.entries()]
      .map(([b, g]) => ({
        bu: b,
        ...tongLoai([...g.values()].flat()),
        nhom: [...g.entries()]
          .map(([n, list]) => ({ nhom: n, ...tongLoai(list) }))
          .filter((r) => !anXong || conLai(r.tong) > 0)
          .sort(ss || ((a, c) => ten.thuTuNhom(b, a.nhom) - ten.thuTuNhom(b, c.nhom) || a.nhom.localeCompare(c.nhom, 'vi'))),
      }))
      .filter((g) => !anXong || conLai(g.tong) > 0)
      .sort(ss || ((a, c) => ten.thuTuBu(a.bu) - ten.thuTuBu(c.bu) || a.bu.localeCompare(c.bu, 'vi')))
  }, [theoNhom, loaiHien, ten, sapXep, anXong])
  const tongCong = useMemo(() => tongLoai(theoNhom), [theoNhom, loaiHien])
  const soBuXong = useMemo(() => {
    const buCon = new Set(theoNhom.filter((r) => !r.noi_dung).map((r) => r.bu))
    const tatCa = new Set(theoNhom.map((r) => r.bu))
    return { xong: tatCa.size - buCon.size, tong: tatCa.size }
  }, [theoNhom])
  const batTat = (b) =>
    setDong((cur) => {
      const n = new Set(cur)
      n.has(b) ? n.delete(b) : n.add(b)
      return n
    })

  const dsBu = useMemo(() => [...new Set((rows || []).map((r) => r.bu))].sort((a, b) => ten.thuTuBu(a) - ten.thuTuBu(b)), [rows, ten])

  const danhSach = useMemo(() => {
    const s = q.trim().toLowerCase()
    return theoNhom
      .filter((r) => trangThai === 'all' || (trangThai === 'da') === !!r.noi_dung)
      .filter((r) => bu === 'all' || r.bu === bu)
      .filter((r) => !s || [r.ma_bravo, r.ma_ncc, r.kho, r.ten_mat_hang, r.noi_dung, r.nguoi_cap_nhat].some((v) => v && v.toLowerCase().includes(s)))
      .sort((a, b) => !!a.noi_dung - !!b.noi_dung || b.gia_tri - a.gia_tri)
  }, [theoNhom, trangThai, bu, q])

  const moi = useMemo(
    () => (rows || []).reduce((m, r) => (r.cap_nhat_luc && (!m || r.cap_nhat_luc > m.cap_nhat_luc) ? r : m), null),
    [rows],
  )

  const drill = (b, n, loai) =>
    onDrill({
      bu: b,
      nhom: n,
      buTen: ten.bu(b),
      nhomTen: n ? ten.nhom(b, n) : undefined,
      cot: loai,
      label: LOAI.get(loai)?.label,
    })

  const xuatCsv = () =>
    taiCsv(
      danhSach.map((r) => ({
        loai_hang: LOAI.get(r.loai)?.nhom.label,
        phan_loai: LOAI.get(r.loai)?.label,
        bu: ten.bu(r.bu),
        nhom_sp: ten.nhom(r.bu, r.nhom_sp),
        ma_bravo: r.ma_bravo,
        ma_ncc: r.ma_ncc || '',
        ten_mat_hang: r.ten_mat_hang,
        kho: r.kho,
        so_luong: r.so_luong,
        so_lo: r.so_lo,
        gia_tri_trieu: Math.round(r.gia_tri * 100) / 100,
        giai_trinh: r.noi_dung || '',
        thang_du_kien: fmtThang(r.thang_du_kien),
        nguoi_giai_trinh: r.nguoi_cap_nhat || '',
        luc_giai_trinh: r.cap_nhat_luc || '',
      })),
      `tien_do_giai_trinh_${cycledate}.csv`,
    )

  if (err && !rows) return <LoadingBlock error={err} />
  if (!rows) return <LoadingBlock />

  return (
    <div className="space-y-4">
      {loading && <RefreshingBar />}
      {err && <div className="text-[12px] text-red-600">Không tải lại được: {err}</div>}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <TheTienDo label="Tất cả loại hàng" t={the.all} chon={nhom === 'all'} onClick={() => setNhom('all')} />
        {NHOM_GIAI_TRINH.map((n) => (
          <TheTienDo
            key={n.key}
            label={n.label}
            color={n.color}
            t={the[n.key].t}
            chiTiet={the[n.key].chiTiet}
            chon={nhom === n.key}
            onClick={() => setNhom((cur) => (cur === n.key ? 'all' : n.key))}
          />
        ))}
      </div>
      <div className="-mt-2 text-[11px] text-slate-400">
        Bấm thẻ để lọc theo loại hàng. Giải trình tách theo mã hàng × kho: cùng mã ở nhiều kho thì giải trình và đếm
        riêng từng kho. Một mã thuộc nhiều loại (vd vừa HSD dưới 6 tháng vừa tồn trên 24T) phải giải trình ở từng loại.
        {moi && (
          <>
            {' '}
            Cập nhật gần nhất: {moi.nguoi_cap_nhat} · {fmtLuc(moi.cap_nhat_luc)}.
          </>
        )}
      </div>

      <Panel
        title="Tiến độ theo BU / nhóm SP"
        subtitle={`Số mã × kho đã giải trình / cần giải trình${nhomChon ? ` · ${nhomChon.label}` : ''} · ${fmtSo(soBuXong.xong)}/${fmtSo(soBuXong.tong)} BU đã xong`}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <FilterSelect label="Sắp xếp" value={sapXep} options={SAP_XEP} onChange={setSapXep} />
            <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[13px] text-slate-600 hover:border-slate-300">
              <input type="checkbox" checked={anXong} onChange={(e) => setAnXong(e.target.checked)} className="accent-blue-600" />
              Ẩn nhóm đã xong
            </label>
            <button
              type="button"
              onClick={() => setDong(dong.size ? new Set() : new Set(bang.map((g) => g.bu)))}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[13px] text-slate-600 hover:bg-slate-50"
            >
              {dong.size ? 'Mở hết' : 'Thu gọn hết'}
            </button>
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slate-100 px-4 py-1.5 text-[11px] text-slate-500">
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-4 rounded-sm border border-red-100 bg-red-50" aria-hidden /> Chưa giải trình mã nào
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-4 rounded-sm border border-amber-100 bg-amber-50" aria-hidden /> Đang giải trình
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-4 rounded-sm border border-emerald-100 bg-emerald-50" aria-hidden /> Đã xong
          </span>
          <span className="ml-auto text-slate-400">Bấm ô để xem lô và giải trình · bấm tên BU để mở / thu gọn</span>
        </div>
        <div className="scroll-shadow overflow-x-auto">
          <table className="min-w-full border-separate border-spacing-0 text-[12px]">
            <thead className="bg-slate-50">
              <tr>
                <th rowSpan={2} className={`${TH} sticky left-0 z-[2] min-w-[220px] border-b border-slate-200 bg-slate-50 text-left`}>
                  BU / Nhóm SP
                </th>
                {nhomHien.map((n) =>
                  n.loai.length > 1 ? (
                    <th
                      key={n.key}
                      colSpan={n.loai.length}
                      className={`${TH} border-l border-slate-200 text-center`}
                      style={{ boxShadow: `inset 0 3px 0 ${n.color}` }}
                    >
                      {n.label}
                    </th>
                  ) : (
                    <th
                      key={n.key}
                      rowSpan={2}
                      className={`${TH} min-w-[96px] border-b border-l border-slate-200 text-center`}
                      style={{ boxShadow: `inset 0 3px 0 ${n.color}` }}
                    >
                      {n.loai[0].label}
                    </th>
                  ),
                )}
                <th rowSpan={2} className={`${TH} min-w-[180px] border-b border-l border-slate-200 text-left`}>
                  Tiến độ (số mã)
                </th>
                <th rowSpan={2} className={`${TH} border-b border-slate-200 text-right`}>
                  Giá trị đã GT
                </th>
              </tr>
              <tr>
                {nhomHien
                  .filter((n) => n.loai.length > 1)
                  .flatMap((n) =>
                    n.loai.map((l, i) => (
                      <th
                        key={l.key}
                        className={`border-b border-slate-200 px-2 pb-1.5 text-center text-[11px] font-medium normal-case text-slate-500 ${i === 0 ? 'border-l' : ''} min-w-[96px]`}
                      >
                        {l.label}
                      </th>
                    )),
                  )}
              </tr>
            </thead>
            <tbody>
              {bang.length === 0 && (
                <tr>
                  <td colSpan={loaiHien.length + 3} className="px-3 py-6 text-center text-slate-400">
                    {anXong && theoNhom.length ? 'Tất cả BU / nhóm SP đã giải trình xong.' : 'Không có mã nào cần giải trình.'}
                  </td>
                </tr>
              )}
              {bang.map((g) => (
                <FragmentBu key={g.bu} g={g} loaiHien={loaiHien} ten={ten} drill={drill} mo={!dong.has(g.bu)} onBatTat={() => batTat(g.bu)} />
              ))}
            </tbody>
            {bang.length > 1 && (
              <tfoot>
                <tr className="bg-slate-100 font-semibold text-slate-900">
                  <td className="sticky left-0 z-[1] border-t-2 border-slate-300 bg-slate-100 px-3 py-2 uppercase tracking-wide text-[11px]">
                    Tổng cộng
                  </td>
                  {loaiHien.map((l) => (
                    <OTienDo key={l.key} t={tongCong.loai[l.key]} dam />
                  ))}
                  <OTong t={tongCong.tong} dam />
                  <OGiaTri t={tongCong.tong} dam />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </Panel>

      <Panel
        title="Danh sách mã × kho cần giải trình"
        subtitle={`${fmtSo(danhSach.length)} mã × kho · ${tr(danhSach.reduce((s, r) => s + r.gia_tri, 0))} triệu VNĐ · chưa giải trình xếp trước, giá trị lớn trước`}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <FilterSelect
              label="Trạng thái"
              value={trangThai}
              options={[
                { value: 'chua', label: 'Chưa giải trình' },
                { value: 'da', label: 'Đã giải trình' },
                { value: 'all', label: 'Tất cả' },
              ]}
              onChange={setTrangThai}
            />
            <FilterSelect
              label="BU"
              value={bu}
              options={[{ value: 'all', label: 'Tất cả' }, ...dsBu.map((b) => ({ value: b, label: ten.bu(b) }))]}
              onChange={setBu}
            />
            <label className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[13px] focus-within:border-blue-500">
              <Search size={13} className="text-slate-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Tìm mã, mã NCC, kho, tên, giải trình…"
                className="w-44 outline-none"
              />
            </label>
            <button
              type="button"
              disabled={!danhSach.length}
              onClick={xuatCsv}
              className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <Download size={13} /> CSV
            </button>
          </div>
        }
      >
        <div className="scroll-shadow max-h-[70vh] overflow-auto">
          <table className="min-w-full text-[12px]">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr>
                <th className={`${TH} text-left`}>Loại hàng</th>
                <th className={`${TH} text-left`}>BU / Nhóm SP</th>
                <th className={`${TH} text-left`}>Mã hàng</th>
                <th className={`${TH} text-left`}>Mã NCC</th>
                <th className={`${TH} text-left`}>Tên mặt hàng</th>
                <th className={`${TH} text-left`}>Kho</th>
                <th className={`${TH} text-right`}>SL</th>
                <th className={`${TH} text-right`}>Số lô</th>
                <th className={`${TH} text-right`}>Giá trị (Tr)</th>
                <th className={`${TH} min-w-[280px] text-left`}>Giải trình</th>
              </tr>
            </thead>
            <tbody>
              {danhSach.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-3 py-6 text-center text-slate-400">
                    {trangThai === 'chua' && theoNhom.length ? 'Đã giải trình hết các mã × kho trong bộ lọc này.' : 'Không có mã nào.'}
                  </td>
                </tr>
              )}
              {danhSach.slice(0, HIEN_TOI_DA).map((r) => {
                const l = LOAI.get(r.loai)
                return (
                  <tr
                    key={`${r.loai}|${r.ma_bravo}|${r.kho}`}
                    onClick={() => drill(r.bu, r.nhom_sp, r.loai)}
                    title="Bấm để xem lô và giải trình"
                    className="cursor-pointer border-t border-slate-100 align-top hover:bg-blue-50"
                  >
                    <td className="whitespace-nowrap px-3 py-1.5">
                      <span className="flex items-center gap-1.5">
                        <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: l?.nhom.color }} aria-hidden />
                        {l?.label}
                      </span>
                    </td>
                    <td className="px-3 py-1.5">
                      <div>{ten.nhom(r.bu, r.nhom_sp)}</div>
                      <div className="text-[11px] text-slate-400">{ten.bu(r.bu)}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 font-mono">{r.ma_bravo}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 font-mono">{r.ma_ncc}</td>
                    <td className="min-w-[220px] px-3 py-1.5">{r.ten_mat_hang}</td>
                    <td className="whitespace-nowrap px-3 py-1.5">{r.kho}</td>
                    <td className="num px-3 py-1.5 text-right">{fmtSo(r.so_luong)}</td>
                    <td className="num px-3 py-1.5 text-right">{fmtSo(r.so_lo)}</td>
                    <td className="num px-3 py-1.5 text-right font-semibold">{fmtTr(r.gia_tri)}</td>
                    <td className="px-3 py-1.5">
                      {r.noi_dung ? (
                        <>
                          <div className="whitespace-pre-wrap text-slate-700">{r.noi_dung}</div>
                          {r.thang_du_kien && (
                            <div className="text-[11px] text-blue-700">Dự kiến: {fmtThang(r.thang_du_kien)}</div>
                          )}
                          <div className="text-[10px] text-slate-400">
                            {r.nguoi_cap_nhat} · {fmtLuc(r.cap_nhat_luc)}
                          </div>
                        </>
                      ) : (
                        <span className="text-red-500">Chưa giải trình</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {danhSach.length > HIEN_TOI_DA && (
            <div className="border-t border-slate-100 px-3 py-2 text-[11px] text-slate-400">
              Hiển thị {fmtSo(HIEN_TOI_DA)}/{fmtSo(danhSach.length)} mã × kho giá trị lớn nhất — lọc thêm hoặc tải CSV để xem hết.
            </div>
          )}
        </div>
      </Panel>
    </div>
  )
}

function FragmentBu({ g, loaiHien, ten, drill, mo, onBatTat }) {
  return (
    <>
      <tr className="font-semibold text-slate-900">
        <td
          onClick={onBatTat}
          className="sticky left-0 z-[1] cursor-pointer select-none border-t border-slate-200 bg-slate-50 px-3 py-2 hover:bg-slate-100"
        >
          <span className="flex items-center gap-1.5">
            <ChevronRight size={14} className={`shrink-0 text-slate-400 transition-transform ${mo ? 'rotate-90' : ''}`} />
            {ten.bu(g.bu)}
            <span className="num text-[11px] font-normal text-slate-400">· {fmtSo(g.nhom.length)} nhóm</span>
          </span>
        </td>
        {loaiHien.map((l) => (
          <OTienDo key={l.key} t={g.loai[l.key]} dam onClick={() => drill(g.bu, null, l.key)} />
        ))}
        <OTong t={g.tong} dam />
        <OGiaTri t={g.tong} dam />
      </tr>
      {mo &&
        g.nhom.map((r) => (
          <tr key={r.nhom}>
            <td className="sticky left-0 z-[1] border-t border-slate-100 bg-white py-1.5 pl-8 pr-3 text-slate-700">{ten.nhom(g.bu, r.nhom)}</td>
            {loaiHien.map((l) => (
              <OTienDo key={l.key} t={r.loai[l.key]} onClick={() => drill(g.bu, r.nhom, l.key)} />
            ))}
            <OTong t={r.tong} />
            <OGiaTri t={r.tong} />
          </tr>
        ))}
    </>
  )
}

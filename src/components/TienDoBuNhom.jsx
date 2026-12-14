import { useMemo, useState } from 'react'
import { NHOM_GIAI_TRINH } from '../lib/report'
import { fmtPct, fmtSo, fmtTr } from '../lib/format'
import { Check, ChevronRight, FilterSelect, Panel, TH } from './ui'

// Bảng tiến độ giải trình theo BU / nhóm SP × loại hàng (trước ở tab "Tiến độ giải trình").

const tr = (v) => (Math.abs(v) < 0.5 ? '0' : fmtTr(v))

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

/**
 * rows: mã × kho đã lọc theo BU / loại; loaiHien: các loại đang xem ({ key, label, nhom });
 * ten: { bu, nhom, thuTu, thuTuNhom }; onDrill(bu, nhom|null, loai) mở drawer chi tiết lô.
 */
export default function TienDoBuNhom({ rows, loaiHien, ten, onDrill }) {
  const [sapXep, setSapXep] = useState('bao_cao')
  const [anXong, setAnXong] = useState(false)
  const [dong, setDong] = useState(() => new Set()) // BU đang thu gọn

  // Tiêu đề 2 tầng: nhóm loại hàng → loại
  const nhomHien = useMemo(
    () =>
      NHOM_GIAI_TRINH.map((n) => ({ ...n, loai: n.loai.filter((l) => loaiHien.some((x) => x.key === l.key)) })).filter(
        (n) => n.loai.length,
      ),
    [loaiHien],
  )

  const bang = useMemo(() => {
    const tongLoai = (list) => ({
      tong: tinh(list),
      loai: Object.fromEntries(loaiHien.map((l) => [l.key, tinh(list.filter((r) => r.loai === l.key))])),
    })
    const m = new Map()
    for (const r of rows) {
      if (!m.has(r.bu)) m.set(r.bu, new Map())
      const g = m.get(r.bu)
      if (!g.has(r.nhom_sp)) g.set(r.nhom_sp, [])
      g.get(r.nhom_sp).push(r)
    }
    const ss = soSanh[sapXep]
    const ds = [...m.entries()]
      .map(([b, g]) => ({
        bu: b,
        ...tongLoai([...g.values()].flat()),
        nhom: [...g.entries()]
          .map(([n, list]) => ({ nhom: n, ...tongLoai(list) }))
          .filter((r) => !anXong || conLai(r.tong) > 0)
          .sort(ss || ((a, c) => ten.thuTuNhom(b, a.nhom) - ten.thuTuNhom(b, c.nhom) || a.nhom.localeCompare(c.nhom, 'vi'))),
      }))
      .filter((g) => !anXong || conLai(g.tong) > 0)
      .sort(ss || ((a, c) => ten.thuTu(a.bu) - ten.thuTu(c.bu) || a.bu.localeCompare(c.bu, 'vi')))
    return { ds, tongCong: tongLoai(rows) }
  }, [rows, loaiHien, ten, sapXep, anXong])

  const soBu = useMemo(() => {
    const con = new Set(rows.filter((r) => !r.noi_dung).map((r) => r.bu))
    const tatCa = new Set(rows.map((r) => r.bu))
    return { xong: tatCa.size - con.size, tong: tatCa.size }
  }, [rows])

  const batTat = (b) =>
    setDong((cur) => {
      const n = new Set(cur)
      n.has(b) ? n.delete(b) : n.add(b)
      return n
    })

  return (
    <Panel
      title="Tiến độ theo BU / nhóm SP"
      subtitle={`Số mã × kho đã giải trình / cần giải trình · ${fmtSo(soBu.xong)}/${fmtSo(soBu.tong)} BU đã xong`}
      right={
        <div className="flex flex-wrap items-center gap-2">
          <FilterSelect label="Sắp xếp" value={sapXep} options={SAP_XEP} onChange={setSapXep} />
          <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[13px] text-slate-600 hover:border-slate-300">
            <input type="checkbox" checked={anXong} onChange={(e) => setAnXong(e.target.checked)} className="accent-blue-600" />
            Ẩn nhóm đã xong
          </label>
          <button
            type="button"
            onClick={() => setDong(dong.size ? new Set() : new Set(bang.ds.map((g) => g.bu)))}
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
            {bang.ds.length === 0 && (
              <tr>
                <td colSpan={loaiHien.length + 3} className="px-3 py-6 text-center text-slate-400">
                  {anXong && rows.length ? 'Tất cả BU / nhóm SP đã giải trình xong.' : 'Không có mã nào cần giải trình.'}
                </td>
              </tr>
            )}
            {bang.ds.map((g) => (
              <FragmentBu key={g.bu} g={g} loaiHien={loaiHien} ten={ten} onDrill={onDrill} mo={!dong.has(g.bu)} onBatTat={() => batTat(g.bu)} />
            ))}
          </tbody>
          {bang.ds.length > 1 && (
            <tfoot>
              <tr className="bg-slate-100 font-semibold text-slate-900">
                <td className="sticky left-0 z-[1] border-t-2 border-slate-300 bg-slate-100 px-3 py-2 text-[11px] uppercase tracking-wide">
                  Tổng cộng
                </td>
                {loaiHien.map((l) => (
                  <OTienDo key={l.key} t={bang.tongCong.loai[l.key]} dam />
                ))}
                <OTong t={bang.tongCong.tong} dam />
                <OGiaTri t={bang.tongCong.tong} dam />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </Panel>
  )
}

function FragmentBu({ g, loaiHien, ten, onDrill, mo, onBatTat }) {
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
          <OTienDo key={l.key} t={g.loai[l.key]} dam onClick={() => onDrill(g.bu, null, l.key)} />
        ))}
        <OTong t={g.tong} dam />
        <OGiaTri t={g.tong} dam />
      </tr>
      {mo &&
        g.nhom.map((r) => (
          <tr key={r.nhom}>
            <td className="sticky left-0 z-[1] border-t border-slate-100 bg-white py-1.5 pl-8 pr-3 text-slate-700">{ten.nhom(g.bu, r.nhom)}</td>
            {loaiHien.map((l) => (
              <OTienDo key={l.key} t={r.loai[l.key]} onClick={() => onDrill(g.bu, r.nhom, l.key)} />
            ))}
            <OTong t={r.tong} />
            <OGiaTri t={r.tong} />
          </tr>
        ))}
    </>
  )
}

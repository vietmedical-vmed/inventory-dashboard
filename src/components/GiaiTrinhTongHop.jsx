import { useEffect, useMemo, useState } from 'react'
import { NHOM_GIAI_TRINH, fmtThang, layTongHopGiaiTrinh } from '../lib/report'
import { fmtPct, fmtSo, fmtTr } from '../lib/format'
import { taiCsv } from '../lib/exportExcel'
import { Download, FilterSelect, LoadingBlock, Panel, RefreshingBar, Search, TH } from './ui'

// loai -> { label, nhom }
const LOAI = new Map(NHOM_GIAI_TRINH.flatMap((n) => n.loai.map((l) => [l.key, { ...l, nhom: n }])))
const HIEN_TOI_DA = 500

// Triệu VNĐ; 0 hiện "0" (fmtTr hiện "-")
const tr = (v) => (Math.abs(v) < 0.5 ? '0' : fmtTr(v))
const fmtLuc = (s) => (s ? new Date(s).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '')

/** Đếm số mã và giá trị, tổng / đã giải trình. */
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

/** Ô tiến độ trong bảng BU / nhóm SP: "đã/tổng" + thanh. */
function OTienDo({ t, onClick, dam }) {
  if (!t || !t.ma) return <td className="px-3 py-1.5 text-center text-slate-300">–</td>
  const xong = t.maDa === t.ma
  return (
    <td
      onClick={onClick}
      title={`Đã giải trình ${t.maDa}/${t.ma} mã · ${tr(t.gtDa)}/${tr(t.gt)} triệu VNĐ${onClick ? ' — bấm để xem lô và giải trình' : ''}`}
      className={`px-3 py-1.5 ${onClick ? 'cursor-pointer hover:bg-blue-50' : ''}`}
    >
      <div className={`num mb-0.5 text-right text-[12px] ${dam ? 'font-bold' : ''} ${xong ? 'text-emerald-700' : t.maDa ? 'text-amber-700' : 'text-red-600'}`}>
        {fmtSo(t.maDa)}/{fmtSo(t.ma)}
      </div>
      <Thanh v={t.maDa / t.ma} color={xong ? 'var(--good)' : 'var(--st-warning)'} h="h-1" />
    </td>
  )
}

export default function GiaiTrinhTongHop({ cycledate, khoi, model, phienBan, onDrill }) {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState(null)
  const [loading, setLoading] = useState(false)
  const [nhom, setNhom] = useState('all')
  const [trangThai, setTrangThai] = useState('chua')
  const [bu, setBu] = useState('all')
  const [q, setQ] = useState('')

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
  const loaiHien = nhomChon ? nhomChon.loai : NHOM_GIAI_TRINH.flatMap((n) => n.loai)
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
  const bang = useMemo(() => {
    const m = new Map()
    for (const r of theoNhom) {
      if (!m.has(r.bu)) m.set(r.bu, new Map())
      const g = m.get(r.bu)
      if (!g.has(r.nhom_sp)) g.set(r.nhom_sp, [])
      g.get(r.nhom_sp).push(r)
    }
    return [...m.entries()]
      .sort(([a], [b]) => ten.thuTuBu(a) - ten.thuTuBu(b) || a.localeCompare(b, 'vi'))
      .map(([b, g]) => {
        const tatCa = [...g.values()].flat()
        return {
          bu: b,
          tong: tinh(tatCa),
          loai: Object.fromEntries(loaiHien.map((l) => [l.key, tinh(tatCa.filter((r) => r.loai === l.key))])),
          nhom: [...g.entries()]
            .sort(([a], [c]) => ten.thuTuNhom(b, a) - ten.thuTuNhom(b, c) || a.localeCompare(c, 'vi'))
            .map(([n, list]) => ({
              nhom: n,
              tong: tinh(list),
              loai: Object.fromEntries(loaiHien.map((l) => [l.key, tinh(list.filter((r) => r.loai === l.key))])),
            })),
        }
      })
  }, [theoNhom, loaiHien, ten])

  const dsBu = useMemo(() => [...new Set((rows || []).map((r) => r.bu))].sort((a, b) => ten.thuTuBu(a) - ten.thuTuBu(b)), [rows, ten])

  const danhSach = useMemo(() => {
    const s = q.trim().toLowerCase()
    return theoNhom
      .filter((r) => trangThai === 'all' || (trangThai === 'da') === !!r.noi_dung)
      .filter((r) => bu === 'all' || r.bu === bu)
      .filter((r) => !s || [r.ma_bravo, r.ten_mat_hang, r.noi_dung, r.nguoi_cap_nhat].some((v) => v && v.toLowerCase().includes(s)))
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
        ten_mat_hang: r.ten_mat_hang,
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
        Bấm thẻ để lọc theo loại hàng. Một mã thuộc nhiều loại (vd vừa HSD dưới 6 tháng vừa tồn trên 24T) phải giải trình
        ở từng loại và được đếm ở từng loại.
        {moi && (
          <>
            {' '}
            Cập nhật gần nhất: {moi.nguoi_cap_nhat} · {fmtLuc(moi.cap_nhat_luc)}.
          </>
        )}
      </div>

      <Panel
        title="Tiến độ theo BU / nhóm SP"
        subtitle={`Số mã đã giải trình / số mã cần giải trình${nhomChon ? ` · ${nhomChon.label}` : ''}`}
        right={<span className="text-[11px] text-slate-400">Bấm ô để xem lô và giải trình</span>}
      >
        <div className="scroll-shadow overflow-x-auto">
          <table className="min-w-full text-[12px]">
            <thead className="bg-slate-50">
              <tr>
                <th className={`${TH} text-left`}>BU / Nhóm SP</th>
                {loaiHien.map((l) => (
                  <th key={l.key} className={`${TH} min-w-[110px] text-right`}>
                    {l.label}
                  </th>
                ))}
                <th className={`${TH} min-w-[110px] text-right`}>Tổng</th>
                <th className={`${TH} text-right`}>% giá trị</th>
              </tr>
            </thead>
            <tbody>
              {bang.length === 0 && (
                <tr>
                  <td colSpan={loaiHien.length + 3} className="px-3 py-6 text-center text-slate-400">
                    Không có mã nào cần giải trình.
                  </td>
                </tr>
              )}
              {bang.map((g) => (
                <FragmentBu key={g.bu} g={g} loaiHien={loaiHien} ten={ten} drill={drill} />
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        title="Danh sách mã cần giải trình"
        subtitle={`${fmtSo(danhSach.length)} mã · ${tr(danhSach.reduce((s, r) => s + r.gia_tri, 0))} triệu VNĐ · chưa giải trình xếp trước, giá trị lớn trước`}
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
                placeholder="Tìm mã, tên, giải trình…"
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
                <th className={`${TH} text-left`}>Tên mặt hàng</th>
                <th className={`${TH} text-right`}>Số lô</th>
                <th className={`${TH} text-right`}>Giá trị (Tr)</th>
                <th className={`${TH} min-w-[280px] text-left`}>Giải trình</th>
              </tr>
            </thead>
            <tbody>
              {danhSach.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-slate-400">
                    {trangThai === 'chua' && theoNhom.length ? 'Đã giải trình hết các mã trong bộ lọc này.' : 'Không có mã nào.'}
                  </td>
                </tr>
              )}
              {danhSach.slice(0, HIEN_TOI_DA).map((r) => {
                const l = LOAI.get(r.loai)
                return (
                  <tr
                    key={`${r.loai}|${r.ma_bravo}`}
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
                    <td className="min-w-[220px] px-3 py-1.5">{r.ten_mat_hang}</td>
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
              Hiển thị {fmtSo(HIEN_TOI_DA)}/{fmtSo(danhSach.length)} mã giá trị lớn nhất — lọc thêm hoặc tải CSV để xem hết.
            </div>
          )}
        </div>
      </Panel>
    </div>
  )
}

function FragmentBu({ g, loaiHien, ten, drill }) {
  return (
    <>
      <tr className="border-t border-slate-200 bg-blue-50/60 font-semibold text-slate-900">
        <td className="px-3 py-1.5">{ten.bu(g.bu)}</td>
        {loaiHien.map((l) => (
          <OTienDo key={l.key} t={g.loai[l.key]} dam onClick={() => drill(g.bu, null, l.key)} />
        ))}
        <OTienDo t={g.tong} dam />
        <td className="num px-3 py-1.5 text-right">{g.tong.gt ? fmtPct(g.tong.gtDa / g.tong.gt) : '–'}</td>
      </tr>
      {g.nhom.map((r) => (
        <tr key={r.nhom} className="border-t border-slate-100">
          <td className="py-1.5 pl-6 pr-3 text-slate-700">{ten.nhom(g.bu, r.nhom)}</td>
          {loaiHien.map((l) => (
            <OTienDo key={l.key} t={r.loai[l.key]} onClick={() => drill(g.bu, r.nhom, l.key)} />
          ))}
          <OTienDo t={r.tong} />
          <td className="num px-3 py-1.5 text-right text-slate-500">{r.tong.gt ? fmtPct(r.tong.gtDa / r.tong.gt) : '–'}</td>
        </tr>
      ))}
    </>
  )
}

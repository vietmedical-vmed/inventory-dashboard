import { useEffect, useMemo, useState } from 'react'
import { LOAI_GOP, NHOM_GIAI_TRINH, bienDongCua, fmtThang, layTongHopGiaiTrinh } from '../lib/report'
import { fmtPct, fmtSo, fmtTr } from '../lib/format'
import { xuatBaoCaoGiaiTrinh } from '../lib/exportExcel'
import StackedBars from './StackedBars'
import TienDoBuNhom from './TienDoBuNhom'
import { BangHeSo } from './HeSoTieuChuan'
import { AlertTriangle, ChevronRight, FilterSelect, LoadingBlock, Panel, RefreshingBar, TH } from './ui'

// Màn họp: gom giải trình theo nội dung (lý do), không phải bấm từng ô.
// Giá trị: triệu VNĐ. Một lô có thể thuộc 2 loại (vd HSD dưới 6T và CLC trên 24T)
// nên không cộng giá trị các loại thành một tổng chung.

const DS_LOAI = NHOM_GIAI_TRINH.flatMap((n) => n.loai.map((l) => ({ ...l, nhom: n })))
const LOAI = new Map(DS_LOAI.map((l) => [l.key, l]))
const CHUA = '' // khoá lý do của mã chưa giải trình
const TOP_LO = 15 // số mã hiện khi mở 1 lý do
const TOP_SP = 10 // số sản phẩm ở "Cần chú ý"
const KHONG_DONG = '(Chưa có dòng sản phẩm)'

const tr = (v) => (Math.abs(v) < 0.5 ? '0' : fmtTr(v))
const thangCua = (d) => (d ? String(d).slice(0, 7) : '')
const fmtYm = (ym) => ym || ''

/** Khoá gom lý do: bỏ khác biệt hoa/thường, khoảng trắng, dấu chấm cuối. */
const khoaLyDo = (s) =>
  s
    ? s
        .normalize('NFC')
        .trim()
        .replace(/\s+/g, ' ')
        .replace(/[.;,]+$/, '')
        .toLocaleLowerCase('vi')
    : CHUA

// Dòng của nhóm giải trình theo lô (migration 0030) có lo: số lô, '#' = lô không số
const tenLo = (lo) => (lo === '#' ? '(không số)' : lo)

/** Gom danh sách mã × kho thành các lý do, lớn trước; "chưa giải trình" cuối. */
function gomLyDo(list, thangNay) {
  const m = new Map()
  for (const r of list) {
    const k = khoaLyDo(r.noi_dung)
    let g = m.get(k)
    if (!g) {
      g = { khoa: k, rows: [], gt: 0, ma: new Set(), kho: new Set(), thang: new Map(), nguoi: new Set(), van: new Map() }
      m.set(k, g)
    }
    g.rows.push(r)
    g.gt += r.gia_tri
    g.ma.add(r.ma_bravo)
    if (r.kho) g.kho.add(r.kho)
    if (r.nguoi_cap_nhat) g.nguoi.add(r.nguoi_cap_nhat)
    if (r.noi_dung) g.van.set(r.noi_dung.trim(), (g.van.get(r.noi_dung.trim()) || 0) + r.gia_tri)
    const t = thangCua(r.thang_du_kien)
    if (t) g.thang.set(t, (g.thang.get(t) || 0) + r.gia_tri)
  }
  return [...m.values()]
    .map((g) => {
      const ts = [...g.thang.keys()].sort()
      return {
        ...g,
        // Câu hiển thị: cách viết chiếm nhiều giá trị nhất
        text: [...g.van.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '',
        rows: g.rows.sort((a, b) => b.gia_tri - a.gia_tri),
        thangs: ts,
        quaHan: ts.filter((t) => t < thangNay).reduce((s, t) => s + g.thang.get(t), 0),
        khongNgay: g.rows.filter((r) => r.noi_dung && !r.thang_du_kien).reduce((s, r) => s + r.gia_tri, 0),
      }
    })
    .sort((a, b) => (a.khoa === CHUA) - (b.khoa === CHUA) || b.gt - a.gt)
}

const tong = (list) => list.reduce((s, r) => s + r.gia_tri, 0)
const tongDa = (list) => list.reduce((s, r) => s + (r.noi_dung ? r.gia_tri : 0), 0)

/** Thẻ KPI của 1 loại: giá trị, % đã giải trình, phần chưa giải trình. */
function TheLoai({ l, list, chon, onClick }) {
  const t = tong(list)
  const da = tongDa(list)
  const chua = t - da
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={chon}
      className={`min-w-0 rounded-xl border bg-white p-3 text-left transition-colors ${chon ? 'border-blue-500 ring-2 ring-blue-100' : 'border-slate-200 hover:border-slate-300'}`}
    >
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] tracking-wide text-slate-400">
        <span className="h-2 w-2 rounded-sm" style={{ background: l.nhom.color }} aria-hidden />
        {l.label}
      </div>
      <div className="num text-[20px] font-bold text-slate-800">
        {tr(t)} <span className="text-[12px] font-semibold text-slate-400">tr</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-red-100">
        <div className="h-full rounded-full" style={{ width: `${t ? (da / t) * 100 : 0}%`, background: 'var(--good)' }} />
      </div>
      <div className="mt-1 flex justify-between text-[11px]">
        <span className="text-emerald-700">Đã GT {t ? fmtPct(da / t) : '–'}</span>
        {chua >= 0.5 ? <span className="num text-red-600">chưa {tr(chua)} tr</span> : <span className="text-emerald-700">Xong</span>}
      </div>
    </button>
  )
}

/** Bảng lý do của 1 khối (1 loại × 1 BU), bấm dòng để mở danh sách mã. */
function BangLyDo({ list, thangNay, mo, onMo, ten, onDrill, loaiKey }) {
  const ds = useMemo(() => gomLyDo(list, thangNay), [list, thangNay])
  const t = tong(list)
  const da = tongDa(list)
  // Số lý do lớn nhất cộng lại >= 80% giá trị đã giải trình
  const coLyDo = ds.filter((g) => g.khoa !== CHUA)
  let acc = 0
  let n80 = 0
  for (const g of coLyDo) {
    if (acc >= 0.8 * da) break
    acc += g.gt
    n80++
  }
  return (
    <>
      {coLyDo.length >= 3 && da > 0 && (
        <div className="px-4 pb-1 pt-2 text-[11px] text-slate-500">
          {n80}/{coLyDo.length} lý do lớn nhất chiếm {fmtPct(acc / da)} giá trị đã giải trình.
        </div>
      )}
      <table className="min-w-full text-[12px]">
        <thead className="bg-slate-50">
          <tr>
            <th className={`${TH} w-full text-left`}>Lý do</th>
            <th className={`${TH} whitespace-nowrap text-right`}>Mã</th>
            <th className={`${TH} whitespace-nowrap text-right`}>Kho</th>
            <th className={`${TH} whitespace-nowrap text-right`}>Giá trị (Tr)</th>
            <th className={`${TH} whitespace-nowrap text-right`}>Tỷ trọng</th>
            <th className={`${TH} whitespace-nowrap text-left`}>Dự kiến xử lý</th>
          </tr>
        </thead>
        <tbody>
          {ds.map((g) => {
            const k = `${loaiKey}|${g.khoa}`
            const dangMo = mo.has(k)
            const chua = g.khoa === CHUA
            return (
              <FragmentLyDo
                key={g.khoa}
                g={g}
                t={t}
                chua={chua}
                dangMo={dangMo}
                onMo={() => onMo(k)}
                ten={ten}
                onDrill={onDrill}
                thangNay={thangNay}
              />
            )
          })}
        </tbody>
      </table>
    </>
  )
}

// Cột thêm ở bảng mã theo lý do: HSD luôn có; nhóm cận date thêm PL luân chuyển, nhóm chậm luân chuyển
// thêm PL HSD, hết date / hỏng thêm cả 2
const CAN_DATE = new Set(['hsd_6_12t', 'hsd_duoi_6t', 'het_han'])
const CHAM_LC = new Set(['clc_tren_24t', 'clc_tren_12t', 'het_han'])
const fmtNgay = (d) => (d ? String(d).slice(0, 10) : '')
// HSD của dòng mã × kho: một ngày, hoặc sớm nhất – muộn nhất khi các lô khác HSD (migration 0031)
const fmtHsd = (r) => (!r.hsd_min ? '' : r.hsd_min === r.hsd_max ? fmtNgay(r.hsd_min) : `${fmtNgay(r.hsd_min)} – ${fmtNgay(r.hsd_max)}`)

function FragmentLyDo({ g, t, chua, dangMo, onMo, ten, onDrill, thangNay }) {
  const coPlTon = g.rows.some((r) => CAN_DATE.has(r.loai))
  const coPlHsd = g.rows.some((r) => CHAM_LC.has(r.loai))
  const duKien = g.thangs.length === 0 ? '' : g.thangs.length === 1 ? fmtYm(g.thangs[0]) : `${fmtYm(g.thangs[0])} – ${fmtYm(g.thangs.at(-1))}`
  return (
    <>
      <tr onClick={onMo} className={`cursor-pointer border-t border-slate-100 align-top hover:bg-blue-50 ${chua ? 'bg-red-50/60' : ''}`}>
        <td className="px-3 py-1.5">
          <span className="flex items-start gap-1.5">
            <ChevronRight size={13} className={`mt-0.5 shrink-0 text-slate-400 transition-transform ${dangMo ? 'rotate-90' : ''}`} />
            {chua ? (
              <span className="font-semibold text-red-600">Chưa giải trình</span>
            ) : (
              <span className="whitespace-pre-wrap text-slate-800">{g.text}</span>
            )}
          </span>
          {!chua && g.nguoi.size > 0 && <div className="pl-5 text-[10px] text-slate-400">{[...g.nguoi].join(', ')}</div>}
        </td>
        <td className="num px-3 py-1.5 text-right">{fmtSo(g.ma.size)}</td>
        <td className="num px-3 py-1.5 text-right">{fmtSo(g.kho.size)}</td>
        <td className={`num px-3 py-1.5 text-right font-semibold ${chua ? 'text-red-600' : 'text-slate-800'}`}>{tr(g.gt)}</td>
        <td className="px-3 py-1.5">
          <div className="flex items-center justify-end gap-1.5">
            <div className="h-1.5 w-12 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full" style={{ width: `${t ? (g.gt / t) * 100 : 0}%`, background: chua ? 'var(--bad)' : 'var(--s1)' }} />
            </div>
            <span className="num w-11 text-right text-slate-600">{t ? fmtPct(g.gt / t) : ''}</span>
          </div>
        </td>
        <td className="whitespace-nowrap px-3 py-1.5">
          {duKien && <span className="text-blue-700">{duKien}</span>}
          {g.quaHan >= 0.5 && (
            <div className="flex items-center gap-1 text-[11px] text-red-600" title="Tháng dự kiến đã qua mà hàng vẫn còn tồn">
              <AlertTriangle size={11} /> quá hạn {tr(g.quaHan)} tr
            </div>
          )}
          {!chua && g.khongNgay >= 0.5 && <div className="text-[11px] text-amber-700">chưa có ngày: {tr(g.khongNgay)} tr</div>}
        </td>
      </tr>
      {dangMo && (
        <tr>
          <td colSpan={6} className="border-t border-slate-100 bg-slate-50/70 px-3 py-2">
            <table className="min-w-full text-[11.5px]">
              <thead>
                <tr className="text-left text-[10.5px] uppercase tracking-wide text-slate-400">
                  <th className="px-2 py-1 font-semibold">Mã hàng</th>
                  <th className="px-2 py-1 font-semibold">Mã NCC</th>
                  <th className="px-2 py-1 font-semibold">Tên mặt hàng</th>
                  <th className="px-2 py-1 font-semibold">Nhóm SP</th>
                  <th className="px-2 py-1 font-semibold">Kho</th>
                  <th className="px-2 py-1 font-semibold">HSD</th>
                  {coPlHsd && <th className="px-2 py-1 font-semibold">PL HSD</th>}
                  {coPlTon && <th className="px-2 py-1 font-semibold">PL Luân chuyển</th>}
                  <th className="px-2 py-1 text-right font-semibold">SL</th>
                  <th className="px-2 py-1 text-right font-semibold">Giá trị (Tr)</th>
                  <th className="px-2 py-1 font-semibold">Dự kiến</th>
                </tr>
              </thead>
              <tbody>
                {g.rows.slice(0, TOP_LO).map((r) => (
                  <tr
                    key={`${r.ma_bravo}|${r.kho}|${r.lo}|${r.nhom_sp}`}
                    onClick={() => onDrill(r)}
                    title={`${r.canh_bao ? 'Mã warning · ' : ''}Bấm để xem lô và sửa giải trình`}
                    className={`cursor-pointer border-t border-slate-200/70 hover:bg-white ${r.canh_bao ? 'text-orange-600' : ''}`}
                  >
                    <td className="whitespace-nowrap px-2 py-1 font-mono">
                      {r.canh_bao && <AlertTriangle size={11} className="mr-1 inline -translate-y-px" />}
                      {r.ma_bravo}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1 font-mono text-slate-500">{r.ma_ncc}</td>
                    <td className="min-w-[200px] px-2 py-1">{r.ten_mat_hang}</td>
                    <td className="px-2 py-1 text-slate-500">{ten.nhom(r.bu, r.nhom_sp)}</td>
                    <td className="whitespace-nowrap px-2 py-1">
                      {r.kho}
                      {r.lo && <span className="text-slate-400"> · lô {tenLo(r.lo)}</span>}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1">{fmtHsd(r)}</td>
                    {coPlHsd && <td className="whitespace-nowrap px-2 py-1">{r.pl_hsd}</td>}
                    {coPlTon && <td className="whitespace-nowrap px-2 py-1">{r.pl_ton}</td>}
                    <td className="num px-2 py-1 text-right">{fmtSo(r.so_luong)}</td>
                    <td className="num px-2 py-1 text-right font-semibold">{fmtTr(r.gia_tri)}</td>
                    <td className={`whitespace-nowrap px-2 py-1 ${thangCua(r.thang_du_kien) && thangCua(r.thang_du_kien) < thangNay ? 'text-red-600' : 'text-blue-700'}`}>
                      {fmtThang(r.thang_du_kien)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {g.rows.length > TOP_LO && (
              <div className="px-2 pt-1 text-[11px] text-slate-400">
                Hiện {TOP_LO}/{fmtSo(g.rows.length)} mã × kho giá trị lớn nhất — xuất Excel để xem hết.
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  )
}

/**
 * Gom dòng warning (mã × kho × loại) thành mã × kho; một mã × kho có thể ở nhiều loại
 * (vd cận date và CLC cùng lô) nên giá trị lấy loại lớn nhất, không cộng.
 */
function gomWarning(list) {
  const m = new Map()
  for (const r of list) {
    if (!r.canh_bao) continue
    const k = `${r.ma_bravo}|${r.kho}|${r.lo}`
    const g = m.get(k) || { khoa: k, loais: [], gt: 0, r }
    g.loais.push(r)
    if (r.gia_tri > g.gt) {
      g.gt = r.gia_tri
      g.r = r
    }
    m.set(k, g)
  }
  return [...m.values()].sort((a, b) => b.gt - a.gt)
}

/** Bảng mọi mã × kho có tick Warning trong phạm vi đang lọc (ds = gomWarning), mở bằng nút ở panel "Cần chú ý". */
function BangWarning({ ds, ten, thangNay, onDrill }) {
  return (
    <div className="border-b border-orange-100 bg-orange-50/40">
      <div className="flex items-center gap-1.5 px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-orange-700">
        <AlertTriangle size={12} /> Mã warning
        <span className="font-normal normal-case tracking-normal text-slate-400">
          {ds.length
            ? `· ${fmtSo(ds.length)} mã × kho · ${tr(ds.reduce((s, g) => s + g.gt, 0))} tr · giá trị theo loại lớn nhất khi mã thuộc nhiều loại`
            : '· mã × kho được tick Warning trong popup giải trình'}
        </span>
      </div>
      {ds.length === 0 ? (
        <div className="py-6 text-center text-[12px] text-slate-400">Chưa có mã nào được tick Warning.</div>
      ) : (
        <div className="scroll-shadow max-h-[60vh] overflow-auto">
          <table className="min-w-full text-[12px]">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr>
                <th className={`${TH} text-left`}>Mã hàng</th>
                <th className={`${TH} text-left`}>Mã NCC</th>
                <th className={`${TH} text-left`}>Tên mặt hàng</th>
                <th className={`${TH} text-left`}>BU / Nhóm SP</th>
                <th className={`${TH} text-left`}>Kho</th>
                <th className={`${TH} text-left`}>Loại</th>
                <th className={`${TH} whitespace-nowrap text-right`}>Giá trị (Tr)</th>
                <th className={`${TH} min-w-[280px] text-left`}>Giải trình</th>
                <th className={`${TH} whitespace-nowrap text-left`}>Dự kiến</th>
              </tr>
            </thead>
            <tbody>
              {ds.map((g) => {
                const r = g.r
                const t = thangCua(r.thang_du_kien)
                return (
                  <tr
                    key={g.khoa}
                    onClick={() => onDrill(r)}
                    title="Bấm để xem lô và sửa giải trình"
                    className="cursor-pointer border-t border-slate-100 align-top text-orange-700 hover:bg-orange-50"
                  >
                    <td className="whitespace-nowrap px-3 py-1.5 font-mono">{r.ma_bravo}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 font-mono text-orange-600/80">{r.ma_ncc}</td>
                    <td className="min-w-[200px] px-3 py-1.5">{r.ten_mat_hang}</td>
                    <td className="px-3 py-1.5">
                      <div>{ten.nhom(r.bu, r.nhom_sp)}</div>
                      <div className="text-[11px] text-slate-400">{ten.bu(r.bu)}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5">{r.kho}</td>
                    <td className="px-3 py-1.5">
                      <div className="flex flex-wrap gap-1">
                        {g.loais.map((x) => {
                          const l = LOAI.get(x.loai)
                          return (
                            <span
                              key={x.loai}
                              title={`${l?.label}: ${fmtTr(x.gia_tri)} tr`}
                              className="flex items-center gap-1 whitespace-nowrap rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-600"
                            >
                              <span className="h-2 w-2 rounded-sm" style={{ background: l?.nhom.color }} aria-hidden />
                              {l?.label}
                            </span>
                          )
                        })}
                      </div>
                    </td>
                    <td className="num whitespace-nowrap px-3 py-1.5 text-right font-semibold">{fmtTr(g.gt)}</td>
                    <td className="px-3 py-1.5">
                      <div className="whitespace-pre-wrap">{r.noi_dung}</div>
                      {r.nguoi_cap_nhat && <div className="text-[10px] text-slate-400">{r.nguoi_cap_nhat}</div>}
                    </td>
                    <td className={`whitespace-nowrap px-3 py-1.5 ${t && t < thangNay ? 'font-semibold text-red-600' : 'text-blue-700'}`}>
                      {fmtThang(r.thang_du_kien)}
                      {t && t < thangNay && <div className="text-[10px] font-normal">quá hạn</div>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

const TRANG_THAI = [
  { value: 'chua', label: 'Chưa giải trình' },
  { value: 'da', label: 'Đã giải trình' },
  { value: 'qua', label: 'Quá tháng dự kiến' },
  // so với kỳ trước (migration 0032)
  { value: 'thay_doi', label: 'Có thay đổi so với kỳ trước' },
  { value: 'moi_ps', label: 'Mới phát sinh, chưa GT' },
  { value: 'qua_han', label: 'Quá hạn, cần cập nhật' },
  { value: 'chua_cu', label: 'Chưa GT từ kỳ trước' },
  { value: 'cap_nhat', label: 'Đã cập nhật kỳ này' },
  { value: 'moi', label: 'Giải trình mới kỳ này' },
  { value: 'giu', label: 'Giữ nguyên từ kỳ trước' },
  { value: 'all', label: 'Tất cả' },
]
const NHOM_BIEN_DONG = new Set(['moi_ps', 'qua_han', 'chua_cu', 'cap_nhat', 'moi', 'giu'])

/** Quá tháng dự kiến: giải trình kỳ này có tháng dự kiến đã qua, hoặc giải trình kỳ cũ đã tới hạn mà hàng còn. */
const laQuaHan = (r, thangNay) =>
  r.trang_thai_gt === 'qua_han' || !!(r.noi_dung && thangCua(r.thang_du_kien) && thangCua(r.thang_du_kien) < thangNay)
const boDau = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()

/** Bảng mọi mã × kho (× lô) trong phạm vi đang lọc, lọc theo trạng thái giải trình (mặc định chưa giải trình) và tìm theo mã / mã NCC / tên / số lô. */
function BangChuaGt({ list: tatCa, ten, thangNay, onDrill, moTrangThai }) {
  const [trangThai, setTrangThai] = useState(moTrangThai?.value || 'chua')
  // Mở từ bảng "Giải trình so với kỳ trước" ở đầu tab
  useEffect(() => {
    if (moTrangThai?.value) setTrangThai(moTrangThai.value)
  }, [moTrangThai])
  const [tim, setTim] = useState('')
  const list = useMemo(() => {
    const q = boDau(tim.trim())
    return tatCa
      .filter((r) => {
        if (trangThai === 'chua' && r.noi_dung) return false
        if (trangThai === 'da' && !r.noi_dung) return false
        if (trangThai === 'qua' && !laQuaHan(r, thangNay)) return false
        if (NHOM_BIEN_DONG.has(trangThai) && bienDongCua(r) !== trangThai) return false
        if (trangThai === 'thay_doi' && bienDongCua(r) === 'giu') return false
        return !q || boDau(`${r.ma_bravo} ${r.ma_ncc} ${r.ten_mat_hang} ${r.lo && r.lo !== '#' ? r.lo : ''}`).includes(q)
      })
      .sort((a, b) => b.gia_tri - a.gia_tri)
  }, [tatCa, trangThai, tim, thangNay])
  const coGt = trangThai !== 'chua' || list.some((r) => r.noi_dung_cu)
  const tongGt = list.reduce((s, r) => s + r.gia_tri, 0)
  const tenTt = TRANG_THAI.find((x) => x.value === trangThai)?.label
  return (
    <Panel
      title={<span className={trangThai === 'chua' ? 'text-red-700' : ''}>{tenTt}</span>}
      subtitle={
        list.length
          ? `${fmtSo(list.length)} dòng (mã × kho trong 1 loại) · ${tr(tongGt)} tr · cộng các loại nên có thể tính trùng lô · bấm để xem lô và giải trình`
          : 'Mã × kho cần giải trình trong phạm vi đang lọc'
      }
      right={
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={tim}
            onChange={(e) => setTim(e.target.value)}
            placeholder="Tìm mã hàng, mã NCC, tên mặt hàng, số lô…"
            aria-label="Tìm mã hàng, mã NCC, tên mặt hàng, số lô"
            className="w-60 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[13px] focus:border-blue-500 focus:outline-none"
          />
          <FilterSelect label="Trạng thái" value={trangThai} options={TRANG_THAI} onChange={setTrangThai} />
        </div>
      }
    >
      {list.length === 0 ? (
        <div className="py-6 text-center text-[12px] text-slate-400">
          {tim.trim() ? 'Không có mã nào khớp tìm kiếm.' : trangThai === 'chua' ? 'Mọi mã đã được giải trình.' : 'Không có mã nào.'}
        </div>
      ) : (
        <div className="scroll-shadow max-h-[60vh] overflow-auto">
          <table className="min-w-full text-[12px]">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr>
                <th className={`${TH} w-10 text-right`}>#</th>
                <th className={`${TH} text-left`}>Mã hàng</th>
                <th className={`${TH} text-left`}>Mã NCC</th>
                <th className={`${TH} text-left`}>Tên mặt hàng</th>
                <th className={`${TH} text-left`}>Số lô</th>
                <th className={`${TH} text-left`}>BU / Nhóm SP</th>
                <th className={`${TH} text-left`}>Kho</th>
                <th className={`${TH} text-left`}>Loại</th>
                <th className={`${TH} whitespace-nowrap text-right`}>SL</th>
                <th className={`${TH} whitespace-nowrap text-right`}>Giá trị (Tr)</th>
                {coGt && <th className={`${TH} min-w-[280px] text-left`}>Giải trình</th>}
                {coGt && <th className={`${TH} whitespace-nowrap text-left`}>Dự kiến</th>}
              </tr>
            </thead>
            <tbody>
              {list.map((r, i) => {
                const l = LOAI.get(r.loai)
                const t = thangCua(r.thang_du_kien)
                const qua = laQuaHan(r, thangNay)
                return (
                  <tr
                    key={`${r.loai}|${r.bu}|${r.nhom_sp}|${r.ma_bravo}|${r.kho}|${r.lo}`}
                    onClick={() => onDrill(r)}
                    title={r.moi_phat_sinh ? 'Mới phát sinh: kỳ trước chưa phải giải trình · bấm để xem lô và giải trình' : 'Bấm để xem lô và giải trình'}
                    className={`cursor-pointer border-t border-slate-100 align-top hover:bg-blue-50 ${r.moi_phat_sinh ? 'bg-amber-50' : ''} ${r.canh_bao ? 'text-orange-700' : ''}`}
                  >
                    <td className="num px-3 py-1.5 text-right text-slate-400">{i + 1}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 font-mono">
                      {r.canh_bao && <AlertTriangle size={11} className="mr-1 inline -translate-y-px text-orange-500" />}
                      {r.ma_bravo}
                      {r.moi_phat_sinh && (
                        <span className="ml-1 rounded bg-amber-200 px-1 py-px font-sans text-[10px] font-semibold text-amber-900">Mới</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 font-mono text-slate-500">{r.ma_ncc}</td>
                    <td className="min-w-[200px] px-3 py-1.5">{r.ten_mat_hang}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 font-mono">{r.lo ? tenLo(r.lo) : ''}</td>
                    <td className="px-3 py-1.5">
                      <div>{ten.nhom(r.bu, r.nhom_sp)}</div>
                      <div className="text-[11px] text-slate-400">{ten.bu(r.bu)}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5">{r.kho}</td>
                    <td className="whitespace-nowrap px-3 py-1.5">
                      <span className="flex items-center gap-1 text-[11px] text-slate-600">
                        <span className="h-2 w-2 rounded-sm" style={{ background: l?.nhom.color }} aria-hidden />
                        {l?.label}
                      </span>
                    </td>
                    <td className="num whitespace-nowrap px-3 py-1.5 text-right">{fmtSo(r.so_luong)}</td>
                    <td className="num whitespace-nowrap px-3 py-1.5 text-right font-semibold">{fmtTr(r.gia_tri)}</td>
                    {coGt && (
                      <td className="px-3 py-1.5">
                        {r.noi_dung ? (
                          <>
                            <div className="whitespace-pre-wrap">{r.noi_dung}</div>
                            <div className="text-[10px] text-slate-400">
                              {r.nguoi_cap_nhat}
                              {r.trang_thai_gt === 'giu' && r.thang_gt && thangCua(r.thang_gt) < thangNay && ` · giữ từ kỳ ${fmtThang(r.thang_gt)}`}
                              {r.trang_thai_gt === 'cap_nhat' && ' · đã cập nhật kỳ này'}
                            </div>
                            {r.trang_thai_gt === 'cap_nhat' && r.noi_dung_cu && (
                              <div className="mt-0.5 whitespace-pre-wrap text-[11px] text-slate-400 line-through">{r.noi_dung_cu}</div>
                            )}
                          </>
                        ) : r.trang_thai_gt === 'qua_han' ? (
                          <>
                            <span className="font-semibold text-amber-700">Quá hạn, cần cập nhật</span>
                            <div className="whitespace-pre-wrap text-[11px] text-slate-500">
                              Kỳ {fmtThang(r.thang_gt_cu)}: {r.noi_dung_cu}
                            </div>
                          </>
                        ) : (
                          <span className="italic text-red-600">Chưa giải trình</span>
                        )}
                      </td>
                    )}
                    {coGt && (
                      <td className={`whitespace-nowrap px-3 py-1.5 ${qua ? 'font-semibold text-red-600' : 'text-blue-700'}`}>
                        {fmtThang(r.thang_du_kien || r.thang_du_kien_cu)}
                        {qua && <div className="text-[10px] font-normal">quá hạn</div>}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}

/** Khối hiển thị: [{ key, title, color, list, con: [{ key, title, color, list }] }] theo cách trình bày. */
function dungKhoi(list0, cach, loaiHien, ten) {
  const nhomTheo = (list, f) => {
    const m = new Map()
    for (const r of list) {
      const k = f(r)
      if (!m.has(k)) m.set(k, [])
      m.get(k).push(r)
    }
    return m
  }
  if (cach === 'loai') {
    const m = nhomTheo(list0, (r) => r.loai)
    return loaiHien
      .filter((l) => m.has(l.key))
      .map((l) => {
        const list = m.get(l.key)
        const b = nhomTheo(list, (r) => r.bu)
        return {
          key: l.key,
          title: l.label,
          color: l.nhom.color,
          list,
          con: [...b.entries()]
            .sort((x, y) => tong(y[1]) - tong(x[1]))
            .map(([k, v]) => ({ key: `${l.key}|${k}`, title: ten.bu(k), list: v })),
        }
      })
  }
  const m = nhomTheo(list0, (r) => r.bu)
  return [...m.entries()]
    .sort((x, y) => ten.thuTu(x[0]) - ten.thuTu(y[0]))
    .map(([k, list]) => {
      const l = nhomTheo(list, (r) => r.loai)
      return {
        key: k,
        title: ten.bu(k),
        list,
        con: loaiHien.filter((x) => l.has(x.key)).map((x) => ({ key: `${k}|${x.key}`, title: x.label, color: x.nhom.color, list: l.get(x.key) })),
      }
    })
}

const CACH_XEM = [
  { value: 'loai', label: 'Loại hàng → BU' },
  { value: 'bu', label: 'BU → Loại hàng' },
]

/**
 * phan: 'bao_cao' (tab Báo cáo giải trình: kế hoạch xử lý, tiến độ, hệ số, tổng hợp theo lý do) hoặc
 * 'chi_tiet' (tab Chi tiết giải trình: cần chú ý, mã warning). Hai tab dùng chung một instance nên giữ
 * chung dữ liệu đã tải; tab Chi tiết luôn xem mọi loại.
 */
export default function BaoCaoGiaiTrinh({ phan = 'bao_cao', cycledate, khoi, model, bu, nhom, tenLoc, onChuyenBu, xuatRef, phienBan, onDrill, heSo, onHeSo, moTrangThai }) {
  const chiTiet = phan === 'chi_tiet'
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState(null)
  const [loading, setLoading] = useState(false)
  const [loaiChon, setLoai] = useState('all')
  // Tab Chi tiết không có thẻ chọn loại: luôn xem mọi loại (2 tab dùng chung state)
  const loai = chiTiet ? 'all' : loaiChon
  const [cach, setCach] = useState('loai')
  // Bảng mã warning trong panel "Cần chú ý": chỉ hiện khi bấm nút
  const [moWarning, setMoWarning] = useState(false)
  // Tab đang mở ở phần tổng hợp (khoá loại hoặc BU)
  const [tab, setTab] = useState(null)
  const [mo, setMo] = useState(() => new Set())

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

  const ten = useMemo(() => {
    const b = new Map(model.bus.map((g, i) => [g.bu, { ten: g.ten, i }]))
    const n = new Map(model.bus.flatMap((g) => g.nhom.map((r, j) => [`${g.bu}|${r.nhom_sp}`, { ten: r.ten, j }])))
    return {
      bu: (x) => b.get(x)?.ten || x,
      nhom: (x, y) => n.get(`${x}|${y}`)?.ten || y,
      thuTu: (x) => b.get(x)?.i ?? 999,
      thuTuNhom: (x, y) => n.get(`${x}|${y}`)?.j ?? 999,
    }
  }, [model])

  // Tháng của snapshot: dự kiến xử lý trước tháng này mà hàng còn tồn = quá hạn
  const thangNay = thangCua(cycledate)
  // Lọc BU / nhóm SP theo bộ lọc chung trên header
  const theoBu = useMemo(
    () => (rows || []).filter((r) => (bu === 'all' || r.bu === bu) && (!nhom.size || nhom.has(`${r.bu}|${r.nhom_sp}`))),
    [rows, bu, nhom],
  )
  const loaiHien = useMemo(() => (loai === 'all' ? DS_LOAI : DS_LOAI.filter((l) => l.key === loai)), [loai])
  const loc = useMemo(() => theoBu.filter((r) => loai === 'all' || r.loai === loai), [theoBu, loai])

  // Khối hiển thị (theo loại đang chọn ở thẻ): dùng cho xuất Excel
  const khoi2 = useMemo(() => dungKhoi(loc, cach, loaiHien, ten), [loc, cach, loaiHien, ten])
  // Tab của phần tổng hợp: trình bày theo loại thì luôn đủ các loại (thẻ KPI chỉ chọn tab),
  // theo BU thì mỗi BU một tab, trong tab chỉ các loại đang chọn
  const dsTab = useMemo(
    () => (cach === 'loai' ? dungKhoi(theoBu, 'loai', DS_LOAI, ten) : khoi2),
    [cach, theoBu, ten, khoi2],
  )
  const tabMuon = cach === 'loai' && loai !== 'all' ? loai : tab
  const tabHien = dsTab.find((k) => k.key === tabMuon) || dsTab[0]
  const chonTab = (k) => {
    setTab(k)
    // Đang lọc 1 loại bằng thẻ: đổi tab thì đổi luôn loại để thẻ, biểu đồ và tab khớp nhau
    if (cach === 'loai' && loai !== 'all') setLoai(k)
  }

  // Kế hoạch xử lý theo tháng dự kiến (chỉ mã đã giải trình)
  const keHoach = useMemo(() => {
    const cot = new Map()
    const cong = (k, r) => {
      if (!cot.has(k)) cot.set(k, Object.fromEntries(NHOM_GIAI_TRINH.map((n) => [n.key, 0])))
      cot.get(k)[LOAI.get(r.loai).nhom.key] += r.gia_tri
    }
    for (const r of loc) {
      if (!r.noi_dung) continue
      const t = thangCua(r.thang_du_kien)
      cong(!t ? 'z_khong' : t < thangNay ? 'a_qua' : t, r)
    }
    const keys = [...cot.keys()].sort()
    const nhan = (k) => (k === 'a_qua' ? 'Quá hạn' : k === 'z_khong' ? 'Chưa có ngày' : fmtYm(k))
    return {
      categories: keys.map(nhan),
      series: NHOM_GIAI_TRINH.map((n) => ({ key: n.key, label: n.label, color: n.color, values: keys.map((k) => cot.get(k)[n.key]) })),
      co: keys.length > 0,
    }
  }, [loc, thangNay])

  // Điểm cần chú ý: quá hạn dự kiến lớn nhất
  const chuY = useMemo(
    () => ({
      qua: loc
        .filter((r) => laQuaHan(r, thangNay))
        .sort((a, b) => b.gia_tri - a.gia_tri)
        .slice(0, 10),
    }),
    [loc, thangNay],
  )

  // Top sản phẩm (dm_vat_tu.san_pham, bỏ ", phải/trái") giá trị lớn nhất. Xem mọi loại thì giá trị mã × kho
  // tính mỗi lô 1 lần (gia_tri_hop) vì một lô có thể vừa cận date vừa chậm luân chuyển; xem 1 loại thì cộng thẳng.
  const topSp = useMemo(() => {
    const m = new Map()
    for (const r of loc) {
      const t = r.dong_sp || ''
      let g = m.get(t)
      if (!g) m.set(t, (g = { ten: t, rows: [], khoa: new Map(), ma: new Set(), bu: new Set() }))
      g.rows.push(r)
      g.ma.add(r.ma_bravo)
      g.bu.add(r.bu)
      const k = `${r.bu}|${r.nhom_sp}|${r.ma_bravo}|${r.kho}|${r.lo}`
      g.khoa.set(k, loai === 'all' ? r.gia_tri_hop : (g.khoa.get(k) || 0) + r.gia_tri)
    }
    return [...m.values()]
      .map((g) => {
        const t = tong(g.rows)
        return { ...g, gt: [...g.khoa.values()].reduce((s, v) => s + v, 0), tyLeDa: t ? tongDa(g.rows) / t : 0, coChua: g.rows.some((r) => !r.noi_dung) }
      })
      // chỉ sản phẩm còn dòng chưa giải trình; giải trình đủ 100% thì không hiện
      .filter((g) => g.coChua)
      .sort((a, b) => b.gt - a.gt)
      .slice(0, TOP_SP)
  }, [loc, loai])
  const maxSp = topSp[0]?.gt || 0
  // Mã warning trong phạm vi đang lọc (bảng mở bằng nút ở "Cần chú ý")
  const dsWarning = useMemo(() => gomWarning(theoBu.filter((r) => loai === 'all' || r.loai === loai)), [theoBu, loai])

  // Mở chi tiết lô của 1 sản phẩm: mọi loại (gộp, mỗi lô 1 dòng) hoặc loại đang chọn ở thẻ
  const drillSp = (g) => {
    const b = g.bu.size === 1 ? [...g.bu][0] : bu !== 'all' ? bu : undefined
    // nhom: Set khoá 'bu|nhom_sp' đang lọc; drill theo nhóm chỉ khi lọc đúng 1 nhóm của BU này
    const k1 = nhom.size === 1 ? [...nhom][0] : null
    const n1 = k1 && b && k1.startsWith(`${b}|`) ? k1.slice(b.length + 1) : undefined
    onDrill({
      bu: b,
      buTen: b ? ten.bu(b) : undefined,
      nhom: n1,
      nhomTen: n1 ? ten.nhom(b, n1) : undefined,
      cot: loai === 'all' ? LOAI_GOP : loai,
      label: loai === 'all' ? 'Mọi loại cần giải trình' : LOAI.get(loai)?.label,
      dongSp: g.ten,
    })
  }

  const batMo = (k) =>
    setMo((cur) => {
      const n = new Set(cur)
      n.has(k) ? n.delete(k) : n.add(k)
      return n
    })

  const drill = (r) =>
    onDrill({
      bu: r.bu,
      nhom: r.nhom_sp,
      buTen: ten.bu(r.bu),
      nhomTen: ten.nhom(r.bu, r.nhom_sp),
      cot: r.loai,
      label: LOAI.get(r.loai)?.label,
      tim: r.ma_bravo,
    })

  // ←/→ chuyển BU như chuyển slide
  useEffect(() => {
    const onKey = (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      const el = e.target
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
      if (document.querySelector('[data-drawer]')) return
      onChuyenBu(e.key === 'ArrowRight' ? 1 : -1)
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onChuyenBu])

  // Nút "Xuất Excel" trên header gọi hàm này khi đang ở tab: xuất đúng loại / BU / cách trình bày đang xem
  const xuat = () =>
    xuatBaoCaoGiaiTrinh({
      khoi: khoi2.map((k) => ({ ...k, con: k.con.map((c) => ({ ...c, lyDo: gomLyDo(c.list, thangNay) })) })),
      cach,
      rows: loc,
      warning: gomWarning(theoBu.filter((r) => loai === 'all' || r.loai === loai)),
      ten,
      tenLoai: (x) => LOAI.get(x)?.label || x,
      cycledate,
      khoiTen: khoi,
      buTen: tenLoc,
      thangNay,
    })
  useEffect(() => {
    if (!xuatRef) return
    xuatRef.current = loc.length ? xuat : null
    return () => {
      xuatRef.current = null
    }
  })

  if (err && !rows) return <LoadingBlock error={err} />
  if (!rows) return <LoadingBlock />

  const daLoc = tongDa(loc)
  const tongLoc = tong(loc)

  return (
    <div className="space-y-4">
      {loading && <RefreshingBar />}
      {err && <div className="text-[12px] text-red-600">Không tải lại được: {err}</div>}

      {!chiTiet && (
        <>
      <div className="grid grid-cols-5 gap-3">
        {DS_LOAI.map((l) => (
          <TheLoai
            key={l.key}
            l={l}
            list={theoBu.filter((r) => r.loai === l.key)}
            chon={loai === l.key}
            onClick={() => {
              setLoai((cur) => (cur === l.key ? 'all' : l.key))
              setTab(l.key)
            }}
          />
        ))}
      </div>
      <div className="-mt-2 text-[11px] text-slate-400">
        Bấm thẻ để chỉ xem 1 loại (mở luôn tab của loại đó ở phần tổng hợp). Không cộng các loại với nhau: một lô có thể vừa cận date vừa chậm luân chuyển.
      </div>
        </>
      )}

      {!chiTiet && (
        <Panel
          title="Kế hoạch xử lý theo tháng dự kiến"
          subtitle={`Giá trị đã giải trình ${tr(daLoc)}/${tr(tongLoc)} tr theo tháng dự kiến${loai === 'all' ? ' · cộng các loại nên có thể tính trùng lô' : ''}`}
        >
          <div className="flex min-h-0 flex-1 flex-col px-3 pb-2 pt-3">
            {keHoach.co ? (
              <StackedBars categories={keHoach.categories} series={keHoach.series} height={220} fill />
            ) : (
              <div className="py-8 text-center text-[12px] text-slate-400">Chưa có giải trình nào.</div>
            )}
          </div>
        </Panel>
      )}

      {chiTiet && (
        <Panel
          title="Cần chú ý"
          subtitle="Sản phẩm giá trị lớn nhất chưa giải trình đủ; mã × kho đã quá tháng dự kiến xử lý"
          right={
            <button
              type="button"
              onClick={() => setMoWarning((v) => !v)}
              aria-expanded={moWarning}
              title={moWarning ? 'Ẩn bảng mã warning' : 'Xem bảng mã × kho có tick Warning'}
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12px] font-semibold ${moWarning ? 'border-orange-400 bg-orange-100 text-orange-800' : 'border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100'}`}
            >
              <AlertTriangle size={13} />
              Mã warning ({fmtSo(dsWarning.length)})
              <ChevronRight size={13} className={`transition-transform ${moWarning ? 'rotate-90' : ''}`} />
            </button>
          }
        >
          {moWarning && <BangWarning ds={dsWarning} ten={ten} thangNay={thangNay} onDrill={drill} />}
          <div className="border-b border-slate-100 px-4 py-2">
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-blue-700">Top {TOP_SP} sản phẩm giá trị lớn nhất chưa giải trình đủ</span>
              <span className="text-[11px] text-slate-400">
                {loai === 'all' ? 'mọi loại, mỗi lô tính 1 lần' : LOAI.get(loai)?.label} · bấm để xem lô và giải trình
              </span>
            </div>
            {topSp.length === 0 && <div className="py-3 text-[12px] text-slate-400">Mọi sản phẩm đã giải trình đủ.</div>}
            {topSp.map((g, i) => (
              <div
                key={g.ten}
                onClick={() => drillSp(g)}
                title={`${g.ten || KHONG_DONG} · ${fmtSo(g.ma.size)} mã · ${[...g.bu].map(ten.bu).join(', ')}`}
                className="grid cursor-pointer grid-cols-[18px_minmax(0,1fr)_56px_90px_64px] items-center gap-2 border-t border-slate-100 py-1 text-[12px] first:border-t-0 hover:bg-blue-50"
              >
                <span className="num text-right text-slate-400">{i + 1}</span>
                <span className={`truncate ${g.ten ? 'text-slate-800' : 'italic text-slate-500'}`}>{g.ten || KHONG_DONG}</span>
                <span className="num text-right text-slate-500">{fmtSo(g.ma.size)} mã</span>
                <span className="flex items-center justify-end gap-1.5">
                  <span className="h-1.5 w-10 overflow-hidden rounded-full bg-slate-100">
                    <span className="block h-full rounded-full" style={{ width: `${maxSp ? (g.gt / maxSp) * 100 : 0}%`, background: 'var(--s1)' }} />
                  </span>
                  <span className="num font-semibold text-slate-800">{tr(g.gt)}</span>
                </span>
                <span className={`num text-right text-[11px] ${g.coChua ? 'text-red-600' : 'text-emerald-700'}`} title="Tỷ lệ giá trị đã giải trình">
                  GT {fmtPct(g.tyLeDa)}
                </span>
              </div>
            ))}
          </div>
          <div>
            {[{ k: 'qua', title: 'Quá tháng dự kiến', list: chuY.qua, mau: 'text-amber-700' }].map((x) => (
              <div key={x.k} className="px-4 py-2">
                <div className={`mb-1 text-[11px] font-semibold uppercase tracking-wide ${x.mau}`}>{x.title}</div>
                {x.list.length === 0 && <div className="py-3 text-[12px] text-slate-400">Không có.</div>}
                {x.list.map((r) => (
                  <div
                    key={`${r.loai}|${r.ma_bravo}|${r.kho}|${r.lo}`}
                    onClick={() => drill(r)}
                    title={`${r.ten_mat_hang} · ${LOAI.get(r.loai)?.label} · ${ten.bu(r.bu)}${r.noi_dung ? `\n${r.noi_dung}` : ''}`}
                    className={`flex cursor-pointer items-baseline justify-between gap-2 border-t border-slate-100 py-1 text-[12px] hover:bg-blue-50 ${r.canh_bao ? 'text-orange-600' : ''}`}
                  >
                    <span className="min-w-0 truncate">
                      {r.canh_bao && <AlertTriangle size={11} className="mr-1 inline -translate-y-px" />}
                      <span className="font-mono">{r.ma_bravo}</span>
                      <span className="text-slate-400">
                        {' '}
                        · {r.kho}
                        {r.lo && ` · lô ${tenLo(r.lo)}`}
                      </span>
                      <span className="text-slate-500"> · {r.ten_mat_hang}</span>
                    </span>
                    <span className="num shrink-0 font-semibold">
                      {tr(r.gia_tri)}
                      {x.k === 'qua' && <span className="ml-1 font-normal text-red-600">{fmtThang(r.thang_du_kien || r.thang_du_kien_cu)}</span>}
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </Panel>
      )}

      {!chiTiet && (
        <TienDoBuNhom
          rows={loc}
          loaiHien={loaiHien}
          ten={ten}
          onDrill={(b, n, l) =>
            onDrill({
              bu: b,
              nhom: n,
              buTen: ten.bu(b),
              nhomTen: n ? ten.nhom(b, n) : undefined,
              cot: l,
              label: LOAI.get(l)?.label,
            })
          }
        />
      )}

      {!chiTiet && <BangHeSo ds={heSo || []} onMo={onHeSo} />}


      {!chiTiet && (dsTab.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white py-10 text-center text-[13px] text-slate-400">Không có mã nào cần giải trình.</div>
      ) : (
        <Panel
          title="Tổng hợp giải trình theo lý do"
          right={<FilterSelect label="Trình bày" value={cach} options={CACH_XEM} onChange={setCach} />}
          subtitle={
            cach === 'loai'
              ? `${tabHien.title}: ${tr(tong(tabHien.list))} triệu VNĐ · đã giải trình ${tong(tabHien.list) ? fmtPct(tongDa(tabHien.list) / tong(tabHien.list)) : '–'} · ${fmtSo(tabHien.con.length)} BU`
              : tabHien.con.map((c) => `${c.title} ${tr(tong(c.list))} tr`).join(' · ')
          }
        >
          <div role="tablist" className="flex overflow-x-auto border-b border-slate-200">
            {dsTab.map((k) => {
              const t = tong(k.list)
              const da = tongDa(k.list)
              const on = k.key === tabHien.key
              return (
                <button
                  key={k.key}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => chonTab(k.key)}
                  className={`-mb-px shrink-0 border-b-2 px-4 pb-2 pt-2.5 text-left transition-colors ${on ? 'border-blue-600 bg-blue-50/40' : 'border-transparent hover:bg-slate-50'}`}
                >
                  <span className={`flex items-center gap-1.5 whitespace-nowrap text-[13px] ${on ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>
                    {k.color && <span className="h-2 w-2 rounded-sm" style={{ background: k.color }} aria-hidden />}
                    {k.title}
                  </span>
                  <span className="num mt-0.5 block whitespace-nowrap text-[11px] text-slate-400">
                    {tr(t)} tr · đã GT{' '}
                    <span className={t - da >= 0.5 ? 'text-red-600' : 'text-emerald-700'}>{t ? fmtPct(da / t) : '–'}</span>
                  </span>
                </button>
              )
            })}
          </div>
          {tabHien.con.map((c) => {
            const ct = tong(c.list)
            const cda = tongDa(c.list)
            return (
              <div key={c.key} className="border-t border-slate-100 first:border-t-0">
                <div className="flex flex-wrap items-baseline justify-between gap-2 bg-slate-50/60 px-4 py-2">
                  <span className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-800">
                    {c.color && <span className="h-2 w-2 rounded-sm" style={{ background: c.color }} aria-hidden />}
                    {c.title}
                  </span>
                  <span className="num text-[12px] text-slate-600">
                    <span className="font-semibold text-slate-800">{tr(ct)} tr</span> · đã GT {ct ? fmtPct(cda / ct) : '–'}
                    {ct - cda >= 0.5 && <span className="text-red-600"> · chưa {tr(ct - cda)} tr</span>}
                  </span>
                </div>
                <BangLyDo list={c.list} thangNay={thangNay} mo={mo} onMo={batMo} ten={ten} onDrill={drill} loaiKey={c.key} />
              </div>
            )
          })}
        </Panel>
      ))}

      {chiTiet && (
        // id: đích cuộn khi bấm số ở bảng "Giải trình so với kỳ trước"
        <div id="ds-giai-trinh">
          <BangChuaGt list={loc} ten={ten} thangNay={thangNay} onDrill={drill} moTrangThai={moTrangThai} />
        </div>
      )}
    </div>
  )
}

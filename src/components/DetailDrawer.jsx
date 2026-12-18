import { useEffect, useMemo, useRef, useState } from 'react'
import {
  LOAI_GIAI_TRINH,
  LOAI_GOP,
  NHOM_GIAI_TRINH,
  fmtThang,
  khoaGt,
  khoaGtLo,
  khoaLoai,
  laKhoaLo,
  layChiTiet,
  layGiaiTrinh,
  loaiCuaDong,
  luuGiaiTrinh,
  luuGiaiTrinhLo,
  luuGiaiTrinhNhieuLoai,
  tachKhoaGt,
  thangChuaHet,
  thangInput,
} from '../lib/report'
import { fmtSo, fmtTr, fmtTr3 } from '../lib/format'
import { taiCsv } from '../lib/exportExcel'
import { AlertTriangle, XIcon } from './ui'

// 4 cột đầu cố định khi cuộn ngang (độ rộng cố định để tính vị trí left)
const CO_DINH = [
  { ten: 'Mã hàng', w: 136 },
  { ten: 'Mã NCC', w: 136 },
  { ten: 'Tên mặt hàng', w: 260 },
  { ten: 'Kho', w: 104 },
]
const W_CHON = 32 // cột checkbox giải trình, cũng cố định
const W_MIN_CO_DINH = 240 // vùng cố định tối thiểu khi ẩn bớt cột cố định
const COT = ['Số lô', 'HSD', 'SL', 'Đơn giá (Tr)', 'Giá trị (Tr)', 'PL HSD', 'Luân chuyển']
// Cột không cho ẩn
const LUON_HIEN = new Set(['Mã hàng'])

// Cột đang ẩn, nhớ giữa các lần mở (localStorage)
const KHOA_AN = 'chi_tiet_lo_an_cot'
const docAn = () => {
  try {
    return new Set(JSON.parse(localStorage.getItem(KHOA_AN) || '[]'))
  } catch {
    return new Set()
  }
}
const ghiAn = (s) => {
  try {
    localStorage.setItem(KHOA_AN, JSON.stringify([...s]))
  } catch {
    /* bỏ qua */
  }
}

/** Nút "Cột": popup tick ẩn / hiện từng cột. */
function ChonCot({ ds, an, onDoi, onHienHet }) {
  const [mo, setMo] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!mo) return
    const k = (e) => ref.current && !ref.current.contains(e.target) && setMo(false)
    window.addEventListener('mousedown', k)
    return () => window.removeEventListener('mousedown', k)
  }, [mo])
  const soAn = ds.filter((c) => an.has(c)).length
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setMo((v) => !v)}
        aria-expanded={mo}
        title="Ẩn / hiện cột"
        className={`rounded border px-2 py-1 text-sm ${soAn ? 'border-blue-400 bg-blue-50' : 'border-line hover:bg-band'}`}
      >
        Cột{soAn ? ` (ẩn ${soAn})` : ''} ▾
      </button>
      {mo && (
        <div className="absolute right-0 top-full z-30 mt-1 w-60 rounded-md border border-line bg-surface p-1 shadow-lg">
          <div className="max-h-[60vh] overflow-auto">
            {ds.map((c) => {
              const khoa = LUON_HIEN.has(c)
              return (
                <label
                  key={c}
                  className={`flex items-center gap-2 rounded px-2 py-1 text-sm ${khoa ? 'text-muted' : 'cursor-pointer hover:bg-band'}`}
                >
                  <input
                    type="checkbox"
                    checked={!an.has(c)}
                    disabled={khoa}
                    onChange={() => onDoi(c)}
                    className="h-3.5 w-3.5 accent-blue-600"
                  />
                  {c}
                </label>
              )
            })}
          </div>
          <button
            type="button"
            disabled={!soAn}
            onClick={onHienHet}
            className="mt-1 w-full rounded border-t border-line px-2 py-1 text-left text-sm text-blue-700 hover:bg-band disabled:text-muted"
          >
            Hiện tất cả cột
          </button>
        </div>
      )}
    </div>
  )
}

// Tên loại giải trình, vd hsd_6_12t -> 'HSD 6-12 tháng'
const TEN_LOAI = new Map(NHOM_GIAI_TRINH.flatMap((n) => n.loai.map((l) => [l.key, l.label])))
// Thứ tự hiển thị các loại
const THU_TU_LOAI = [...TEN_LOAI.keys()]
const xepLoai = (ds) => THU_TU_LOAI.filter((l) => ds.has(l))

// Mã không có trong shared.dm_vat_tu (hoặc san_pham trống)
const KHONG_DONG = '(Chưa có dòng sản phẩm)'
const TRONG = '__trong__' // giá trị bộ lọc cho nhóm không có dòng sản phẩm

// Khoá giải trình của 1 dòng lô: nhóm giải trình theo lô (nhom_gt_lo, migration 0030) theo mã × kho × lô,
// nhóm khác theo mã × kho
const khoaDong = (r) => (r.nhom_gt_lo ? khoaGtLo(r.ma_bravo, r.warehousecode, r.so_lo) : khoaGt(r.ma_bravo, r.warehousecode))

// yyyy-mm-dd hh:mm theo giờ máy
const fmtLuc = (s) => {
  if (!s) return ''
  const d = new Date(s)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function CheckBox({ checked, indeterminate = false, disabled = false, onChange, label }) {
  const ref = useRef(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate
  }, [indeterminate])
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={onChange}
      aria-label={label}
      className="h-3.5 w-3.5 cursor-pointer accent-blue-600 align-middle disabled:cursor-default disabled:opacity-30"
    />
  )
}

/** Một giải trình: nội dung, tháng dự kiến, người và lúc cập nhật. */
function GtMot({ g }) {
  const cb = !!g.canh_bao
  return (
    <>
      <div className={`whitespace-pre-wrap ${cb ? 'text-orange-600' : 'text-slate-700'}`}>
        {cb && <AlertTriangle size={11} className="mr-1 inline -translate-y-px" />}
        {g.noi_dung}
      </div>
      {g.thang_du_kien && <div className="text-[11px] text-blue-700">Dự kiến: {fmtThang(g.thang_du_kien)}</div>}
      <div className="text-[10px] text-slate-400">
        {g.nguoi_cap_nhat} · {fmtLuc(g.cap_nhat_luc)}
        {g.keThua && <span title="Lô chưa có giải trình riêng, đang dùng giải trình chung của mã × kho"> · chung mã × kho</span>}
        {g.ke_thua && g.thang_gt && (
          <span title="Giải trình kỳ trước, chưa tới tháng dự kiến nên giữ nguyên"> · giữ từ kỳ {fmtThang(g.thang_gt)}</span>
        )}
      </div>
    </>
  )
}

const CHUA_GT = <span className="text-slate-300">Chưa giải trình</span>

/**
 * Ô giải trình của 1 dòng lô. ds: [{ loai, g }] các loại của lô (màn 1 loại: 1 phần tử).
 * Màn gộp: mọi loại cùng nội dung + tháng thì hiện 1 lần, khác nhau thì hiện từng loại.
 */
function OGiaiTrinh({ ds, gop }) {
  const co = ds.filter((x) => x.g)
  if (!co.length) return CHUA_GT
  if (!gop) return <GtMot g={co[0].g} />
  const chung = co.length === ds.length && new Set(co.map((x) => `${x.g.noi_dung}|${x.g.thang_du_kien || ''}`)).size === 1
  if (chung) return <GtMot g={co[0].g} />
  return (
    <div className="space-y-1">
      {ds.map((x) => (
        <div key={x.loai}>
          <div className="text-[10px] font-semibold text-slate-500">{TEN_LOAI.get(x.loai)}</div>
          {x.g ? <GtMot g={x.g} /> : CHUA_GT}
        </div>
      ))}
    </div>
  )
}

/**
 * Hộp nhập giải trình cho các cặp mã × kho đã chọn.
 * hang: [{ khoa, ma_bravo, ma_ncc, kho, so_luong, gia_tri }] (SL, giá trị cộng các lô).
 * Chỉ đóng bằng nút X, Huỷ hoặc Esc: click ra ngoài không đóng để khỏi mất nội dung đang gõ.
 */
function GiaiTrinhModal({ hang, giaTriCu, thangCu, canhBaoCu, coCu, tenLoai, dsLoai, cycledate, chuaHetThang, onClose, onLuu }) {
  // Màn gộp: chọn loại được ghi (mặc định mọi loại các mã đã chọn có lô); màn 1 loại: dsLoai = null
  const [loaiChon, setLoaiChon] = useState(() => new Set(dsLoai || []))
  const [text, setText] = useState(giaTriCu)
  const [thang, setThang] = useState(thangCu)
  // Cờ warning: không bắt buộc, dòng lô của mã có cờ hiện chữ cam
  const [canhBao, setCanhBao] = useState(canhBaoCu)
  const [dangLuu, setDangLuu] = useState(false)
  const [loi, setLoi] = useState(null)
  // Bật sau lần bấm Lưu đầu tiên để tô đỏ ô còn trống
  const [daThu, setDaThu] = useState(false)
  const thieuText = !text.trim()
  const thieuThang = !thang
  // Có dòng giải trình theo lô (nhóm giải trình theo lô)
  const coLo = hang.some((h) => h.so_lo != null)
  const donVi = coLo ? (hang.every((h) => h.so_lo != null) ? 'lô' : 'mã × kho / lô') : 'mã × kho'

  useEffect(() => {
    const k = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [onClose])

  const ghi = async (noiDung, thangDk, cb) => {
    if (dsLoai && !loaiChon.size) {
      setLoi('Chọn ít nhất một loại để ghi giải trình.')
      return
    }
    setDangLuu(true)
    setLoi(null)
    try {
      await onLuu(noiDung, thangDk, cb, xepLoai(loaiChon))
    } catch (e) {
      setLoi(e.message)
      setDangLuu(false)
    }
  }

  // Cả 2 trường bắt buộc
  const luu = () => {
    setDaThu(true)
    if (thieuText || thieuThang) {
      setLoi(thieuText && thieuThang ? 'Nhập nội dung giải trình và tháng dự kiến.' : thieuText ? 'Nhập nội dung giải trình.' : 'Chọn tháng dự kiến.')
      return
    }
    if (
      chuaHetThang &&
      !window.confirm(`Tháng ${fmtThang(cycledate)} chưa kết thúc, số liệu tồn kho còn thay đổi.\nVẫn lưu giải trình cho kỳ này?`)
    )
      return
    ghi(text, thang, canhBao)
  }

  const xoa = () => {
    const o = dsLoai ? ` ở ${loaiChon.size} loại đang tick` : ''
    const lo = coLo ? '\nLô xoá giải trình riêng thì dùng lại giải trình chung của mã × kho (nếu có).' : ''
    if (window.confirm(`Xoá giải trình của ${hang.length} ${donVi} đã chọn${o}?${lo}`)) ghi('', '', false)
  }

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4"
      // không để click nền lan ra đóng drawer chi tiết; popup không đóng khi click ra ngoài
      onClick={(e) => e.stopPropagation()}
    >
      <div className="relative w-full max-w-2xl rounded-xl bg-white p-4 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng"
          title="Đóng (Esc)"
          className="absolute right-3 top-3 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <XIcon size={18} />
        </button>
        <div className="mb-3 pr-8 text-[15px] text-slate-600">
          Giải trình · <span className="font-semibold text-slate-900">{tenLoai}</span>
        </div>
        <div className="mb-3 max-h-48 overflow-auto rounded-md border border-slate-200">
          <table className="min-w-full text-[12px]">
            <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
              <tr>
                <th className="px-2 py-1 font-semibold">Mã hàng</th>
                <th className="px-2 py-1 font-semibold">Mã NCC</th>
                <th className="px-2 py-1 font-semibold">Kho</th>
                {coLo && <th className="px-2 py-1 font-semibold">Số lô</th>}
                <th className="px-2 py-1 text-right font-semibold">SL</th>
                <th className="px-2 py-1 text-right font-semibold">Giá trị (Tr)</th>
              </tr>
            </thead>
            <tbody>
              {hang.map((h) => (
                <tr key={h.khoa} className="border-t border-slate-100">
                  <td className="whitespace-nowrap px-2 py-1 font-mono">{h.ma_bravo}</td>
                  <td className="whitespace-nowrap px-2 py-1 font-mono">{h.ma_ncc}</td>
                  <td className="whitespace-nowrap px-2 py-1">{h.kho}</td>
                  {coLo && <td className="whitespace-nowrap px-2 py-1">{h.so_lo}</td>}
                  <td className="num px-2 py-1 text-right">{fmtSo(h.so_luong)}</td>
                  <td className="num px-2 py-1 text-right">{fmtTr3(h.gia_tri)}</td>
                </tr>
              ))}
            </tbody>
            {hang.length > 1 && (
              <tfoot>
                <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                  <td colSpan={coLo ? 4 : 3} className="px-2 py-1">Tổng {fmtSo(hang.length)} {donVi}</td>
                  <td className="num px-2 py-1 text-right">{fmtSo(hang.reduce((s, h) => s + h.so_luong, 0))}</td>
                  <td className="num px-2 py-1 text-right">{fmtTr3(hang.reduce((s, h) => s + h.gia_tri, 0))}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        {dsLoai && (
          <div className="mb-3">
            <div className="mb-1 text-[13px] font-semibold text-slate-700">
              Ghi cho loại <span className="text-red-600">*</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {dsLoai.map((l) => (
                <label
                  key={l}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-[12px] ${loaiChon.has(l) ? 'border-blue-300 bg-blue-50 text-blue-800' : 'border-slate-200 text-slate-500'}`}
                >
                  <input
                    type="checkbox"
                    checked={loaiChon.has(l)}
                    onChange={() =>
                      setLoaiChon((cur) => {
                        const n = new Set(cur)
                        n.has(l) ? n.delete(l) : n.add(l)
                        return n
                      })
                    }
                    className="h-3.5 w-3.5 accent-blue-600"
                  />
                  {TEN_LOAI.get(l)}
                </label>
              ))}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              Mỗi {donVi} chỉ ghi vào loại mà nó có lô. Lô vừa cận date vừa chậm luân chuyển thì loại liên kết cũng đổi theo.
            </div>
          </div>
        )}
        <div className="mb-1 text-[13px] font-semibold text-slate-700">
          Nội dung giải trình <span className="text-red-600">*</span>
        </div>
        <textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !dangLuu) luu()
          }}
          rows={5}
          placeholder="Nhập nội dung giải trình (nguyên nhân, kế hoạch xử lý, thời hạn…)"
          aria-required="true"
          aria-invalid={daThu && thieuText}
          className={`w-full rounded-md border px-2.5 py-2 text-sm focus:border-blue-500 focus:outline-none ${daThu && thieuText ? 'border-red-500' : 'border-slate-300'}`}
        />
        <label className="mt-2 flex items-center gap-2 text-[13px] text-slate-700">
          <span className="font-semibold">
            Tháng dự kiến <span className="text-red-600">*</span>
          </span>
          <input
            type="month"
            value={thang}
            onChange={(e) => setThang(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !dangLuu) luu()
            }}
            aria-required="true"
            aria-invalid={daThu && thieuThang}
            className={`rounded-md border px-2 py-1 text-sm focus:border-blue-500 focus:outline-none ${daThu && thieuThang ? 'border-red-500' : 'border-slate-300'}`}
          />
        </label>
        <label className="mt-2 flex w-fit cursor-pointer items-center gap-2 rounded-md border border-orange-200 bg-orange-50 px-2.5 py-1.5 text-[13px] text-orange-700">
          <input
            type="checkbox"
            checked={canhBao}
            onChange={(e) => setCanhBao(e.target.checked)}
            className="h-3.5 w-3.5 cursor-pointer accent-orange-500"
          />
          <AlertTriangle size={14} />
          <span className="font-semibold">Warning</span>
          <span className="text-[11px] text-orange-600/80">(không bắt buộc) · đánh dấu mã cần chú ý, dòng lô hiện chữ cam</span>
        </label>
        <div className="mt-1 text-[11px] text-slate-400">
          {hang.length > 1 ? `Cùng một nội dung cho tất cả ${donVi} đã chọn. ` : ''}Bắt buộc nhập cả 2 trường. Ctrl+Enter để lưu.
        </div>
        {loi && <div className="mt-2 text-[12px] text-red-600">{loi}</div>}
        <div className="mt-3 flex justify-end gap-2">
          {coCu && (
            <button
              type="button"
              disabled={dangLuu}
              onClick={xoa}
              className="mr-auto rounded-md px-3 py-1.5 text-[13px] font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              Xoá giải trình
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-200 px-3 py-1.5 text-[13px] font-semibold text-slate-700 hover:bg-slate-50"
          >
            Huỷ
          </button>
          <button
            type="button"
            disabled={dangLuu}
            onClick={luu}
            className="rounded-md bg-blue-600 px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {dangLuu ? 'Đang lưu…' : 'Lưu giải trình'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function DetailDrawer({ drill, cycledate, khoi, onClose }) {
  const [rows, setRows] = useState(null)
  // RPC trả tối đa 5.000 dòng (trước khi gộp)
  const [catBot, setCatBot] = useState(false)
  const [err, setErr] = useState(null)
  const [q, setQ] = useState(drill.tim || '')
  // Giải trình theo mã × kho, chỉ cho 5 nhóm cận date / hết date / CLC, hoặc màn gộp mọi nhóm đó
  const gop = drill.cot === LOAI_GOP
  // Kỳ cũ (drill.ky, tab Xu hướng): chỉ xem lô, không giải trình
  const coGt = !drill.ky && (gop || LOAI_GIAI_TRINH.has(drill.cot))
  const [gt, setGt] = useState(() => new Map())
  const [gtErr, setGtErr] = useState(null)
  const [chon, setChon] = useState(() => new Set())
  const [moGt, setMoGt] = useState(false)
  const [chiWarning, setChiWarning] = useState(false)
  // Chỉ mã × kho chưa giải trình; loại trừ với "Chỉ mã warning" (mã warning luôn đã giải trình)
  const [chiChuaGt, setChiChuaGt] = useState(false)
  // Bộ lọc mã kho, dòng sản phẩm ('' = tất cả)
  const [locKho, setLocKho] = useState('')
  const [locSp, setLocSp] = useState('')
  // Dòng sản phẩm đang thu gọn
  const [dong, setDong] = useState(() => new Set())
  // Cột đang ẩn (theo tên cột)
  const [an, setAn] = useState(docAn)
  const doiAn = (c) =>
    setAn((cur) => {
      const s = new Set(cur)
      s.has(c) ? s.delete(c) : s.add(c)
      ghiAn(s)
      return s
    })
  const hienHet = () => {
    ghiAn(new Set())
    setAn(new Set())
  }

  useEffect(() => {
    setRows(null)
    setErr(null)
    setChon(new Set())
    setLocKho('')
    setLocSp('')
    setDong(new Set())
    setQ(drill.tim || '')
    layChiTiet({ p_cycledate: cycledate, p_khoi: khoi, p_bu: drill.bu, p_nhom_sp: drill.nhom, p_cot: drill.cot, p_dong_sp: drill.dongSp })
      // RPC đã gộp dòng (migration 0014); mã hàng A → Z, các lô cùng mã liền nhau, giá trị lớn trước
      .then((r) => {
        setCatBot(r.length >= 5000)
        setRows(
          [...r].sort(
            (a, b) =>
              (a.ma_bravo || '').localeCompare(b.ma_bravo || '', 'vi', { numeric: true }) ||
              Number(b.gia_tri || 0) - Number(a.gia_tri || 0),
          ),
        )
      })
      .catch((e) => setErr(e.message))
  }, [drill, cycledate, khoi])

  useEffect(() => {
    setGt(new Map())
    setGtErr(null)
    if (!coGt) return
    layGiaiTrinh(cycledate, gop ? null : drill.cot)
      .then(setGt)
      .catch((e) => setGtErr(e.message))
  }, [coGt, gop, drill.cot, cycledate])

  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  // Loại của từng dòng lô / từng khoá giải trình (màn 1 loại: chính loại đó)
  const loaiDong = (r) => (gop ? loaiCuaDong(r) : [drill.cot])
  const loaiCuaKhoa = useMemo(() => {
    const m = new Map()
    if (!gop || !rows) return m
    for (const r of rows) {
      const k = khoaDong(r)
      if (!m.has(k)) m.set(k, new Set())
      for (const l of loaiCuaDong(r)) m.get(k).add(l)
    }
    return m
  }, [gop, rows])
  const dsLoaiKhoa = (k) => (gop ? xepLoai(loaiCuaKhoa.get(k) || new Set()) : [drill.cot])
  // Giải trình theo loại; khoá lô chưa có giải trình riêng thì dùng giải trình mức mã × kho (keThua)
  const gtCua = (k, loais = dsLoaiKhoa(k)) =>
    loais.map((l) => {
      const g = gt.get(khoaLoai(l, k))
      if (g || !laKhoaLo(k)) return { loai: l, g, rieng: !!g }
      const { ma, kho } = tachKhoaGt(k)
      const g0 = gt.get(khoaLoai(l, khoaGt(ma, kho)))
      return { loai: l, g: g0 && { ...g0, keThua: true }, rieng: false }
    })
  // Khoá đã giải trình đủ mọi loại của nó / có loại nào tick warning
  const daGtKhoa = (k) => gtCua(k).every((x) => x.g)
  const warnKhoa = (k) => gtCua(k).some((x) => x.g?.canh_bao)
  const laWarning = (r) => coGt && warnKhoa(khoaDong(r))
  const loc = useMemo(() => {
    if (!rows) return []
    const s = q.trim().toLowerCase()
    return rows.filter(
      (r) =>
        (!chiWarning || laWarning(r)) &&
        (!chiChuaGt || !coGt || !daGtKhoa(khoaDong(r))) &&
        (!locKho || r.warehousecode === locKho) &&
        (!locSp || (locSp === TRONG ? !r.dong_sp : r.dong_sp === locSp)) &&
        (!s ||
          [
            r.ma_bravo,
            r.ma_ncc,
            r.ten_mat_hang,
            r.dong_sp,
            r.warehousecode,
            r.so_lo,
            r.serialcode,
            r.giay_phep,
            r.don_vi_gp,
            ...(coGt ? gtCua(khoaDong(r)).map((x) => x.g?.noi_dung) : []),
          ].some((v) => v && v.toLowerCase().includes(s))),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, q, coGt, gt, chiWarning, chiChuaGt, locKho, locSp, loaiCuaKhoa])
  // Khoá lô người đang xem không được tick: nhóm giải trình theo lô, chỉ PM của nhóm (duoc_ghi_lo từ inventory-api)
  const khongChon = useMemo(() => new Set((rows || []).filter((r) => r.nhom_gt_lo && !r.duoc_ghi_lo).map(khoaDong)), [rows])
  // Có dòng giải trình theo lô: nhãn đếm ghi "mã × kho / lô"
  const coLo = !!rows?.some((r) => r.nhom_gt_lo)
  const donVi = coLo ? 'mã × kho / lô' : 'mã × kho'
  // Lựa chọn của 2 bộ lọc, lấy từ toàn bộ dòng
  const dsKho = useMemo(() => (rows ? [...new Set(rows.map((r) => r.warehousecode).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi', { numeric: true })) : []), [rows])
  const dsSp = useMemo(() => (rows ? [...new Set(rows.map((r) => r.dong_sp).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi')) : []), [rows])
  const coKhongDong = !!rows?.some((r) => !r.dong_sp)
  // Gom dòng đang lọc theo dòng sản phẩm (dm_vat_tu.san_pham): nhóm giá trị lớn trước,
  // nhóm không có dòng SP cuối; trong nhóm giữ thứ tự mã A → Z
  const nhom = useMemo(() => {
    const m = new Map()
    for (const r of loc) {
      const t = r.dong_sp || ''
      let g = m.get(t)
      if (!g) m.set(t, (g = { ten: t, rows: [], so_luong: 0, gia_tri: 0 }))
      g.rows.push(r)
      g.so_luong += Number(r.so_luong || 0)
      g.gia_tri += Number(r.gia_tri || 0)
    }
    const out = [...m.values()]
    for (const g of out) {
      g.khoa = [...new Set(g.rows.map(khoaDong))]
      g.khoaChon = g.khoa.filter((k) => !khongChon.has(k))
      g.soMa = new Set(g.rows.map((r) => r.ma_bravo)).size
    }
    return out.sort((a, b) => (a.ten === '') - (b.ten === '') || b.gia_tri - a.gia_tri)
  }, [loc, khongChon])
  const tong = loc.reduce((s, r) => s + Number(r.gia_tri || 0), 0)
  // Giấy phép GPNK / ĐKLH và đơn vị sở hữu từ app_inventory.dm_dklh: chỉ nhóm của PM CTCH1 (co_giay_phep, migration 0029)
  const coGp = !!rows?.some((r) => r.co_giay_phep)
  // Mọi cột dữ liệu sau 3 cột cố định (cả cột Giải trình); cotHien = bỏ cột đang ẩn
  const cotDl = [...COT, ...(gop ? ['Loại'] : []), ...(coGp ? ['Loại GP', 'Giấy phép (GPNK/ĐKLH)', 'Đơn vị sở hữu GP'] : []), ...(coGt ? ['Giải trình'] : [])]
  const cotHien = cotDl.filter((c) => !an.has(c))
  // Ẩn bớt cột cố định thì cột cố định cuối giãn để vùng cố định rộng tối thiểu W_MIN_CO_DINH (đủ chỗ tên dòng sản phẩm)
  const coDinh = (() => {
    const ds = CO_DINH.filter((c) => !an.has(c.ten))
    const thieu = W_MIN_CO_DINH - ds.reduce((s, c) => s + c.w, 0)
    return thieu > 0 ? ds.map((c, j) => (j === ds.length - 1 ? { ...c, w: c.w + thieu } : c)) : ds
  })()
  const wCoDinh = coDinh.reduce((s, c) => s + c.w, 0)
  const tieuDe = [
    drill.bu ? drill.buTen || drill.bu : `Khối ${khoi}`,
    drill.nhom && (drill.nhomTen || drill.nhom),
    drill.dongSp != null && (drill.dongSp || KHONG_DONG),
    drill.label,
  ]
    .filter(Boolean)
    .join(' · ')

  // Khoá giải trình (không trùng) trong danh sách đang lọc / toàn bộ; giải trình tách theo kho (và lô cho nhóm theo lô).
  // maLoc chỉ gồm khoá được tick.
  const maLoc = useMemo(() => [...new Set(loc.map(khoaDong))].filter((k) => !khongChon.has(k)), [loc, khongChon])
  const maTatCa = useMemo(() => (rows ? [...new Set(rows.map(khoaDong))] : []), [rows])
  const soDaGt = maTatCa.filter(daGtKhoa).length
  const soWarning = maTatCa.filter(warnKhoa).length
  const soChonLoc = maLoc.filter((m) => chon.has(m)).length
  const chonHet = maLoc.length > 0 && soChonLoc === maLoc.length

  const doiChon = (ma) =>
    setChon((cur) => {
      const s = new Set(cur)
      s.has(ma) ? s.delete(ma) : s.add(ma)
      return s
    })
  // Tick dòng sản phẩm: chọn / bỏ mọi mã × kho của dòng đó (trong danh sách đang lọc)
  const chonNhom = (g) =>
    setChon((cur) => {
      const s = new Set(cur)
      const het = g.khoaChon.every((m) => s.has(m))
      for (const m of g.khoaChon) het ? s.delete(m) : s.add(m)
      return s
    })
  const doiDong = (t) =>
    setDong((cur) => {
      const s = new Set(cur)
      s.has(t) ? s.delete(t) : s.add(t)
      return s
    })
  const chonTatCa = () =>
    setChon((cur) => {
      const s = new Set(cur)
      for (const m of maLoc) chonHet ? s.delete(m) : s.add(m)
      return s
    })

  // Vị trí left của 3 cột cố định (sau cột checkbox nếu có)
  const trai = coDinh.reduce((a, c, j) => [...a, j ? a[j - 1] + coDinh[j - 1].w : coGt ? W_CHON : 0], [])
  const oCoDinh = (j) => ({ left: trai[j], width: coDinh[j].w, minWidth: coDinh[j].w, maxWidth: coDinh[j].w })
  // Cột cố định cuối có viền phải
  const vienCoDinh = (j) => (j === coDinh.length - 1 ? 'shadow-[inset_-1px_0_0_var(--line)]' : '')

  // Thu gọn / mở hết các dòng sản phẩm đang hiện
  const thuHet = nhom.length > 0 && nhom.every((g) => dong.has(g.ten))
  const doiThuHet = () => setDong(thuHet ? new Set() : new Set(nhom.map((g) => g.ten)))

  // Ô của 1 dòng lô theo tên cột
  const oCot = (c, r, ds) => {
    switch (c) {
      case 'Số lô':
        return <td key={c} className="px-2 py-1">{r.so_lo}</td>
      case 'HSD':
        return <td key={c} className="whitespace-nowrap px-2 py-1">{r.expirydate}</td>
      case 'SL':
        return <td key={c} className="num px-2 py-1 text-right">{fmtSo(r.so_luong)}</td>
      case 'Đơn giá (Tr)':
        return <td key={c} className="num px-2 py-1 text-right">{r.don_gia == null ? '' : fmtTr3(Number(r.don_gia) / 1e6)}</td>
      case 'Giá trị (Tr)':
        return <td key={c} className="num px-2 py-1 text-right font-semibold">{fmtTr3(r.gia_tri)}</td>
      case 'PL HSD':
        return <td key={c} className="whitespace-nowrap px-2 py-1">{r.pl_hsd}</td>
      case 'Luân chuyển':
        return <td key={c} className="whitespace-nowrap px-2 py-1">{r.pl_ton}</td>
      case 'Loại':
        return (
          <td key={c} className="px-2 py-1">
            <div className="flex flex-col gap-0.5">
              {ds.map((x) => (
                <span key={x.loai} className="whitespace-nowrap">{TEN_LOAI.get(x.loai)}</span>
              ))}
            </div>
          </td>
        )
      case 'Loại GP':
        return <td key={c} className="whitespace-nowrap px-2 py-1">{r.loai_gp}</td>
      case 'Giấy phép (GPNK/ĐKLH)':
        return (
          <td key={c} className="px-2 py-1">
            {/* giay_phep gộp bằng string_agg(..., ', '): mỗi giấy phép một dòng */}
            {(r.giay_phep || '').split(', ').filter(Boolean).map((gp) => (
              <div key={gp} className="whitespace-nowrap">{gp}</div>
            ))}
          </td>
        )
      case 'Đơn vị sở hữu GP':
        return <td key={c} className="whitespace-nowrap px-2 py-1">{r.don_vi_gp}</td>
      case 'Giải trình':
        return (
          <td key={c} className="px-2 py-1">
            <OGiaiTrinh ds={ds} gop={gop} />
          </td>
        )
      default:
        return <td key={c} />
    }
  }
  // Ô cố định của 1 dòng lô theo tên cột
  const oCoDinhDong = (c, j, r) => {
    if (c.ten === 'Tên mặt hàng')
      return <td key={c.ten} className={`sticky z-[1] bg-inherit px-2 py-1 ${vienCoDinh(j)}`} style={oCoDinh(j)}>{r.ten_mat_hang}</td>
    const v = r[{ 'Mã hàng': 'ma_bravo', 'Mã NCC': 'ma_ncc', Kho: 'warehousecode' }[c.ten]]
    return (
      <td
        key={c.ten}
        className={`sticky z-[1] truncate whitespace-nowrap bg-inherit px-2 py-1 ${c.ten === 'Kho' ? '' : 'font-mono'} ${vienCoDinh(j)}`}
        style={oCoDinh(j)}
        title={v}
      >
        {v}
      </td>
    )
  }

  const maChon = [...chon]
  // Các loại các mã đã chọn có lô (màn gộp) và các cặp (loại, mã × kho) tương ứng
  const dsLoaiChon = gop ? xepLoai(new Set(maChon.flatMap(dsLoaiKhoa))) : null
  const capChon = maChon.flatMap((m) => gtCua(m))
  // Thông tin hàng cho popup: mỗi khoá đã chọn, SL và giá trị cộng các lô (so_lo chỉ có ở khoá lô)
  const hangChon = useMemo(() => {
    if (!moGt || !rows) return []
    const m = new Map()
    for (const r of rows) {
      const k = khoaDong(r)
      if (!chon.has(k)) continue
      const h = m.get(k) || {
        khoa: k,
        ma_bravo: r.ma_bravo,
        ma_ncc: r.ma_ncc,
        kho: r.warehousecode,
        so_lo: r.nhom_gt_lo ? r.so_lo || '(không số lô)' : undefined,
        so_luong: 0,
        gia_tri: 0,
      }
      h.so_luong += Number(r.so_luong || 0)
      h.gia_tri += Number(r.gia_tri || 0)
      m.set(k, h)
    }
    return [...m.values()]
  }, [moGt, rows, chon])
  // Mọi cặp (loại, khoá) đã chọn cùng một nội dung thì điền sẵn để sửa
  const noiDungChung = (() => {
    const set = new Set(capChon.map((x) => x.g?.noi_dung || ''))
    return set.size === 1 ? [...set][0] : ''
  })()
  // Cờ warning điền sẵn khi mọi cặp đã chọn đều có cờ
  const canhBaoChung = capChon.length > 0 && capChon.every((x) => x.g?.canh_bao)
  const thangChung = (() => {
    const set = new Set(capChon.map((x) => thangInput(x.g?.thang_du_kien)))
    return set.size === 1 ? [...set][0] : ''
  })()

  const luu = async (text, thang, canhBao, loaiGhi) => {
    // Khoá lô (nhóm giải trình theo lô) ghi qua luu_giai_trinh_lo, khoá mã × kho như cũ
    const ghi = new Set(gop ? loaiGhi : [drill.cot])
    const dichCua = (ds) => ds.flatMap((m) => dsLoaiKhoa(m).filter((l) => ghi.has(l)).map((l) => ({ loai: l, khoa: m })))
    const maLo = maChon.filter(laKhoaLo)
    const maKho = maChon.filter((m) => !laKhoaLo(m))
    if (maLo.length) await luuGiaiTrinhLo(cycledate, dichCua(maLo), text, thang, canhBao)
    if (maKho.length) {
      if (gop) await luuGiaiTrinhNhieuLoai(cycledate, dichCua(maKho), text, thang, canhBao)
      else await luuGiaiTrinh(cycledate, drill.cot, maKho, text, thang, canhBao)
    }
    setGt(await layGiaiTrinh(cycledate, gop ? null : drill.cot))
    setChon(new Set())
    setMoGt(false)
  }

  const xuatCsv = () => {
    const noi = (ds, f) => [...new Set(ds.map(f).filter(Boolean))].join(' | ')
    const out = coGt
      ? loc.map((r) => {
          const ds = gtCua(khoaDong(r), loaiDong(r))
          return {
            ...r,
            ...(gop ? { loai: ds.map((x) => TEN_LOAI.get(x.loai)).join(', ') } : {}),
            giai_trinh: noi(ds, (x) => x.g?.noi_dung && (gop && ds.length > 1 ? `${TEN_LOAI.get(x.loai)}: ${x.g.noi_dung}` : x.g.noi_dung)),
            thang_du_kien: noi(ds, (x) => fmtThang(x.g?.thang_du_kien)),
            warning: ds.some((x) => x.g?.canh_bao) ? 'x' : '',
            nguoi_giai_trinh: noi(ds, (x) => x.g?.nguoi_cap_nhat),
            luc_giai_trinh: noi(ds, (x) => x.g?.cap_nhat_luc),
          }
        })
      : loc
    taiCsv(out, `chi_tiet_${cycledate}.csv`)
  }

  return (
    <div data-drawer className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={onClose}>
      <div className="flex h-full w-full max-w-[min(1800px,96vw)] flex-col bg-surface shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <div className="text-xs text-muted">Chi tiết lô tồn kho</div>
            <div className="font-semibold">{tieuDe}</div>
            {rows && (
              <div className="text-xs text-ink2">
                {fmtSo(loc.length)} dòng · <span className="num font-semibold">{fmtTr(tong)}</span> Triệu VNĐ
                {catBot &&' · hiển thị tối đa 5.000 dòng giá trị lớn nhất'}
                {coGt && (
                  <>
                    {' · '}
                    <span className={soDaGt < maTatCa.length ? 'font-semibold text-amber-700' : 'font-semibold text-emerald-700'}>
                      Đã giải trình {fmtSo(soDaGt)}/{fmtSo(maTatCa.length)} {donVi}
                    </span>
                  </>
                )}
              </div>
            )}
            {gtErr && <div className="text-xs text-bad">Không tải được giải trình: {gtErr}</div>}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {coGt && chon.size > 0 && (
              <button
                type="button"
                onClick={() => setMoGt(true)}
                className="rounded-md bg-blue-600 px-3 py-1 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Giải trình ({fmtSo(chon.size)} {donVi})
              </button>
            )}
            {coGt && (
              <label
                title="Chỉ hiện mã × kho có tick Warning trong giải trình"
                className={`flex cursor-pointer items-center gap-1.5 rounded border px-2 py-1 text-sm ${chiWarning ? 'border-orange-300 bg-orange-50 text-orange-700' : 'border-line text-ink2 hover:bg-band'}`}
              >
                <input
                  type="checkbox"
                  checked={chiWarning}
                  onChange={(e) => {
                    setChiWarning(e.target.checked)
                    if (e.target.checked) setChiChuaGt(false)
                  }}
                  className="accent-orange-500"
                />
                <AlertTriangle size={13} className="text-orange-500" />
                Chỉ mã warning ({fmtSo(soWarning)})
              </label>
            )}
            {coGt && (
              <label
                title="Chỉ hiện mã × kho chưa có giải trình"
                className={`flex cursor-pointer items-center gap-1.5 rounded border px-2 py-1 text-sm ${chiChuaGt ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-line text-ink2 hover:bg-band'}`}
              >
                <input
                  type="checkbox"
                  checked={chiChuaGt}
                  onChange={(e) => {
                    setChiChuaGt(e.target.checked)
                    if (e.target.checked) setChiWarning(false)
                  }}
                  className="accent-amber-600"
                />
                Chỉ mã chưa giải trình ({fmtSo(maTatCa.length - soDaGt)})
              </label>
            )}
            <select
              value={locSp}
              onChange={(e) => setLocSp(e.target.value)}
              aria-label="Lọc dòng sản phẩm"
              className={`max-w-[220px] rounded border px-1.5 py-1 text-sm ${locSp ? 'border-blue-400 bg-blue-50' : 'border-line bg-page'}`}
            >
              <option value="">Tất cả sản phẩm</option>
              {dsSp.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
              {coKhongDong && <option value={TRONG}>{KHONG_DONG}</option>}
            </select>
            <select
              value={locKho}
              onChange={(e) => setLocKho(e.target.value)}
              aria-label="Lọc mã kho"
              className={`max-w-[180px] rounded border px-1.5 py-1 text-sm ${locKho ? 'border-blue-400 bg-blue-50' : 'border-line bg-page'}`}
            >
              <option value="">Tất cả kho</option>
              {dsKho.map((k) => (
                <option key={k} value={k}>{k}</option>
              ))}
            </select>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={coGt ? 'Tìm mã, mã NCC, tên, sản phẩm, kho, lô, giải trình…' : 'Tìm mã, mã NCC, tên, sản phẩm, kho, lô…'}
              className="w-56 rounded border border-line bg-page px-2 py-1 text-sm"
            />
            <button
              type="button"
              disabled={!nhom.length}
              onClick={doiThuHet}
              title={thuHet ? 'Mở mọi dòng sản phẩm' : 'Thu gọn mọi dòng sản phẩm, chỉ còn dòng tổng'}
              className="rounded border border-line px-2 py-1 text-sm hover:bg-band disabled:opacity-40"
            >
              {thuHet ? '▾ Mở hết' : '▸ Thu gọn hết'}
            </button>
            <ChonCot ds={[...CO_DINH.map((c) => c.ten), ...cotDl]} an={an} onDoi={doiAn} onHienHet={hienHet} />
            <button
              className="rounded border border-line px-2 py-1 text-sm hover:bg-band disabled:opacity-40"
              disabled={!loc.length}
              onClick={xuatCsv}
            >
              Tải CSV
            </button>
            <button className="rounded px-2 py-1 text-lg leading-none hover:bg-band" onClick={onClose} aria-label="Đóng">
              ×
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-auto">
          {err && <div className="p-4 text-bad">{err}</div>}
          {!rows && !err && <div className="p-4 text-muted">Đang tải…</div>}
          {rows && (
            <table className="min-w-full text-xs">
              <thead className="sticky top-0 z-10 bg-band text-left">
                <tr>
                  {coGt && (
                    <th className="sticky left-0 z-20 border-b border-line bg-band px-2 py-1.5 text-center" style={{ width: W_CHON, minWidth: W_CHON }}>
                      <CheckBox
                        checked={chonHet}
                        indeterminate={soChonLoc > 0 && !chonHet}
                        onChange={chonTatCa}
                        label="Chọn tất cả"
                      />
                    </th>
                  )}
                  {coDinh.map((c, j) => (
                    <th
                      key={c.ten}
                      className={`sticky z-20 whitespace-nowrap border-b border-line bg-band px-2 py-1.5 font-semibold ${vienCoDinh(j)}`}
                      style={oCoDinh(j)}
                    >
                      {c.ten}
                    </th>
                  ))}
                  {cotHien.map((h) => (
                    <th key={h} className={`whitespace-nowrap border-b border-line px-2 py-1.5 font-semibold ${h === 'Giải trình' ? 'min-w-[260px]' : ''}`}>{h}</th>
                  ))}
                </tr>
              </thead>
                {nhom.map((nh) => {
                  const thuGon = dong.has(nh.ten)
                  const soChon = coGt ? nh.khoaChon.filter((m) => chon.has(m)).length : 0
                  const soGt = coGt ? nh.khoa.filter(daGtKhoa).length : 0
                  return (
                    // Mỗi dòng sản phẩm 1 tbody: rê chuột vào thì tô cả nhóm (index.css .nhom-sp)
                    <tbody key={nh.ten} className="nhom-sp">
                      <tr className="dau-sp border-b border-line bg-[#e8eef8] font-semibold text-slate-800">
                        {coGt && (
                          <td className="sticky left-0 z-[1] bg-inherit px-2 py-1 text-center" style={{ width: W_CHON, minWidth: W_CHON }}>
                            <CheckBox
                              checked={soChon > 0 && soChon === nh.khoaChon.length}
                              indeterminate={soChon > 0 && soChon < nh.khoaChon.length}
                              disabled={!nh.khoaChon.length}
                              onChange={() => chonNhom(nh)}
                              label={`Chọn tất cả mã của ${nh.ten || KHONG_DONG}`}
                            />
                          </td>
                        )}
                        <td
                          colSpan={coDinh.length}
                          className="sticky z-[1] bg-inherit px-2 py-1 shadow-[inset_-1px_0_0_var(--line)]"
                          style={{ left: trai[0], width: wCoDinh, minWidth: wCoDinh, maxWidth: wCoDinh }}
                        >
                          <button
                            type="button"
                            onClick={() => doiDong(nh.ten)}
                            aria-expanded={!thuGon}
                            title={thuGon ? 'Mở rộng' : 'Thu gọn'}
                            className="flex w-full items-start gap-1.5 text-left"
                          >
                            <span className="w-3 shrink-0 text-slate-500">{thuGon ? '▸' : '▾'}</span>
                            {/* ẩn bớt cột cố định thì ô hẹp: tên xuống dòng, không cắt */}
                            <span className="min-w-0 break-words">
                              <span className={nh.ten ? '' : 'italic text-slate-500'}>{nh.ten || KHONG_DONG}</span>
                              <span className="whitespace-nowrap text-[11px] font-normal text-slate-500">
                                {' '}· {fmtSo(nh.soMa)} mã · {fmtSo(nh.rows.length)} dòng
                              </span>
                            </span>
                          </button>
                        </td>
                        {cotHien.map((c) =>
                          c === 'SL' ? (
                            <td key={c} className="num px-2 py-1 text-right">{fmtSo(nh.so_luong)}</td>
                          ) : c === 'Giá trị (Tr)' ? (
                            <td key={c} className="num px-2 py-1 text-right">{fmtTr3(nh.gia_tri)}</td>
                          ) : c === 'Giải trình' ? (
                            <td key={c} className={`px-2 py-1 text-[11px] font-normal ${soGt < nh.khoa.length ? 'text-amber-700' : 'text-emerald-700'}`}>
                              Đã giải trình {fmtSo(soGt)}/{fmtSo(nh.khoa.length)} {nh.rows.some((r) => r.nhom_gt_lo) ? 'lô' : 'mã × kho'}
                            </td>
                          ) : (
                            <td key={c} className="px-2 py-1" />
                          ),
                        )}
                      </tr>
                      {!thuGon &&
                        nh.rows.map((r, i) => {
                          const k = khoaDong(r)
                          const daChon = coGt && chon.has(k)
                          const khoa = khongChon.has(k)
                          const ds = coGt ? gtCua(k, loaiDong(r)) : []
                          const cb = ds.some((x) => x.g?.canh_bao)
                          return (
                            <tr
                              key={`${nh.ten}|${i}`}
                              title={cb ? 'Mã warning' : undefined}
                              className={`dong-lo border-b border-line ${daChon ? 'da-chon bg-blue-50' : 'bg-surface'} ${cb ? 'text-orange-600' : ''}`}
                            >
                              {coGt && (
                                <td className="sticky left-0 z-[1] bg-inherit px-2 py-1 text-center" style={{ width: W_CHON, minWidth: W_CHON }}>
                                  {khoa ? (
                                    <span title={`Nhóm ${r.nhom_gt_lo} giải trình theo từng lô, chỉ PM của nhóm được ghi`} className="text-slate-300">
                                      –
                                    </span>
                                  ) : (
                                    <CheckBox
                                      checked={daChon}
                                      onChange={() => doiChon(k)}
                                      label={r.nhom_gt_lo ? `Chọn lô ${r.so_lo || '(không số)'} mã ${r.ma_bravo} kho ${r.warehousecode}` : `Chọn mã ${r.ma_bravo} kho ${r.warehousecode}`}
                                    />
                                  )}
                                </td>
                              )}
                              {coDinh.map((c, j) => oCoDinhDong(c, j, r))}
                              {cotHien.map((c) => oCot(c, r, ds))}
                            </tr>
                          )
                        })}
                    </tbody>
                  )
                })}
            </table>
          )}
        </div>
      </div>
      {moGt && (
        <GiaiTrinhModal
          hang={hangChon}
          giaTriCu={noiDungChung}
          thangCu={thangChung}
          canhBaoCu={canhBaoChung}
          coCu={capChon.some((x) => x.rieng)}
          tenLoai={gop ? 'Mọi loại cần giải trình' : TEN_LOAI.get(drill.cot) || drill.label}
          dsLoai={dsLoaiChon}
          cycledate={cycledate}
          chuaHetThang={thangChuaHet(cycledate)}
          onClose={() => setMoGt(false)}
          onLuu={luu}
        />
      )}
    </div>
  )
}

import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { LOAI_GIAI_TRINH, NHOM_GIAI_TRINH, fmtThang, khoaGt, layChiTiet, layGiaiTrinh, luuGiaiTrinh, thangChuaHet, thangInput } from '../lib/report'
import { fmtSo, fmtTr, fmtTr3 } from '../lib/format'
import { taiCsv } from '../lib/exportExcel'
import { AlertTriangle, XIcon } from './ui'

// 3 cột đầu cố định khi cuộn ngang (độ rộng cố định để tính vị trí left)
const CO_DINH = [
  { ten: 'Mã hàng', w: 136 },
  { ten: 'Mã NCC', w: 136 },
  { ten: 'Tên mặt hàng', w: 260 },
]
const W_CHON = 32 // cột checkbox giải trình, cũng cố định
const W_CO_DINH = CO_DINH.reduce((s, c) => s + c.w, 0)
const COT = ['Kho', 'Số lô', 'HSD', 'SL', 'Đơn giá (Tr)', 'Giá trị (Tr)', 'PL HSD', 'Luân chuyển']

// Tên loại giải trình, vd hsd_6_12t -> 'HSD 6-12 tháng'
const TEN_LOAI = new Map(NHOM_GIAI_TRINH.flatMap((n) => n.loai.map((l) => [l.key, l.label])))

// Mã không có trong shared.dm_vat_tu (hoặc san_pham trống)
const KHONG_DONG = '(Chưa có dòng sản phẩm)'
const TRONG = '__trong__' // giá trị bộ lọc cho nhóm không có dòng sản phẩm

const fmtLuc = (s) => (s ? new Date(s).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '')

function CheckBox({ checked, indeterminate = false, onChange, label }) {
  const ref = useRef(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate
  }, [indeterminate])
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      onChange={onChange}
      aria-label={label}
      className="h-3.5 w-3.5 cursor-pointer accent-blue-600 align-middle"
    />
  )
}

/**
 * Hộp nhập giải trình cho các cặp mã × kho đã chọn.
 * hang: [{ khoa, ma_bravo, ma_ncc, kho, so_luong, gia_tri }] (SL, giá trị cộng các lô).
 * Chỉ đóng bằng nút X, Huỷ hoặc Esc: click ra ngoài không đóng để khỏi mất nội dung đang gõ.
 */
function GiaiTrinhModal({ hang, giaTriCu, thangCu, canhBaoCu, coCu, tenLoai, cycledate, chuaHetThang, onClose, onLuu }) {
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
    setDangLuu(true)
    setLoi(null)
    try {
      await onLuu(noiDung, thangDk, cb)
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
    if (window.confirm(`Xoá giải trình của ${hang.length} mã × kho đã chọn?`)) ghi('', '', false)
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
                  <td className="num px-2 py-1 text-right">{fmtSo(h.so_luong)}</td>
                  <td className="num px-2 py-1 text-right">{fmtTr3(h.gia_tri)}</td>
                </tr>
              ))}
            </tbody>
            {hang.length > 1 && (
              <tfoot>
                <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                  <td colSpan={3} className="px-2 py-1">Tổng {fmtSo(hang.length)} mã × kho</td>
                  <td className="num px-2 py-1 text-right">{fmtSo(hang.reduce((s, h) => s + h.so_luong, 0))}</td>
                  <td className="num px-2 py-1 text-right">{fmtTr3(hang.reduce((s, h) => s + h.gia_tri, 0))}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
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
          {hang.length > 1 ? 'Cùng một nội dung cho tất cả mã × kho đã chọn. ' : ''}Bắt buộc nhập cả 2 trường. Ctrl+Enter để lưu.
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
  // Giải trình theo mã Bravo, chỉ cho 5 nhóm cận date / hết date / CLC
  const coGt = LOAI_GIAI_TRINH.has(drill.cot)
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

  useEffect(() => {
    setRows(null)
    setErr(null)
    setChon(new Set())
    setLocKho('')
    setLocSp('')
    setDong(new Set())
    setQ(drill.tim || '')
    layChiTiet({ p_cycledate: cycledate, p_khoi: khoi, p_bu: drill.bu, p_nhom_sp: drill.nhom, p_cot: drill.cot })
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
    layGiaiTrinh(cycledate, drill.cot)
      .then(setGt)
      .catch((e) => setGtErr(e.message))
  }, [coGt, drill.cot, cycledate])

  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  const laWarning = (r) => coGt && !!gt.get(khoaGt(r.ma_bravo, r.warehousecode))?.canh_bao
  const loc = useMemo(() => {
    if (!rows) return []
    const s = q.trim().toLowerCase()
    return rows.filter(
      (r) =>
        (!chiWarning || laWarning(r)) &&
        (!chiChuaGt || !coGt || !gt.has(khoaGt(r.ma_bravo, r.warehousecode))) &&
        (!locKho || r.warehousecode === locKho) &&
        (!locSp || (locSp === TRONG ? !r.dong_sp : r.dong_sp === locSp)) &&
        (!s ||
          [r.ma_bravo, r.ma_ncc, r.ten_mat_hang, r.dong_sp, r.warehousecode, r.so_lo, r.serialcode, coGt && gt.get(khoaGt(r.ma_bravo, r.warehousecode))?.noi_dung].some(
            (v) => v && v.toLowerCase().includes(s),
          )),
    )
  }, [rows, q, coGt, gt, chiWarning, chiChuaGt, locKho, locSp])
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
      g.khoa = [...new Set(g.rows.map((r) => khoaGt(r.ma_bravo, r.warehousecode)))]
      g.soMa = new Set(g.rows.map((r) => r.ma_bravo)).size
    }
    return out.sort((a, b) => (a.ten === '') - (b.ten === '') || b.gia_tri - a.gia_tri)
  }, [loc])
  const tong = loc.reduce((s, r) => s + Number(r.gia_tri || 0), 0)
  const tieuDe = [drill.bu ? drill.buTen || drill.bu : `Khối ${khoi}`, drill.nhom && (drill.nhomTen || drill.nhom), drill.label].filter(Boolean).join(' · ')

  // Cặp mã × kho (không trùng) trong danh sách đang lọc / toàn bộ; giải trình tách theo kho
  const maLoc = useMemo(() => [...new Set(loc.map((r) => khoaGt(r.ma_bravo, r.warehousecode)))], [loc])
  const maTatCa = useMemo(() => (rows ? [...new Set(rows.map((r) => khoaGt(r.ma_bravo, r.warehousecode)))] : []), [rows])
  const soDaGt = maTatCa.filter((m) => gt.has(m)).length
  const soWarning = maTatCa.filter((m) => gt.get(m)?.canh_bao).length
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
      const het = g.khoa.every((m) => s.has(m))
      for (const m of g.khoa) het ? s.delete(m) : s.add(m)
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
  const trai = CO_DINH.reduce((a, c, j) => [...a, j ? a[j - 1] + CO_DINH[j - 1].w : coGt ? W_CHON : 0], [])
  const oCoDinh = (j) => ({ left: trai[j], width: CO_DINH[j].w, minWidth: CO_DINH[j].w, maxWidth: CO_DINH[j].w })

  const maChon = [...chon]
  // Thông tin hàng cho popup: mỗi mã × kho đã chọn, SL và giá trị cộng các lô
  const hangChon = useMemo(() => {
    if (!moGt || !rows) return []
    const m = new Map()
    for (const r of rows) {
      const k = khoaGt(r.ma_bravo, r.warehousecode)
      if (!chon.has(k)) continue
      const h = m.get(k) || { khoa: k, ma_bravo: r.ma_bravo, ma_ncc: r.ma_ncc, kho: r.warehousecode, so_luong: 0, gia_tri: 0 }
      h.so_luong += Number(r.so_luong || 0)
      h.gia_tri += Number(r.gia_tri || 0)
      m.set(k, h)
    }
    return [...m.values()]
  }, [moGt, rows, chon])
  // Các mã × kho đã chọn cùng một nội dung thì điền sẵn để sửa
  const noiDungChung = (() => {
    const set = new Set(maChon.map((m) => gt.get(m)?.noi_dung || ''))
    return set.size === 1 ? [...set][0] : ''
  })()
  // Cờ warning điền sẵn khi mọi mã × kho đã chọn đều có cờ
  const canhBaoChung = maChon.length > 0 && maChon.every((m) => gt.get(m)?.canh_bao)
  const thangChung = (() => {
    const set = new Set(maChon.map((m) => thangInput(gt.get(m)?.thang_du_kien)))
    return set.size === 1 ? [...set][0] : ''
  })()

  const luu = async (text, thang, canhBao) => {
    await luuGiaiTrinh(cycledate, drill.cot, maChon, text, thang, canhBao)
    setGt(await layGiaiTrinh(cycledate, drill.cot))
    setChon(new Set())
    setMoGt(false)
  }

  const xuatCsv = () => {
    const out = coGt
      ? loc.map((r) => {
          const g = gt.get(khoaGt(r.ma_bravo, r.warehousecode))
          return { ...r, giai_trinh: g?.noi_dung || '', thang_du_kien: fmtThang(g?.thang_du_kien), warning: g?.canh_bao ? 'x' : '', nguoi_giai_trinh: g?.nguoi_cap_nhat || '', luc_giai_trinh: g?.cap_nhat_luc || '' }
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
                      Đã giải trình {fmtSo(soDaGt)}/{fmtSo(maTatCa.length)} mã × kho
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
                Giải trình ({fmtSo(chon.size)} mã × kho)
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
                        label="Chọn tất cả mã × kho"
                      />
                    </th>
                  )}
                  {CO_DINH.map((c, j) => (
                    <th
                      key={c.ten}
                      className={`sticky z-20 whitespace-nowrap border-b border-line bg-band px-2 py-1.5 font-semibold ${j === CO_DINH.length - 1 ? 'shadow-[inset_-1px_0_0_var(--line)]' : ''}`}
                      style={{ left: trai[j], width: c.w, minWidth: c.w, maxWidth: c.w }}
                    >
                      {c.ten}
                    </th>
                  ))}
                  {COT.map((h) => (
                    <th key={h} className="whitespace-nowrap border-b border-line px-2 py-1.5 font-semibold">{h}</th>
                  ))}
                  {coGt && <th className="min-w-[260px] border-b border-line px-2 py-1.5 font-semibold">Giải trình</th>}
                </tr>
              </thead>
              <tbody>
                {nhom.map((nh) => {
                  const thuGon = dong.has(nh.ten)
                  const soChon = coGt ? nh.khoa.filter((m) => chon.has(m)).length : 0
                  const soGt = coGt ? nh.khoa.filter((m) => gt.has(m)).length : 0
                  return (
                    <Fragment key={nh.ten}>
                      <tr className="border-b border-line bg-[#e8eef8] font-semibold text-slate-800">
                        {coGt && (
                          <td className="sticky left-0 z-[1] bg-inherit px-2 py-1 text-center" style={{ width: W_CHON, minWidth: W_CHON }}>
                            <CheckBox
                              checked={soChon > 0 && soChon === nh.khoa.length}
                              indeterminate={soChon > 0 && soChon < nh.khoa.length}
                              onChange={() => chonNhom(nh)}
                              label={`Chọn tất cả mã của ${nh.ten || KHONG_DONG}`}
                            />
                          </td>
                        )}
                        <td
                          colSpan={CO_DINH.length}
                          className="sticky z-[1] bg-inherit px-2 py-1 shadow-[inset_-1px_0_0_var(--line)]"
                          style={{ left: trai[0], width: W_CO_DINH, minWidth: W_CO_DINH, maxWidth: W_CO_DINH }}
                        >
                          <button
                            type="button"
                            onClick={() => doiDong(nh.ten)}
                            aria-expanded={!thuGon}
                            title={thuGon ? 'Mở rộng' : 'Thu gọn'}
                            className="flex w-full items-center gap-1.5 text-left"
                          >
                            <span className="w-3 text-slate-500">{thuGon ? '▸' : '▾'}</span>
                            <span className={`truncate ${nh.ten ? '' : 'italic text-slate-500'}`}>{nh.ten || KHONG_DONG}</span>
                            <span className="shrink-0 text-[11px] font-normal text-slate-500">
                              · {fmtSo(nh.soMa)} mã · {fmtSo(nh.rows.length)} dòng
                            </span>
                          </button>
                        </td>
                        <td colSpan={3} className="px-2 py-1" />
                        <td className="num px-2 py-1 text-right">{fmtSo(nh.so_luong)}</td>
                        <td className="px-2 py-1" />
                        <td className="num px-2 py-1 text-right">{fmtTr3(nh.gia_tri)}</td>
                        <td colSpan={2} className="px-2 py-1" />
                        {coGt && (
                          <td className={`px-2 py-1 text-[11px] font-normal ${soGt < nh.khoa.length ? 'text-amber-700' : 'text-emerald-700'}`}>
                            Đã giải trình {fmtSo(soGt)}/{fmtSo(nh.khoa.length)} mã × kho
                          </td>
                        )}
                      </tr>
                      {!thuGon &&
                        nh.rows.map((r, i) => {
                          const k = khoaGt(r.ma_bravo, r.warehousecode)
                          const daChon = coGt && chon.has(k)
                          const g = coGt ? gt.get(k) : null
                          const cb = !!g?.canh_bao
                          return (
                            <tr
                              key={`${nh.ten}|${i}`}
                              title={cb ? 'Mã warning' : undefined}
                              className={`border-b border-line ${daChon ? 'bg-blue-50' : 'bg-surface hover:bg-band'} ${cb ? 'text-orange-600' : ''}`}
                            >
                              {coGt && (
                                <td className="sticky left-0 z-[1] bg-inherit px-2 py-1 text-center" style={{ width: W_CHON, minWidth: W_CHON }}>
                                  <CheckBox checked={daChon} onChange={() => doiChon(k)} label={`Chọn mã ${r.ma_bravo} kho ${r.warehousecode}`} />
                                </td>
                              )}
                              <td className="sticky z-[1] truncate bg-inherit px-2 py-1 font-mono" style={oCoDinh(0)} title={r.ma_bravo}>{r.ma_bravo}</td>
                              <td className="sticky z-[1] truncate bg-inherit px-2 py-1 font-mono" style={oCoDinh(1)} title={r.ma_ncc}>{r.ma_ncc}</td>
                              <td className="sticky z-[1] bg-inherit px-2 py-1 shadow-[inset_-1px_0_0_var(--line)]" style={oCoDinh(2)}>{r.ten_mat_hang}</td>
                              <td className="whitespace-nowrap px-2 py-1">{r.warehousecode}</td>
                              <td className="px-2 py-1">{r.so_lo}</td>
                              <td className="whitespace-nowrap px-2 py-1">{r.expirydate}</td>
                              <td className="num px-2 py-1 text-right">{fmtSo(r.so_luong)}</td>
                              <td className="num px-2 py-1 text-right">{r.don_gia == null ? '' : fmtTr3(Number(r.don_gia) / 1e6)}</td>
                              <td className="num px-2 py-1 text-right font-semibold">{fmtTr3(r.gia_tri)}</td>
                              <td className="whitespace-nowrap px-2 py-1">{r.pl_hsd}</td>
                              <td className="whitespace-nowrap px-2 py-1">{r.pl_ton}</td>
                              {coGt && (
                                <td className="px-2 py-1">
                                  {g ? (
                                    <>
                                      <div className={`whitespace-pre-wrap ${cb ? 'text-orange-600' : 'text-slate-700'}`}>
                                        {cb && <AlertTriangle size={11} className="mr-1 inline -translate-y-px" />}
                                        {g.noi_dung}
                                      </div>
                                      {g.thang_du_kien && (
                                        <div className="text-[11px] text-blue-700">Dự kiến: {fmtThang(g.thang_du_kien)}</div>
                                      )}
                                      <div className="text-[10px] text-slate-400">
                                        {g.nguoi_cap_nhat} · {fmtLuc(g.cap_nhat_luc)}
                                      </div>
                                    </>
                                  ) : (
                                    <span className="text-slate-300">Chưa giải trình</span>
                                  )}
                                </td>
                              )}
                            </tr>
                          )
                        })}
                    </Fragment>
                  )
                })}
              </tbody>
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
          coCu={maChon.some((m) => gt.has(m))}
          tenLoai={TEN_LOAI.get(drill.cot) || drill.label}
          cycledate={cycledate}
          chuaHetThang={thangChuaHet(cycledate)}
          onClose={() => setMoGt(false)}
          onLuu={luu}
        />
      )}
    </div>
  )
}

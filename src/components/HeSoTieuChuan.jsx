import { useEffect, useMemo, useState } from 'react'
import { fmtThang, luuHeSoTc, thangInput, vuotHeSoTc } from '../lib/report'
import { fmtHs, fmtSo } from '../lib/format'
import { AlertTriangle, Badge, Check, Panel, TH, XIcon } from './ui'

// Hệ số tồn kho tiêu chuẩn = số tháng đặt + safety stock (dùng chung với app Đặt hàng),
// so với hệ số tồn kho TB của từng nhóm SP. Hệ số TB > tiêu chuẩn: PM phải giải trình;
// thấp hơn: giải trình không bắt buộc.

const fmtThangDat = (v) => (v == null ? '–' : `${fmtHs(v).replace(/,00$/, '')}`)
const fmtLuc = (s) => (s ? new Date(s).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '')

/** Mỗi nhóm SP của mô hình báo cáo, kèm hệ số tiêu chuẩn, cờ vượt và giải trình (nếu có). */
export function dongHeSo(model, std, gths) {
  if (!model || !std) return []
  return model.bus.flatMap((g) =>
    g.nhom.map((r) => {
      const s = std.cua(g.bu, r.nhom_sp)
      return {
        bu: g.bu,
        buTen: g.ten,
        nhom_sp: r.nhom_sp,
        ten: r.ten,
        he_so: r.he_so,
        ...s,
        vuot: vuotHeSoTc(r.he_so, s.he_so_tc),
        gt: gths?.get(`${g.bu}|${r.nhom_sp}`) || null,
      }
    }),
  )
}

/** Ô trạng thái: phải giải trình / đã giải trình / không bắt buộc. */
export function TrangThaiHeSo({ d }) {
  if (d.he_so_tc == null) return <span className="text-[11px] text-slate-400">chưa ánh xạ · không áp dụng</span>
  if (d.he_so == null) return <span className="text-[11px] text-slate-400">chưa có GV bán</span>
  if (d.vuot)
    return d.gt ? (
      <Badge tone="green">Đã giải trình</Badge>
    ) : (
      <Badge tone="red">Phải giải trình</Badge>
    )
  return d.gt ? <Badge tone="blue">Đã giải trình</Badge> : <span className="text-[11px] text-slate-400">không bắt buộc</span>
}

/**
 * Popup giải trình hệ số tồn kho của 1 nhóm SP.
 * Chỉ đóng bằng nút X, Huỷ hoặc Esc: click ra ngoài không đóng để khỏi mất nội dung đang gõ.
 */
export function GiaiTrinhHeSoModal({ d, cycledate, chuaHetThang, onClose, onLuu }) {
  const [text, setText] = useState(d.gt?.noi_dung || '')
  const [thang, setThang] = useState(thangInput(d.gt?.thang_du_kien))
  const [dangLuu, setDangLuu] = useState(false)
  const [loi, setLoi] = useState(null)
  const [daThu, setDaThu] = useState(false)
  const thieu = !text.trim()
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

  const ghi = async (noiDung, thangDk) => {
    setDangLuu(true)
    setLoi(null)
    try {
      await onLuu(noiDung, thangDk)
    } catch (e) {
      setLoi(e.message)
      setDangLuu(false)
    }
  }
  const luu = () => {
    setDaThu(true)
    if (thieu || thieuThang)
      return setLoi(thieu && thieuThang ? 'Nhập nội dung giải trình và tháng dự kiến.' : thieu ? 'Nhập nội dung giải trình.' : 'Chọn tháng dự kiến.')
    if (chuaHetThang && !window.confirm(`Tháng ${fmtThang(cycledate)} chưa kết thúc, số liệu tồn kho còn thay đổi.\nVẫn lưu giải trình cho kỳ này?`)) return
    ghi(text, thang)
  }
  const xoa = () => window.confirm(`Xoá giải trình hệ số tồn kho của nhóm ${d.ten}?`) && ghi('', '')

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onClick={(e) => e.stopPropagation()}>
      <div className="relative w-full max-w-xl rounded-xl bg-white p-4 shadow-2xl" role="dialog" aria-label="Giải trình hệ số tồn kho">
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
          Giải trình hệ số tồn kho · <span className="font-semibold text-slate-900">{d.ten}</span>
          <span className="text-[12px] text-slate-400"> · {d.buTen}</span>
        </div>
        <div className="mb-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-md border border-slate-200 px-2 py-1.5">
            <div className="text-[11px] text-slate-400">Hệ số tồn kho TB</div>
            <div className={`num text-[18px] font-bold ${d.vuot ? 'text-red-600' : 'text-slate-800'}`}>{fmtHs(d.he_so) || '–'}</div>
          </div>
          <div className="rounded-md border border-slate-200 px-2 py-1.5">
            <div className="text-[11px] text-slate-400">Hệ số tồn kho tiêu chuẩn</div>
            <div className="num text-[18px] font-bold text-slate-800">{fmtThangDat(d.he_so_tc)}</div>
          </div>
          <div className="rounded-md border border-slate-200 px-2 py-1.5">
            <div className="text-[11px] text-slate-400">Chênh lệch</div>
            <div className={`num text-[18px] font-bold ${d.vuot ? 'text-red-600' : 'text-emerald-700'}`}>
              {d.he_so == null ? '–' : `${d.he_so > d.he_so_tc ? '+' : ''}${fmtHs(d.he_so - d.he_so_tc)}`}
            </div>
          </div>
        </div>
        <div className={`mb-2 rounded-md px-2.5 py-1.5 text-[12px] ${d.vuot ? 'bg-red-50 text-red-700' : 'bg-slate-50 text-slate-500'}`}>
          {d.vuot
            ? 'Hệ số tồn kho TB lớn hơn hệ số tồn kho tiêu chuẩn: bắt buộc giải trình.'
            : 'Hệ số tồn kho TB không vượt hệ số tồn kho tiêu chuẩn: giải trình không bắt buộc.'}
        </div>
        <div className="mb-1 text-[13px] font-semibold text-slate-700">
          Nội dung giải trình {d.vuot && <span className="text-red-600">*</span>}
        </div>
        <textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !dangLuu && luu()}
          rows={5}
          placeholder="Nguyên nhân tồn kho cao hơn hệ số tiêu chuẩn, kế hoạch đưa về mức chuẩn…"
          aria-invalid={daThu && thieu}
          className={`w-full rounded-md border px-2.5 py-2 text-sm focus:border-blue-500 focus:outline-none ${daThu && thieu ? 'border-red-500' : 'border-slate-300'}`}
        />
        <label className="mt-2 flex items-center gap-2 text-[13px] text-slate-700">
          <span className="font-semibold">
            Tháng dự kiến <span className="text-red-600">*</span>
          </span>
          <input
            type="month"
            value={thang}
            onChange={(e) => setThang(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !dangLuu && luu()}
            aria-required="true"
            aria-invalid={daThu && thieuThang}
            className={`rounded-md border px-2 py-1 text-sm focus:border-blue-500 focus:outline-none ${daThu && thieuThang ? 'border-red-500' : 'border-slate-300'}`}
          />
          <span className="text-[11px] text-slate-400">tháng dự kiến hệ số về mức tiêu chuẩn</span>
        </label>
        {d.gt && (
          <div className="mt-1 text-[11px] text-slate-400">
            Cập nhật bởi {d.gt.nguoi_cap_nhat || '—'} · {fmtLuc(d.gt.cap_nhat_luc)}
            {d.gt.he_so != null && ` · lúc đó hệ số ${fmtHs(Number(d.gt.he_so))}, hệ số tiêu chuẩn ${fmtThangDat(Number(d.gt.he_so_tieu_chuan))}`}
          </div>
        )}
        <div className="mt-1 text-[11px] text-slate-400">Có nội dung thì phải chọn tháng dự kiến. Ctrl+Enter để lưu.</div>
        {loi && <div className="mt-2 text-[12px] text-red-600">{loi}</div>}
        <div className="mt-3 flex justify-end gap-2">
          {d.gt && (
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

/** Panel ở tab Báo cáo giải trình: hệ số tồn kho TB so với số tháng đặt của từng nhóm SP đang lọc. */
export function BangHeSo({ ds, onMo }) {
  const [chiVuot, setChiVuot] = useState(false)
  const vuot = ds.filter((d) => d.vuot)
  const coTc = ds.filter((d) => d.he_so_tc != null).length
  const daGt = vuot.filter((d) => d.gt).length
  const hien = chiVuot ? vuot : ds
  return (
    <Panel
      title="Hệ số tồn kho TB so với hệ số tiêu chuẩn"
      subtitle={
        vuot.length
          ? `${fmtSo(vuot.length)}/${fmtSo(coTc)} nhóm có hệ số vượt hệ số tiêu chuẩn · đã giải trình ${daGt}/${vuot.length}${coTc < ds.length ? ` · ${ds.length - coTc} nhóm chưa ánh xạ không áp dụng` : ''}`
          : `Không nhóm nào có hệ số vượt hệ số tiêu chuẩn (${fmtSo(coTc)} nhóm)`
      }
      right={
        <label className="flex items-center gap-1.5 text-[12px] text-slate-500">
          <input type="checkbox" checked={chiVuot} onChange={(e) => setChiVuot(e.target.checked)} />
          Chỉ nhóm vượt
        </label>
      }
    >
      {hien.length === 0 ? (
        <div className="py-6 text-center text-[12px] text-slate-400">Không có nhóm nào.</div>
      ) : (
        <div className="scroll-shadow max-h-[60vh] overflow-auto">
          <table className="min-w-full text-[12px]">
            <thead className="sticky top-0 z-10 bg-slate-50">
              <tr>
                <th className={`${TH} text-left`}>BU / Nhóm SP</th>
                <th className={`${TH} whitespace-nowrap text-right`}>Hệ số tồn kho TB</th>
                <th className={`${TH} whitespace-nowrap text-right`}>Hệ số tiêu chuẩn</th>
                <th className={`${TH} whitespace-nowrap text-right`}>Chênh lệch</th>
                <th className={`${TH} text-left`}>Trạng thái</th>
                <th className={`${TH} min-w-[280px] text-left`}>Giải trình</th>
                <th className={`${TH} whitespace-nowrap text-left`}>Dự kiến</th>
              </tr>
            </thead>
            <tbody>
              {hien.map((d) => (
                <tr
                  key={`${d.bu}|${d.nhom_sp}`}
                  onClick={() => d.he_so != null && d.he_so_tc != null && onMo(d)}
                  title={d.he_so != null && d.he_so_tc != null ? (d.vuot ? 'Bấm để giải trình (bắt buộc)' : 'Bấm để giải trình (không bắt buộc)') : undefined}
                  className={`border-t border-slate-100 align-top ${d.he_so != null && d.he_so_tc != null ? 'cursor-pointer hover:bg-blue-50' : ''} ${d.vuot && !d.gt ? 'bg-red-50/60' : ''}`}
                >
                  <td className="px-3 py-1.5">
                    <div className="text-slate-800">{d.ten}</div>
                    <div className="text-[11px] text-slate-400">{d.buTen}</div>
                  </td>
                  <td className={`num px-3 py-1.5 text-right font-semibold ${d.vuot ? 'text-red-600' : 'text-slate-800'}`}>{fmtHs(d.he_so) || '–'}</td>
                  <td className="num px-3 py-1.5 text-right" title={`Số tháng đặt ${fmtThangDat(d.so_thang_dat)} + safety stock ${fmtThangDat(d.safety_stock)}`}>
                    {fmtThangDat(d.he_so_tc)}
                  </td>
                  <td className={`num px-3 py-1.5 text-right ${d.vuot ? 'text-red-600' : 'text-slate-500'}`}>
                    {d.he_so == null || d.he_so_tc == null ? '' : `${d.he_so > d.he_so_tc ? '+' : ''}${fmtHs(d.he_so - d.he_so_tc)}`}
                  </td>
                  <td className="px-3 py-1.5">
                    <TrangThaiHeSo d={d} />
                  </td>
                  <td className="px-3 py-1.5">
                    {d.gt && (
                      <>
                        <div className="whitespace-pre-wrap text-slate-700">{d.gt.noi_dung}</div>
                        <div className="text-[10px] text-slate-400">{d.gt.nguoi_cap_nhat}</div>
                      </>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-blue-700">{fmtThang(d.gt?.thang_du_kien)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}

/**
 * Mục "Hệ số tồn kho tiêu chuẩn" ở tab Kiểm tra dữ liệu: cùng dữ liệu với màn Cấu hình → Công thức gợi ý
 * của app Đặt hàng, sửa ở đây thì app Đặt hàng thấy ngay và ngược lại. Hệ số tiêu chuẩn = số tháng đặt + safety stock.
 * Ô trống = dùng mặc định. Nhóm báo cáo chưa ánh xạ sang nhóm danh mục (app_inventory.map_nhom) không có hệ số tiêu chuẩn,
 * không phải giải trình.
 */
const KHOA = ['so_thang_dat', 'safety_stock']
const GIOI_HAN = { so_thang_dat: [1, 36], safety_stock: [0, 12] }
const hopLe = (k, v) => v === '' || (Number.isFinite(Number(v)) && Number(v) >= GIOI_HAN[k][0] && Number(v) <= GIOI_HAN[k][1])
const so = (v) => (v === '' || v == null ? undefined : Number(v))

export function HeSoTcSection({ ds, std, onDaLuu }) {
  // mặc định đang nhập: { so_thang_dat, safety_stock } (chuỗi)
  const [md, setMd] = useState({ so_thang_dat: '', safety_stock: '' })
  // nhóm danh mục -> { so_thang_dat, safety_stock } (chuỗi, '' = dùng mặc định)
  const [nhap, setNhap] = useState({})
  const [dangLuu, setDangLuu] = useState(false)
  const [msg, setMsg] = useState(null)

  const goc = useMemo(() => {
    if (!std) return { md: { so_thang_dat: '', safety_stock: '' }, nhom: {} }
    const nhom = {}
    for (const d of ds) {
      if (!d.nhom_dat) continue
      const g = std.nhom.get(d.nhom_dat) || {}
      nhom[d.nhom_dat] = Object.fromEntries(KHOA.map((k) => [k, g[k] == null ? '' : String(g[k])]))
    }
    return { md: { so_thang_dat: String(std.so_thang_dat), safety_stock: String(std.safety_stock) }, nhom }
  }, [ds, std])

  // Chỉ nạp lại ô nhập khi giá trị đã lưu đổi (giải trình tải lại không xoá phần đang sửa)
  const gocKhoa = JSON.stringify(goc)
  useEffect(() => {
    setMd(goc.md)
    setNhap(goc.nhom)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gocKhoa])

  const oNhap = (g, k) => (nhap[g]?.[k] ?? '').trim()
  const doiMd = KHOA.filter((k) => md[k].trim() !== goc.md[k])
  const doiNhom = Object.keys(goc.nhom).flatMap((g) => KHOA.filter((k) => oNhap(g, k) !== goc.nhom[g][k]).map((k) => [g, k]))
  const soDoi = doiMd.length + doiNhom.length
  const sai =
    KHOA.some((k) => md[k].trim() === '' || !hopLe(k, md[k].trim())) ||
    Object.keys(nhap).some((g) => KHOA.some((k) => !hopLe(k, oNhap(g, k))))

  // Hệ số tiêu chuẩn theo số đang nhập (chưa lưu) để so sánh ngay
  const mdSo = {
    so_thang_dat: hopLe('so_thang_dat', md.so_thang_dat.trim()) && md.so_thang_dat.trim() !== '' ? Number(md.so_thang_dat) : std?.so_thang_dat ?? 3,
    safety_stock: hopLe('safety_stock', md.safety_stock.trim()) && md.safety_stock.trim() !== '' ? Number(md.safety_stock) : std?.safety_stock ?? 1,
  }
  const tcCua = (d) => {
    if (!d.nhom_dat) return { st: null, ss: null, tc: null }
    const lay = (k) => (d.nhom_dat && so(oNhap(d.nhom_dat, k)) !== undefined && hopLe(k, oNhap(d.nhom_dat, k)) ? Number(oNhap(d.nhom_dat, k)) : mdSo[k])
    const st = lay('so_thang_dat')
    const ss = lay('safety_stock')
    return { st, ss, tc: st + ss }
  }

  const luu = async () => {
    if (sai) return setMsg({ loi: true, text: 'Số tháng đặt phải từ 1 đến 36, safety stock từ 0 đến 12.' })
    setDangLuu(true)
    setMsg(null)
    try {
      const nhom = {}
      for (const [g, k] of doiNhom) (nhom[g] ||= {})[k] = oNhap(g, k) === '' ? null : Number(oNhap(g, k))
      const moi = await luuHeSoTc(
        doiMd.includes('so_thang_dat') ? Number(md.so_thang_dat) : null,
        doiMd.includes('safety_stock') ? Number(md.safety_stock) : null,
        nhom,
      )
      onDaLuu(moi)
      setMsg({ text: `Đã lưu lúc ${new Date().toLocaleTimeString('vi-VN')}. App Đặt hàng dùng số mới khi mở lại tab Chi tiết.` })
    } catch (e) {
      setMsg({ loi: true, text: e.message })
    } finally {
      setDangLuu(false)
    }
  }

  const theoBu = useMemo(() => {
    const m = new Map()
    for (const d of ds) {
      if (!m.has(d.bu)) m.set(d.bu, { bu: d.bu, ten: d.buTen, list: [] })
      m.get(d.bu).list.push(d)
    }
    return [...m.values()]
  }, [ds])

  if (!std) return <div className="px-4 py-4 text-center text-[13px] text-slate-400">Đang tải hệ số tồn kho tiêu chuẩn…</div>

  const soVuot = ds.filter((d) => vuotHeSoTc(d.he_so, tcCua(d).tc)).length
  const oMd = (k, label, step, min, max) => (
    <label className="flex items-center gap-2 font-medium text-slate-700">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={md[k]}
        onChange={(e) => setMd((cur) => ({ ...cur, [k]: e.target.value }))}
        aria-label={`${label} mặc định`}
        className={`w-20 rounded-md border px-2 py-1 text-[13px] outline-none focus:border-blue-500 ${doiMd.includes(k) ? 'border-amber-400 bg-amber-50' : 'border-slate-200'}`}
      />
    </label>
  )

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-100 px-4 py-2 text-[13px]">
        <span className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">Mặc định</span>
        {oMd('so_thang_dat', 'Số tháng đặt', '1', '1', '36')}
        {oMd('safety_stock', 'Safety stock (tháng)', '0.5', '0', '12')}
        <span className="text-[13px] text-slate-600">
          = hệ số tiêu chuẩn <span className="num font-semibold text-slate-800">{fmtThangDat(mdSo.so_thang_dat + mdSo.safety_stock)}</span>
        </span>
        <span className="text-[12px] text-slate-500">
          {soVuot ? <span className="text-red-600">{soVuot} nhóm có hệ số TB vượt hệ số tiêu chuẩn</span> : 'Không nhóm nào có hệ số TB vượt hệ số tiêu chuẩn'}
        </span>
      </div>
      <div className="scroll-shadow max-h-[480px] overflow-auto">
        <table className="min-w-full text-[13px]">
          <thead className="sticky top-0 z-10 bg-slate-50 text-left">
            <tr>
              <th className={TH}>Nhóm SP (báo cáo tồn kho)</th>
              <th className={TH}>Nhóm SP (app Đặt hàng)</th>
              <th className={`${TH} text-right`}>Số tháng đặt</th>
              <th className={`${TH} text-right`}>Safety stock (tháng)</th>
              <th className={`${TH} text-right`}>Hệ số tiêu chuẩn</th>
              <th className={`${TH} text-right`}>Hệ số tồn kho TB</th>
              <th className={TH}>So sánh</th>
            </tr>
          </thead>
          <tbody>
            {theoBu.map((b) => (
              <FragmentBu key={b.bu} b={b} nhap={nhap} goc={goc} mdSo={mdSo} setNhap={setNhap} tcCua={tcCua} />
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-2">
        <p className="max-w-3xl text-[11px] text-slate-400">
          Dùng chung với màn Cấu hình → Công thức gợi ý của app Đặt hàng. Hệ số tiêu chuẩn = số tháng đặt + safety stock.
          Ô trống = dùng mặc định. Nhóm chưa ánh xạ sang danh mục (app_inventory.map_nhom) không có hệ số tiêu chuẩn và
          không phải giải trình. Hệ số tồn kho TB lớn hơn hệ số tiêu chuẩn: PM phải giải trình.
        </p>
        <div className="flex items-center gap-2">
          {msg && <span className={`text-[12px] ${msg.loi ? 'text-red-600' : 'text-emerald-700'}`}>{msg.text}</span>}
          {soDoi > 0 && (
            <button
              type="button"
              onClick={() => {
                setMd(goc.md)
                setNhap(goc.nhom)
                setMsg(null)
              }}
              className="rounded-md border border-slate-200 px-3 py-1.5 text-[13px] text-slate-700 hover:bg-slate-50"
            >
              Hoàn tác
            </button>
          )}
          <button
            type="button"
            disabled={!soDoi || dangLuu}
            onClick={luu}
            className="rounded-md bg-blue-600 px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
          >
            {dangLuu ? 'Đang lưu…' : soDoi ? `Lưu ${soDoi} thay đổi` : 'Lưu'}
          </button>
        </div>
      </div>
    </>
  )
}

function FragmentBu({ b, nhap, goc, mdSo, setNhap, tcCua }) {
  const oSo = (d, k, step, min, max, label) => {
    const v = nhap[d.nhom_dat]?.[k] ?? ''
    const doi = v.trim() !== goc.nhom[d.nhom_dat]?.[k]
    return (
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={v}
        placeholder={fmtThangDat(mdSo[k])}
        onChange={(e) => setNhap((cur) => ({ ...cur, [d.nhom_dat]: { ...cur[d.nhom_dat], [k]: e.target.value } }))}
        aria-label={`${label} — ${d.nhom_dat}`}
        className={`w-20 rounded-md border px-2 py-0.5 text-right text-[13px] outline-none focus:border-blue-500 ${doi ? 'border-amber-400 bg-amber-50' : 'border-slate-200'}`}
      />
    )
  }
  return (
    <>
      <tr className="bg-slate-100/70">
        <td colSpan={7} className="px-3 py-1 text-[12px] font-semibold text-slate-700">
          {b.ten}
        </td>
      </tr>
      {b.list.map((d) => {
        const { tc } = tcCua(d)
        const vuot = vuotHeSoTc(d.he_so, tc)
        return (
          <tr key={d.nhom_sp} className="border-t border-slate-100 text-slate-700 hover:bg-blue-50/40">
            <td className="px-3 py-1.5 pl-6">{d.ten}</td>
            <td className="px-3 py-1.5 text-slate-500">{d.nhom_dat || <span className="text-[12px] italic text-slate-400">chưa ánh xạ</span>}</td>
            <td className="px-3 py-1 text-right">
              {d.nhom_dat ? oSo(d, 'so_thang_dat', '1', '1', '36', 'Số tháng đặt') : <span className="text-slate-300">–</span>}
            </td>
            <td className="px-3 py-1 text-right">
              {d.nhom_dat ? oSo(d, 'safety_stock', '0.5', '0', '12', 'Safety stock') : <span className="text-slate-300">–</span>}
            </td>
            <td className="num px-3 py-1.5 text-right font-semibold text-slate-800">{fmtThangDat(tc)}</td>
            <td className={`num px-3 py-1.5 text-right ${vuot ? 'font-semibold text-red-600' : ''}`}>{fmtHs(d.he_so) || '–'}</td>
            <td className="px-3 py-1.5">
              {tc == null ? (
                <span className="text-[11px] text-slate-400">chưa ánh xạ · không phải giải trình</span>
              ) : d.he_so == null ? (
                <span className="text-[11px] text-slate-400">chưa có GV bán</span>
              ) : vuot ? (
                <span className="flex items-center gap-1 text-[12px] text-red-600">
                  <AlertTriangle size={12} /> vượt {fmtHs(d.he_so - tc)} · phải giải trình
                  {d.gt && <Badge tone="green">đã GT</Badge>}
                </span>
              ) : (
                <span className="flex items-center gap-1 text-[12px] text-emerald-700">
                  <Check size={12} /> trong mức
                </span>
              )}
            </td>
          </tr>
        )
      })}
    </>
  )
}

import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { fmtThang, layChiTiet, layHeSoSanPham, luuGiaiTrinhHeSo, luuGiaiTrinhHeSoSp, luuHeSoTc, thangInput, vuotHeSoTc } from '../lib/report'
import { fmtHs, fmtPct, fmtSo, fmtTr, fmtTr3 } from '../lib/format'
import { AlertTriangle, Badge, Check, Panel, TH } from './ui'

// Hệ số tồn kho tiêu chuẩn = số tháng đặt + safety stock (dùng chung với app Đặt hàng),
// so với hệ số tồn kho TB của từng nhóm SP. Hệ số TB > tiêu chuẩn: PM phải giải trình;
// thấp hơn: giải trình không bắt buộc.

const fmtThangDat = (v) => (v == null ? '–' : `${fmtHs(v).replace(/,00$/, '')}`)
// yyyy-mm-dd hh:mm theo giờ máy
const fmtLuc = (s) => {
  if (!s) return ''
  const d = new Date(s)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/**
 * Mỗi nhóm SP của mô hình báo cáo, kèm hệ số tiêu chuẩn, cờ vượt và giải trình.
 * gt: giải trình chung cả nhóm (cách cũ, migration 0023); gtSp: Map(dòng sản phẩm -> giải trình) (migration 0028).
 * loGt: Map('bu|nhom_sp' -> { da, tong }) tiến độ giải trình lô (cận date, hết date / hỏng, chậm luân chuyển) từ tienDoLo.
 * coGt: nhóm có giải trình (chung, ít nhất 1 sản phẩm, hoặc đã giải trình 100% lô cần giải trình: gtLoDu).
 */
export function dongHeSo(model, std, gths, gtsp, loGt) {
  if (!model || !std) return []
  return model.bus.flatMap((g) =>
    g.nhom.map((r) => {
      const s = std.cua(g.bu, r.nhom_sp)
      const k = `${g.bu}|${r.nhom_sp}`
      const gt = gths?.get(k) || null
      const gtSp = gtsp?.get(k) || new Map()
      const gtLo = loGt?.get(k) || null
      // Nhóm có lô cần giải trình và đã giải trình hết: hệ số tính là đã giải trình
      const gtLoDu = !!gtLo && gtLo.tong > 0 && gtLo.da === gtLo.tong
      return {
        key: k,
        bu: g.bu,
        buTen: g.ten,
        // hệ số tồn kho TB cả BU (dòng mẹ ở bảng hệ số)
        buHeSo: g.tong?.he_so ?? null,
        nhom_sp: r.nhom_sp,
        ten: r.ten,
        he_so: r.he_so,
        ...s,
        vuot: vuotHeSoTc(r.he_so, s.he_so_tc),
        gt,
        gtSp,
        gtLo,
        gtLoDu,
        coGt: !!gt || gtSp.size > 0 || gtLoDu,
      }
    }),
  )
}

/**
 * Tiến độ giải trình lô theo 'bu|nhom_sp' từ dòng tong_hop_giai_trinh (mỗi dòng = loại × mã × kho × lô,
 * noi_dung rỗng = chưa giải trình).
 */
export function tienDoLo(rows) {
  const m = new Map()
  for (const r of rows || []) {
    const k = `${r.bu}|${r.nhom_sp}`
    const t = m.get(k) || { da: 0, tong: 0 }
    t.tong++
    if (r.noi_dung) t.da++
    m.set(k, t)
  }
  return m
}

/** Dòng ghi chú: nhóm tính là đã giải trình hệ số nhờ giải trình hết lô. */
function GhiChuLoDu({ d }) {
  return (
    <div className="text-[11px] text-emerald-700">
      <Check size={11} className="mr-0.5 inline -translate-y-px" />
      Đã giải trình 100% lô cần giải trình ({fmtSo(d.gtLo.da)}/{fmtSo(d.gtLo.tong)})
    </div>
  )
}

/** Ô trạng thái: phải giải trình / đã giải trình / không bắt buộc. */
export function TrangThaiHeSo({ d }) {
  if (d.he_so_tc == null) return <span className="text-[11px] text-slate-400">chưa ánh xạ · không áp dụng</span>
  if (d.he_so == null) return <span className="text-[11px] text-slate-400">chưa có GV bán</span>
  if (d.vuot)
    return d.coGt ? (
      <Badge tone="green">Đã giải trình</Badge>
    ) : (
      <Badge tone="red">Phải giải trình</Badge>
    )
  return d.coGt ? <Badge tone="blue">Đã giải trình</Badge> : <span className="text-[11px] text-slate-400">không bắt buộc</span>
}

/** Tóm tắt giải trình của 1 nhóm cho bảng: giải trình chung (cũ) và các sản phẩm đã giải trình. */
function TomTatGt({ d }) {
  const sp = [...d.gtSp.values()]
  return (
    <>
      {d.gtLoDu && <GhiChuLoDu d={d} />}
      {d.gt && (
        <div className="mb-0.5">
          <div className="whitespace-pre-wrap text-slate-700">{d.gt.noi_dung}</div>
          <div className="text-[10px] text-slate-400">cả nhóm · {d.gt.nguoi_cap_nhat}</div>
        </div>
      )}
      {sp.length > 0 && (
        <div className="space-y-0.5">
          {sp.slice(0, 3).map((g) => (
            <div key={g.dong_sp} className="line-clamp-2 text-slate-700">
              <span className="font-semibold">{g.dong_sp || KHONG_DONG}:</span> {g.noi_dung}
            </div>
          ))}
          {sp.length > 3 && <div className="text-[11px] text-slate-400">+{fmtSo(sp.length - 3)} sản phẩm khác</div>}
        </div>
      )}
    </>
  )
}

/** Tháng dự kiến muộn nhất trong các giải trình của nhóm. */
const thangDkCua = (d) =>
  [d.gt?.thang_du_kien, ...[...d.gtSp.values()].map((g) => g.thang_du_kien)].filter(Boolean).sort().pop() || ''

const KHONG_DONG = '(Chưa có dòng sản phẩm)'

/**
 * Màn giải trình hệ số tồn kho của 1 nhóm SP (panel bên phải như màn chi tiết lô): mọi sản phẩm của nhóm,
 * giá trị tồn đang sử dụng lớn trước. Tick các sản phẩm chưa giải trình rồi ghi chung một nội dung + tháng dự kiến;
 * sản phẩm đã giải trình không tick được, sửa / xoá trên từng dòng.
 */
export function GiaiTrinhHeSoDrawer({ d, cycledate, khoi, chuaHetThang, onClose, onDaLuu }) {
  const [ds, setDs] = useState(null)
  const [err, setErr] = useState(null)
  const [q, setQ] = useState('')
  const [chiChua, setChiChua] = useState(false)
  const [chon, setChon] = useState(() => new Set())
  // dòng sản phẩm đang sửa (đã giải trình); null = đang giải trình các sản phẩm tick
  const [sua, setSua] = useState(null)
  const [text, setText] = useState('')
  const [thang, setThang] = useState('')
  const [dangLuu, setDangLuu] = useState(false)
  const [loi, setLoi] = useState(null)
  const [daThu, setDaThu] = useState(false)
  const nhap = useRef(null)
  // Sản phẩm đang mở xem theo mã; chi tiết theo mã tải khi mở lần đầu: dong_sp -> { ma: [...] } | { err }
  const [mo, setMo] = useState(() => new Set())
  const [maSp, setMaSp] = useState(() => new Map())

  useEffect(() => {
    setDs(null)
    setErr(null)
    layHeSoSanPham(cycledate, khoi, d.bu, d.nhom_sp)
      .then(setDs)
      .catch((e) => setErr(e.message))
    setMo(new Set())
    setMaSp(new Map())
  }, [cycledate, khoi, d.bu, d.nhom_sp])

  // Mở / đóng 1 sản phẩm: gom các lô đang sử dụng (chi_tiet p_cot = 'dang_sd') theo mã hàng, giá trị lớn trước
  const doiMo = (x) => {
    const k = x.dong_sp
    setMo((cur) => {
      const n = new Set(cur)
      n.has(k) ? n.delete(k) : n.add(k)
      return n
    })
    if (maSp.has(k)) return
    setMaSp((cur) => new Map(cur).set(k, null))
    layChiTiet({ p_cycledate: cycledate, p_khoi: khoi, p_bu: d.bu, p_nhom_sp: d.nhom_sp, p_cot: 'dang_sd', p_dong_sp: k })
      .then((rows) => {
        const m = new Map()
        for (const r of rows) {
          let h = m.get(r.ma_bravo)
          if (!h)
            m.set(r.ma_bravo, (h = { ma_bravo: r.ma_bravo, ma_ncc: r.ma_ncc, ten: r.ten_mat_hang, kho: new Set(), so_lo: 0, so_luong: 0, gia_tri: 0 }))
          if (r.warehousecode) h.kho.add(r.warehousecode)
          h.so_lo += 1
          h.so_luong += Number(r.so_luong || 0)
          h.gia_tri += Number(r.gia_tri || 0)
        }
        const ma = [...m.values()].sort((a, b) => b.gia_tri - a.gia_tri)
        setMaSp((cur) => new Map(cur).set(k, { ma }))
      })
      .catch((e) => setMaSp((cur) => new Map(cur).set(k, { err: e.message })))
  }

  // Sản phẩm còn tồn, cộng các sản phẩm đã giải trình nhưng nay không còn tồn đang sử dụng
  const sp = useMemo(() => {
    if (!ds) return []
    const co = new Set(ds.map((x) => x.dong_sp))
    const them = [...d.gtSp.keys()].filter((k) => !co.has(k)).map((k) => ({ dong_sp: k, so_ma: 0, so_luong: 0, gia_tri: 0 }))
    return [...ds, ...them]
  }, [ds, d.gtSp])
  const tongGt = sp.reduce((s, x) => s + x.gia_tri, 0)
  const maxGt = sp[0]?.gia_tri || 0
  const luyKe = useMemo(() => {
    const m = new Map()
    let s = 0
    for (const x of sp) m.set(x.dong_sp, (s += x.gia_tri))
    return m
  }, [sp])
  const daGt = (x) => d.gtSp.has(x.dong_sp)
  const soDaGt = sp.filter(daGt).length
  const gtDaGt = sp.filter(daGt).reduce((s, x) => s + x.gia_tri, 0)
  const loc = useMemo(() => {
    const s = q.trim().toLowerCase()
    return sp.filter(
      (x) =>
        (!chiChua || !daGt(x)) &&
        (!s || [x.dong_sp || KHONG_DONG, d.gtSp.get(x.dong_sp)?.noi_dung].some((v) => v && v.toLowerCase().includes(s))),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp, q, chiChua, d.gtSp])
  const chuaLoc = loc.filter((x) => !daGt(x))
  const soChonLoc = chuaLoc.filter((x) => chon.has(x.dong_sp)).length
  const chonHet = chuaLoc.length > 0 && soChonLoc === chuaLoc.length
  // Sản phẩm vừa giải trình xong thì bỏ khỏi danh sách tick
  const spChon = sp.filter((x) => chon.has(x.dong_sp) && !daGt(x))
  const gtChon = spChon.reduce((s, x) => s + x.gia_tri, 0)
  const moForm = sua != null || spChon.length > 0
  // Đang gõ dở (khác nội dung đã lưu): hỏi trước khi đóng
  const banNhap = moForm && text.trim() !== (sua != null ? d.gtSp.get(sua)?.noi_dung || '' : '')

  const doiChon = (k) =>
    setChon((cur) => {
      const n = new Set(cur)
      n.has(k) ? n.delete(k) : n.add(k)
      return n
    })
  const chonTatCa = () =>
    setChon((cur) => {
      const n = new Set(cur)
      for (const x of chuaLoc) chonHet ? n.delete(x.dong_sp) : n.add(x.dong_sp)
      return n
    })
  const xoaForm = () => {
    setSua(null)
    setText('')
    setThang('')
    setLoi(null)
    setDaThu(false)
  }
  const batSua = (x) => {
    const g = d.gtSp.get(x.dong_sp)
    setChon(new Set())
    setSua(x.dong_sp)
    setText(g?.noi_dung || '')
    setThang(thangInput(g?.thang_du_kien))
    setLoi(null)
    setDaThu(false)
    setTimeout(() => nhap.current?.focus(), 0)
  }
  const huy = () => {
    xoaForm()
    setChon(new Set())
  }

  const dong = () => {
    if (banNhap && !window.confirm('Nội dung giải trình chưa lưu sẽ mất. Vẫn đóng?')) return
    onClose()
  }
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && dong()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })

  const ghi = async (dsSp, noiDung, thangDk) => {
    setDangLuu(true)
    setLoi(null)
    try {
      await luuGiaiTrinhHeSoSp(cycledate, d.bu, d.nhom_sp, dsSp, noiDung, thangDk, d.he_so, d.he_so_tc)
      await onDaLuu()
      return true
    } catch (e) {
      setLoi(e.message)
      return false
    } finally {
      setDangLuu(false)
    }
  }
  const luu = async () => {
    setDaThu(true)
    const thieu = !text.trim()
    if (thieu || !thang)
      return setLoi(thieu && !thang ? 'Nhập nội dung giải trình và tháng dự kiến.' : thieu ? 'Nhập nội dung giải trình.' : 'Chọn tháng dự kiến.')
    if (chuaHetThang && !window.confirm(`Tháng ${fmtThang(cycledate)} chưa kết thúc, số liệu tồn kho còn thay đổi.\nVẫn lưu giải trình cho kỳ này?`)) return
    const dsSp = sua != null ? sp.filter((x) => x.dong_sp === sua) : spChon
    if (await ghi(dsSp, text, thang)) huy()
  }
  const xoaSp = async (x) => {
    if (!window.confirm(`Xoá giải trình hệ số tồn kho của sản phẩm ${x.dong_sp || KHONG_DONG}?`)) return
    if ((await ghi([x], '', '')) && sua === x.dong_sp) xoaForm()
  }
  const xoaChung = async () => {
    if (!window.confirm(`Xoá giải trình chung của nhóm ${d.ten}?`)) return
    setDangLuu(true)
    setLoi(null)
    try {
      await luuGiaiTrinhHeSo(cycledate, d.bu, d.nhom_sp, '', '', d.he_so, d.he_so_tc)
      await onDaLuu()
    } catch (e) {
      setLoi(e.message)
    } finally {
      setDangLuu(false)
    }
  }

  const chenh = d.he_so == null ? null : d.he_so - d.he_so_tc
  const W = 'grid-cols-[32px_32px_minmax(200px,1fr)_64px_80px_150px_64px_64px_minmax(260px,1.4fr)_76px_86px]'

  return (
    <div data-drawer className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={dong}>
      <div className="flex h-full w-full max-w-[min(1400px,96vw)] flex-col bg-surface shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <div className="text-xs text-muted">Giải trình hệ số tồn kho</div>
            <div className="font-semibold">
              {d.buTen} · {d.ten}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 text-xs text-ink2">
              <span>
                Hệ số TB <span className={`num font-semibold ${d.vuot ? 'text-red-600' : 'text-slate-800'}`}>{fmtHs(d.he_so) || '–'}</span>
              </span>
              <span title={`Số tháng đặt ${fmtThangDat(d.so_thang_dat)} + safety stock ${fmtThangDat(d.safety_stock)}`}>
                Hệ số tiêu chuẩn <span className="num font-semibold text-slate-800">{fmtThangDat(d.he_so_tc)}</span>
              </span>
              <span>
                Chênh lệch{' '}
                <span className={`num font-semibold ${d.vuot ? 'text-red-600' : 'text-emerald-700'}`}>
                  {chenh == null ? '–' : `${chenh > 0 ? '+' : ''}${fmtHs(chenh)}`}
                </span>
              </span>
              <span className={d.vuot ? (d.gtLoDu ? 'font-semibold text-emerald-700' : 'font-semibold text-red-600') : 'text-slate-400'}>
                {d.vuot
                  ? d.gtLoDu
                    ? 'vượt hệ số tiêu chuẩn · đã giải trình nhờ giải trình 100% lô'
                    : 'vượt hệ số tiêu chuẩn: bắt buộc giải trình'
                  : 'không vượt: giải trình không bắt buộc'}
              </span>
            </div>
            {ds && (
              <div className="text-xs text-ink2">
                {fmtSo(sp.length)} sản phẩm · <span className="num font-semibold">{fmtTr(tongGt)}</span> Triệu VNĐ tồn đang sử dụng ·{' '}
                <span className={soDaGt === sp.length ? 'font-semibold text-emerald-700' : d.gtLoDu ? 'text-slate-500' : 'font-semibold text-amber-700'}>
                  Đã giải trình {fmtSo(soDaGt)}/{fmtSo(sp.length)} sản phẩm ({fmtPct(tongGt ? gtDaGt / tongGt : 0)} giá trị)
                </span>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <label
              title="Chỉ hiện sản phẩm chưa giải trình"
              className={`flex cursor-pointer items-center gap-1.5 rounded border px-2 py-1 text-sm ${chiChua ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-line text-ink2 hover:bg-band'}`}
            >
              <input type="checkbox" checked={chiChua} onChange={(e) => setChiChua(e.target.checked)} className="accent-amber-600" />
              Chỉ SP chưa giải trình ({fmtSo(sp.length - soDaGt)})
            </label>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Tìm sản phẩm, giải trình…"
              className="w-56 rounded border border-line bg-page px-2 py-1 text-sm"
            />
            <button className="rounded px-2 py-1 text-lg leading-none hover:bg-band" onClick={dong} aria-label="Đóng" title="Đóng (Esc)">
              ×
            </button>
          </div>
        </div>

        <div className="border-b border-line bg-slate-50 px-4 py-2.5">
          {!moForm ? (
            <div className="text-[12px] text-slate-500">
              Tick các sản phẩm chưa giải trình để giải trình chung một nội dung. Sản phẩm đã giải trình không tick được: bấm{' '}
              <span className="font-semibold">Sửa</span> trên dòng để thay đổi. Bấm tên sản phẩm để xem chi tiết theo mã.
            </div>
          ) : (
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-[320px] flex-1">
                <div className="mb-1 text-[13px] font-semibold text-slate-700">
                  {sua != null ? (
                    <>
                      Sửa giải trình · <span className="text-slate-900">{sua || KHONG_DONG}</span>
                    </>
                  ) : (
                    <>
                      Giải trình cho {fmtSo(spChon.length)} sản phẩm đã chọn
                      <span className="font-normal text-slate-500"> · {fmtTr(gtChon)} Tr</span>
                    </>
                  )}{' '}
                  <span className="text-red-600">*</span>
                </div>
                <textarea
                  ref={nhap}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !dangLuu && luu()}
                  rows={3}
                  placeholder="Nguyên nhân tồn kho cao hơn hệ số tiêu chuẩn, kế hoạch đưa về mức chuẩn…"
                  aria-invalid={daThu && !text.trim()}
                  className={`w-full rounded-md border bg-white px-2.5 py-2 text-sm focus:border-blue-500 focus:outline-none ${daThu && !text.trim() ? 'border-red-500' : 'border-slate-300'}`}
                />
              </div>
              <div className="flex flex-col gap-2 pt-6">
                <label className="flex items-center gap-2 text-[13px] text-slate-700">
                  <span className="font-semibold">
                    Tháng dự kiến <span className="text-red-600">*</span>
                  </span>
                  <input
                    type="month"
                    value={thang}
                    onChange={(e) => setThang(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !dangLuu && luu()}
                    aria-required="true"
                    aria-invalid={daThu && !thang}
                    className={`rounded-md border bg-white px-2 py-1 text-sm focus:border-blue-500 focus:outline-none ${daThu && !thang ? 'border-red-500' : 'border-slate-300'}`}
                  />
                </label>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={huy}
                    className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-[13px] font-semibold text-slate-700 hover:bg-slate-50"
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
                <div className="text-[11px] text-slate-400">Bắt buộc cả 2 trường. Ctrl+Enter để lưu.</div>
              </div>
            </div>
          )}
          {loi && <div className="mt-1 text-[12px] text-red-600">{loi}</div>}
        </div>

        {d.gtLoDu && (
          <div className="border-b border-line bg-emerald-50/60 px-4 py-2 text-[12px]">
            <GhiChuLoDu d={d} />
            <div className="text-[11px] text-slate-500">
              Nhóm đã giải trình hết lô cận date, hết date / hỏng, chậm luân chuyển nên hệ số tồn kho TB tính là đã giải trình. Vẫn ghi thêm giải trình theo sản phẩm được.
            </div>
          </div>
        )}
        {d.gt && (
          <div className="flex items-start gap-3 border-b border-line bg-amber-50/60 px-4 py-2 text-[12px]">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">Giải trình chung cả nhóm (trước khi giải trình theo sản phẩm)</div>
              <div className="whitespace-pre-wrap text-slate-700">{d.gt.noi_dung}</div>
              <div className="text-[10px] text-slate-400">
                Dự kiến {fmtThang(d.gt.thang_du_kien) || '–'} · {d.gt.nguoi_cap_nhat} · {fmtLuc(d.gt.cap_nhat_luc)}
              </div>
            </div>
            <button
              type="button"
              disabled={dangLuu}
              onClick={xoaChung}
              className="rounded-md px-2 py-1 text-[12px] font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              Xoá
            </button>
          </div>
        )}

        <div className="flex-1 overflow-auto">
          {err && <div className="p-4 text-bad">{err}</div>}
          {!ds && !err && <div className="p-4 text-muted">Đang tải…</div>}
          {ds && (
            <div className="min-w-[1100px] text-xs">
              <div className={`sticky top-0 z-10 grid ${W} items-center gap-2 border-b border-line bg-band px-2 py-1.5 font-semibold`}>
                <span className="text-center">
                  <input
                    type="checkbox"
                    checked={chonHet}
                    disabled={!chuaLoc.length}
                    onChange={chonTatCa}
                    aria-label="Chọn mọi sản phẩm chưa giải trình"
                    className="h-3.5 w-3.5 cursor-pointer accent-blue-600 align-middle disabled:cursor-not-allowed"
                  />
                </span>
                <span className="text-right">#</span>
                <span>Sản phẩm</span>
                <span className="text-right">Số mã</span>
                <span className="text-right">SL</span>
                <span className="text-right">Giá trị (Tr)</span>
                <span className="text-right">% nhóm</span>
                <span className="text-right" title="Tỷ lệ cộng dồn từ sản phẩm lớn nhất">Lũy kế</span>
                <span>Giải trình</span>
                <span>Dự kiến</span>
                <span />
              </div>
              {loc.length === 0 && <div className="p-4 text-muted">Không có sản phẩm.</div>}
              {loc.map((x) => {
                const g = d.gtSp.get(x.dong_sp)
                const daChon = !g && chon.has(x.dong_sp)
                const dangSua = sua === x.dong_sp
                const moRong = mo.has(x.dong_sp)
                const ct = maSp.get(x.dong_sp)
                return (
                  <Fragment key={x.dong_sp}>
                  <div
                    onClick={g || sua != null ? undefined : () => doiChon(x.dong_sp)}
                    title={g ? 'Đã giải trình · bấm Sửa để thay đổi' : undefined}
                    className={`grid ${W} items-start gap-2 border-b border-line px-2 py-1.5 ${dangSua ? 'bg-amber-50' : daChon ? 'bg-blue-50' : g ? 'bg-surface' : 'cursor-pointer bg-surface hover:bg-band'}`}
                  >
                    <span className="text-center" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={!!g || daChon}
                        disabled={!!g || sua != null}
                        onChange={() => doiChon(x.dong_sp)}
                        aria-label={`Chọn ${x.dong_sp || KHONG_DONG}`}
                        className="h-3.5 w-3.5 cursor-pointer accent-blue-600 align-middle disabled:cursor-not-allowed disabled:opacity-50"
                      />
                    </span>
                    <span className="num text-right text-slate-400">{sp.indexOf(x) + 1}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        doiMo(x)
                      }}
                      aria-expanded={moRong}
                      title={moRong ? 'Thu gọn' : 'Xem chi tiết theo mã'}
                      className="flex items-start gap-1 text-left hover:text-blue-700"
                    >
                      <span className="w-3 shrink-0 text-slate-500">{moRong ? '▾' : '▸'}</span>
                      <span className={`${x.dong_sp ? 'text-slate-800' : 'italic text-slate-500'} hover:text-blue-700 hover:underline`}>{x.dong_sp || KHONG_DONG}</span>
                    </button>
                    <span className="num text-right text-slate-500">{fmtSo(x.so_ma)}</span>
                    <span className="num text-right text-slate-500">{fmtSo(x.so_luong)}</span>
                    <span className="flex items-center justify-end gap-1.5">
                      <span className="h-1.5 w-12 overflow-hidden rounded-full bg-slate-100">
                        <span className="block h-full rounded-full" style={{ width: `${maxGt ? (x.gia_tri / maxGt) * 100 : 0}%`, background: 'var(--s1)' }} />
                      </span>
                      <span className="num font-semibold text-slate-800">{fmtTr3(x.gia_tri)}</span>
                    </span>
                    <span className="num text-right text-slate-500">{fmtPct(tongGt ? x.gia_tri / tongGt : 0)}</span>
                    <span className="num text-right text-slate-400">{fmtPct(tongGt ? luyKe.get(x.dong_sp) / tongGt : 0)}</span>
                    <span>
                      {g ? (
                        <>
                          <div className="whitespace-pre-wrap text-slate-700">{g.noi_dung}</div>
                          <div className="text-[10px] text-slate-400">
                            {g.nguoi_cap_nhat} · {fmtLuc(g.cap_nhat_luc)}
                          </div>
                        </>
                      ) : (
                        <span className="text-slate-300">Chưa giải trình</span>
                      )}
                    </span>
                    <span className="whitespace-nowrap text-blue-700">{fmtThang(g?.thang_du_kien)}</span>
                    <span className="flex justify-end gap-1">
                      {g && (
                        <>
                          <button
                            type="button"
                            disabled={dangLuu}
                            onClick={() => batSua(x)}
                            className="rounded px-1.5 py-0.5 font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                          >
                            Sửa
                          </button>
                          <button
                            type="button"
                            disabled={dangLuu}
                            onClick={() => xoaSp(x)}
                            className="rounded px-1.5 py-0.5 font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                          >
                            Xoá
                          </button>
                        </>
                      )}
                    </span>
                  </div>
                  {moRong && (
                    <div className="border-b border-line bg-slate-50 py-2 pl-[76px] pr-4">
                      {!ct ? (
                        <div className="text-muted">Đang tải…</div>
                      ) : ct.err ? (
                        <div className="text-bad">{ct.err}</div>
                      ) : ct.ma.length === 0 ? (
                        <div className="text-muted">Không còn tồn đang sử dụng.</div>
                      ) : (
                        <table className="min-w-[760px] bg-white text-xs">
                          <thead className="text-left text-slate-500">
                            <tr className="border-b border-line">
                              <th className="px-2 py-1 font-semibold">Mã hàng</th>
                              <th className="px-2 py-1 font-semibold">Mã NCC</th>
                              <th className="px-2 py-1 font-semibold">Tên mặt hàng</th>
                              <th className="px-2 py-1 font-semibold">Kho</th>
                              <th className="px-2 py-1 text-right font-semibold">Số dòng lô</th>
                              <th className="px-2 py-1 text-right font-semibold">SL</th>
                              <th className="px-2 py-1 text-right font-semibold">Giá trị (Tr)</th>
                              <th className="px-2 py-1 text-right font-semibold">% SP</th>
                            </tr>
                          </thead>
                          <tbody>
                            {ct.ma.map((h) => (
                              <tr key={h.ma_bravo} className="border-b border-slate-100 last:border-b-0">
                                <td className="whitespace-nowrap px-2 py-1 font-mono">{h.ma_bravo}</td>
                                <td className="whitespace-nowrap px-2 py-1 font-mono">{h.ma_ncc}</td>
                                <td className="px-2 py-1">{h.ten}</td>
                                <td className="px-2 py-1 text-slate-500" title={[...h.kho].join(', ')}>
                                  {h.kho.size > 2 ? `${[...h.kho].slice(0, 2).join(', ')} +${h.kho.size - 2}` : [...h.kho].join(', ')}
                                </td>
                                <td className="num px-2 py-1 text-right">{fmtSo(h.so_lo)}</td>
                                <td className="num px-2 py-1 text-right">{fmtSo(h.so_luong)}</td>
                                <td className="num px-2 py-1 text-right font-semibold">{fmtTr3(h.gia_tri)}</td>
                                <td className="num px-2 py-1 text-right text-slate-500">{fmtPct(x.gia_tri ? h.gia_tri / x.gia_tri : 0)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}
                  </Fragment>
                )
              })}
            </div>
          )}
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
  const daGt = vuot.filter((d) => d.coGt).length
  const hien = chiVuot ? vuot : ds
  // Gom theo BU (giữ thứ tự BU của mô hình): dòng mẹ BU ở trên các dòng nhóm SP
  const theoBu = []
  for (const d of hien) {
    let b = theoBu[theoBu.length - 1]
    if (!b || b.bu !== d.bu) theoBu.push((b = { bu: d.bu, ten: d.buTen, he_so: d.buHeSo, rows: [] }))
    b.rows.push(d)
  }
  // Trong BU: hệ số tồn kho TB cao xuống thấp; nhóm chưa ánh xạ (không có hệ số tiêu chuẩn) xếp cuối
  for (const b of theoBu)
    b.rows.sort((x, y) => (x.he_so_tc == null) - (y.he_so_tc == null) || (y.he_so ?? -Infinity) - (x.he_so ?? -Infinity))
  return (
    <Panel
      title="Hệ số tồn kho TB"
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
              {theoBu.map((b) => {
                const bv = b.rows.filter((d) => d.vuot)
                const bDa = bv.filter((d) => d.coGt).length
                return (
                  <Fragment key={b.bu}>
                    <tr className="border-t border-slate-200 bg-[#e8eef8] font-semibold text-slate-800">
                      <td className="whitespace-nowrap px-3 py-1.5">
                        {b.ten}
                        <span className="ml-1.5 text-[11px] font-normal text-slate-500">· {fmtSo(b.rows.length)} nhóm</span>
                      </td>
                      <td className="num px-3 py-1.5 text-right" title="Hệ số tồn kho TB cả BU">{fmtHs(b.he_so) || '–'}</td>
                      <td colSpan={2} className="px-3 py-1.5" />
                      <td
                        colSpan={3}
                        className={`px-3 py-1.5 text-[11px] font-normal ${bv.length ? (bDa < bv.length ? 'text-red-600' : 'text-emerald-700') : 'text-slate-500'}`}
                      >
                        {bv.length ? `${fmtSo(bv.length)} nhóm vượt · đã giải trình ${bDa}/${bv.length}` : 'Không nhóm nào vượt'}
                      </td>
                    </tr>
                  {b.rows.map((d) => (
                    <tr
                      key={`${d.bu}|${d.nhom_sp}`}
                      onClick={() => d.he_so != null && d.he_so_tc != null && onMo(d)}
                      title={d.he_so != null && d.he_so_tc != null ? (d.vuot ? 'Bấm để giải trình (bắt buộc)' : 'Bấm để giải trình (không bắt buộc)') : undefined}
                      className={`border-t border-slate-100 align-top ${d.he_so != null && d.he_so_tc != null ? 'cursor-pointer hover:bg-blue-50' : ''} ${d.vuot && !d.coGt ? 'bg-red-50/60' : ''}`}
                    >
                      <td className="whitespace-nowrap py-1.5 pl-6 pr-3">
                        <div className="text-slate-800">{d.ten}</div>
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
                        <TomTatGt d={d} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-blue-700">{fmtThang(thangDkCua(d))}</td>
                    </tr>
                  ))}
                  </Fragment>
                )
              })}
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
                  {d.coGt && <Badge tone="green">đã GT</Badge>}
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

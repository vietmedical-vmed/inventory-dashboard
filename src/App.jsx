import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ReportTable, { MAU_GIAI_TRINH } from './components/ReportTable'
import CompactTable, { NGUONG } from './components/CompactTable'
import DetailDrawer from './components/DetailDrawer'
import DataCheck from './components/DataCheck'
import BaoCaoGiaiTrinh from './components/BaoCaoGiaiTrinh'
import BienDongGiaiTrinh from './components/BienDongGiaiTrinh'
import { GiaiTrinhHeSoDrawer, dongHeSo, tienDoLo } from './components/HeSoTieuChuan'
import Login from './components/Login'
import { HeSoTonKho, nhanCacKy } from './components/TrendSections'
import { AlertTriangle, Download, FilterMulti, FilterSelect, LoadingBlock, LogOut, Panel, RefreshCw, RefreshingBar, Tabs } from './components/ui'
import {
  fmtNgay,
  fmtThang,
  kyMacDinh,
  layDanhSachKhoi,
  layDanhSachSnapshot,
  layDanhSachThang,
  layGiaiTrinhHeSo,
  layGiaiTrinhHeSoSp,
  layGtDaXuLy,
  layHeSoTc,
  layTongHopGiaiTrinh,
  taiBaoCao,
  thangChuaHet,
} from './lib/report'
import { canhBaoTonDong, dungMoHinh } from './lib/model'
import { fmtHs, fmtPct, fmtSo, fmtTr, fmtTy } from './lib/format'
import { xuatExcel } from './lib/exportExcel'
import { dangXuat, layPhien, onHetPhien } from './lib/api'

const nho = (k, v) => {
  try {
    if (v === undefined) return localStorage.getItem(k)
    localStorage.setItem(k, v)
  } catch {
    return null
  }
}

// "NGOẠI KHOA" -> "Ngoại Khoa"
// "NGOẠI KHOA" -> "Ngoại khoa" (viết hoa chữ đầu, dùng giữa câu)
const tenKhoiCau = (s) => {
  const t = s.toLocaleLowerCase('vi')
  return t.charAt(0).toLocaleUpperCase('vi') + t.slice(1)
}
const tenKhoi = (s) => s.toLocaleLowerCase('vi').replace(/(^|\s)(\S)/g, (_, a, b) => a + b.toLocaleUpperCase('vi'))

const TABS = [
  { key: 'excel', label: 'Tổng quan', sub: 'Tồn kho hàng đang kinh doanh theo BU / nhóm SP, bố cục như file báo cáo Excel' },
  { key: 'so_sanh', label: 'Xu hướng tồn kho', sub: 'Tổng tồn kho hàng đang KD qua các kỳ' },
  { key: 'bao_cao_gt', label: 'Báo cáo giải trình', sub: 'Giải trình gom theo lý do, kế hoạch xử lý theo tháng — dùng khi họp' },
  { key: 'chi_tiet_gt', label: 'Chi tiết giải trình', sub: 'Giải trình so với kỳ trước, top sản phẩm, mã chưa giải trình, quá tháng dự kiến và mã warning' },
  { key: 'kiem_tra', label: 'Kiểm tra dữ liệu', sub: 'Độ đầy đủ của snapshot, master, GV bán và chốt kỳ', admin: true },
]

/**
 * Bảng 1 kỳ chỉ còn các BU / nhóm SP đang lọc. chon: [[bu, nhom_sp]];
 * theoNhom = lọc đến nhóm SP (mức BU / khối cộng từ nhóm), ngược lại cộng từ mức BU.
 */
function locBang(b, chon, theoNhom) {
  const cong = (list) => list.reduce((s, v) => (v == null ? s : (s || 0) + v), null)
  const bus = [...new Set(chon.map(([x]) => x))]
  const cap = new Set(chon.map(([x, y]) => `${x}|${y}`))
  return {
    size: b.size,
    get(bu, nhom, ct) {
      if (bu && nhom) return cap.has(`${bu}|${nhom}`) ? b.get(bu, nhom, ct) : null
      if (bu) {
        if (!bus.includes(bu)) return null
        return theoNhom ? cong(chon.filter(([x]) => x === bu).map(([x, y]) => b.get(x, y, ct))) : b.get(bu, '', ct)
      }
      return theoNhom ? cong(chon.map(([x, y]) => b.get(x, y, ct))) : cong(bus.map((x) => b.get(x, '', ct)))
    },
  }
}

// Thành phần tổng tồn: đang SD + hết date + chờ hủy + lỗi KT
const PHAN = [
  { key: 'dang_sd', label: 'Đang sử dụng', color: 'var(--s1)' },
  { key: 'het_han', label: 'Hết date, hỏng', color: 'var(--st-critical)' },
  { key: 'cho_huy', label: 'Chờ hủy', color: 'var(--st-serious)' },
  { key: 'loi_kt', label: 'Lỗi / KT', color: 'var(--st-warning)' },
]

function TongCard({ k }) {
  const tong = k.tong_kd || 0
  return (
    <div className="flex flex-col justify-center rounded-xl border border-slate-200 bg-white p-3.5">
      <div className="mb-1.5 flex items-baseline justify-between">
        <span className="text-[13px] font-semibold text-slate-800">Giá trị tồn - Hàng đang kinh doanh</span>
        <span className="num text-[22px] font-bold text-blue-600">
          {fmtTy(tong)} <span className="text-[13px] font-semibold text-slate-400">tỷ</span>
        </span>
      </div>
      <div className="mb-1.5 flex h-3.5 gap-px overflow-hidden rounded bg-slate-100">
        {tong > 0 &&
          PHAN.map((p) =>
            k[p.key] > 0 ? (
              <div
                key={p.key}
                style={{ flexGrow: k[p.key], flexBasis: 0, background: p.color }}
                title={`${p.label}: ${fmtTy(k[p.key])} tỷ (${fmtPct(k[p.key] / tong)})`}
              />
            ) : null,
          )}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
        {PHAN.map((p) => (
          <span key={p.key} className="flex items-center gap-1 whitespace-nowrap">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} aria-hidden />
            {p.label} <span className="num text-slate-400">{tong ? fmtPct(k[p.key] / tong) : ''}</span>
          </span>
        ))}
      </div>
    </div>
  )
}

/** Thẻ KPI: nhãn và dòng phụ 1 dòng (cắt bớt nếu hẹp, đủ chữ khi rê chuột). */
function StatCard({ label, title, swatch, value, unit, sub, warn }) {
  return (
    <div title={title} className={`min-w-0 rounded-xl border bg-white p-3.5 ${warn ? 'border-red-200' : 'border-slate-200'}`}>
      <div className="mb-1.5 flex min-w-0 items-center gap-1.5 text-[11px] tracking-wide text-slate-400">
        {swatch && <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: swatch }} aria-hidden />}
        <span className="truncate">{label}</span>
      </div>
      <div className={`num whitespace-nowrap text-[20px] font-bold ${warn ? 'text-red-600' : 'text-slate-800'}`}>
        {value} {unit && <span className="text-[12px] font-semibold text-slate-400">{unit}</span>}
      </div>
      {sub && <div className="mt-0.5 truncate text-[11px] text-slate-400">{sub}</div>}
    </div>
  )
}

function Dashboard({ user, onDangXuat }) {
  // inventory-api cũng chặn kiem_tra với role khác admin
  const tabs = useMemo(() => TABS.filter((t) => !t.admin || user.role === 'admin'), [user.role])
  const [snapshots, setSnapshots] = useState([])
  const [thangs, setThangs] = useState([])
  const [cycledate, setCycledate] = useState(null)
  const [khoi, setKhoi] = useState(null)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState(null)
  const [drill, setDrill] = useState(null)
  const [exporting, setExporting] = useState(false)
  // Tab Báo cáo giải trình đăng ký hàm xuất Excel theo đúng phần đang xem
  const xuatGt = useRef(null)
  const [nonce, setNonce] = useState(0)
  // Bộ lọc chung cho mọi tab: BU, nhóm SP (nhóm SP thuộc BU đang chọn)
  const [locBu, setLocBu] = useState('all')
  // Nhóm SP đang lọc: mảng khoá 'bu|nhom_sp' (rỗng = tất cả), chọn được nhiều nhóm, khác BU cũng được
  const [locNhom, setLocNhom] = useState([])
  const nhomSet = useMemo(() => new Set(locNhom), [locNhom])
  const trongNhom = useCallback((bu, nhom) => !locNhom.length || nhomSet.has(`${bu}|${nhom}`), [locNhom, nhomSet])
  // Đúng 1 nhóm SP đang lọc: { bu, nhom } (để drill chi tiết lô theo nhóm), không thì null
  const motNhom = useMemo(() => {
    if (locNhom.length !== 1) return null
    const i = locNhom[0].indexOf('|')
    return { bu: locNhom[0].slice(0, i), nhom: locNhom[0].slice(i + 1) }
  }, [locNhom])
  const [tab, setTab] = useState(() => {
    const t = nho('inv.tab')
    return tabs.some((x) => x.key === t) ? t : tabs[0].key
  })

  useEffect(() => {
    Promise.all([layDanhSachSnapshot(), layDanhSachKhoi(), layDanhSachThang()])
      .then(([s, k, t]) => {
        setSnapshots(s)
        setThangs(t)
        // hiện chỉ có khối Ngoại khoa nên không cần bộ lọc khối
        setKhoi(k[0] || null)
        // mỗi tháng chỉ dùng snapshot mới nhất, ẩn tháng thiếu dữ liệu;
        // mặc định tháng trước nếu tháng hiện tại chưa hết
        const thang = t.map((x) => x.cycledate)
        setCycledate((cur) => (thang.includes(cur) ? cur : kyMacDinh(thang)))
      })
      .catch((e) => setErr(e.message))
  }, [nonce])

  useEffect(() => {
    if (!cycledate || !khoi) return
    setLoading(true)
    setErr(null)
    taiBaoCao(cycledate, khoi, snapshots)
      .then(setData)
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false))
  }, [cycledate, khoi, snapshots])

  // Mô hình đủ mọi BU (không theo bộ lọc)
  const modelDu = useMemo(() => (data ? dungMoHinh(data.rows, data.periods, data.ten) : null), [data])
  // Danh sách BU / nhóm SP cho bộ lọc, theo thứ tự báo cáo
  const dsBu = useMemo(
    () =>
      modelDu
        ? modelDu.bus.map((g) => ({
            bu: g.bu,
            ten: g.ten,
            nhom: g.nhom.map((r) => ({ nhom: r.nhom_sp, ten: r.ten })),
          }))
        : [],
    [modelDu],
  )
  // BU / nhóm SP đang lọc không còn trong tháng mới thì bỏ lọc
  useEffect(() => {
    if (!data) return
    const g = dsBu.find((x) => x.bu === locBu)
    if (locBu !== 'all' && !g) {
      setLocBu('all')
      setLocNhom([])
      return
    }
    const con = locNhom.filter((k) => dsBu.some((b) => (locBu === 'all' || b.bu === locBu) && b.nhom.some((x) => `${b.bu}|${x.nhom}` === k)))
    if (con.length !== locNhom.length) setLocNhom(con)
  }, [data, dsBu, locBu, locNhom])

  const view = useMemo(() => {
    if (!data) return null
    const coLoc = locBu !== 'all' || locNhom.length > 0
    const rows = coLoc ? data.rows.filter((r) => (locBu === 'all' || r.bu === locBu) && trongNhom(r.bu, r.nhom_sp)) : data.rows
    const loc = (ps) => (coLoc ? ps.map((p) => ({ ...p, bang: locBang(p.bang, rows.map((r) => [r.bu, r.nhom_sp]), locNhom.length > 0) })) : ps)
    const periods = loc(data.periods)
    // Tab Xu hướng: tối đa 6 kỳ liên tiếp; bỏ các kỳ đầu chưa có số liệu
    const ps6 = loc(data.periodsXh)
    const dau = ps6.findIndex((p) => p.nguon !== 'Chưa có số liệu')
    const periodsXh = dau < 0 ? [] : ps6.slice(dau)
    const tenNhom = locNhom.map((k) => {
      const i = k.indexOf('|')
      return data.ten.nhom(k.slice(0, i), k.slice(i + 1))
    })
    const tenLoc = coLoc
      ? [locBu !== 'all' && data.ten.bu(locBu), tenNhom.length && (tenNhom.length <= 3 ? tenNhom.join(', ') : `${tenNhom.length} nhóm SP`)]
          .filter(Boolean)
          .join(' · ')
      : ''
    const model = { ...dungMoHinh(rows, periods, data.ten), khoiTen: tenKhoi(khoi) + (tenLoc ? ` · ${tenLoc}` : '') }
    const canhBao = canhBaoTonDong(model.khoi, periods)
    const nhanKy = nhanCacKy(periods, cycledate)
    const modelXh = { ...dungMoHinh(rows, periodsXh, data.ten), khoiTen: model.khoiTen }
    return { model, canhBao, nhanKy, periods, tenLoc, periodsXh, modelXh, nhanKyXh: nhanCacKy(periodsXh, cycledate) }
  }, [data, khoi, cycledate, locBu, locNhom, trongNhom])

  // Drill mức khối khi đang lọc: thu về BU / nhóm SP đang lọc
  const onDrill = useCallback(
    (d) => {
      const x = { ...d }
      if (locBu !== 'all' && !x.bu) {
        x.bu = locBu
        x.buTen = data?.ten.bu(locBu)
      }
      if (motNhom && !x.nhom && (!x.bu || x.bu === motNhom.bu)) {
        x.bu = motNhom.bu
        x.buTen = data?.ten.bu(motNhom.bu)
        x.nhom = motNhom.nhom
        x.nhomTen = data?.ten.nhom(motNhom.bu, motNhom.nhom)
      }
      setDrill(x)
    },
    [locBu, motNhom, data],
  )
  // ←/→ ở tab Báo cáo giải trình: chuyển BU như chuyển slide
  const chuyenBu = useCallback(
    (buoc) => {
      const ds = ['all', ...dsBu.map((g) => g.bu)]
      setLocBu(ds[(ds.indexOf(locBu) + buoc + ds.length) % ds.length])
      setLocNhom([])
    },
    [dsBu, locBu],
  )
  // Đóng drawer chi tiết: tải lại tổng hợp giải trình (có thể vừa ghi giải trình trong drawer)
  const [gtVer, setGtVer] = useState(0)
  const closeDrill = useCallback(() => {
    setDrill(null)
    setGtVer((v) => v + 1)
  }, [])

  // Hệ số tồn kho tiêu chuẩn (dùng chung với app Đặt hàng) và giải trình hệ số tồn kho TB của tháng
  const [std, setStd] = useState(null)
  const [gths, setGths] = useState(() => new Map())
  const [gtsp, setGtsp] = useState(() => new Map())
  // khoá 'bu|nhom_sp' của nhóm đang mở màn giải trình hệ số (lấy lại dòng mới sau mỗi lần lưu)
  const [heSoMo, setHeSoMo] = useState(null)
  useEffect(() => {
    layHeSoTc()
      .then(setStd)
      .catch((e) => console.error(e))
  }, [nonce])
  useEffect(() => {
    if (!cycledate) return
    Promise.all([layGiaiTrinhHeSo(cycledate), layGiaiTrinhHeSoSp(cycledate)])
      .then(([a, b]) => {
        setGths(a)
        setGtsp(b)
      })
      .catch((e) => console.error(e))
  }, [cycledate, nonce])
  // Tiến độ giải trình lô theo BU × nhóm SP: nhóm giải trình hết lô thì hệ số tính là đã giải trình.
  // Tải lại sau khi đóng drawer chi tiết lô (gtVer) vì có thể vừa ghi giải trình.
  const [loGt, setLoGt] = useState(() => new Map())
  // Dòng tổng hợp giải trình (dùng cả cho bảng "Giải trình so với kỳ trước" ở tab Chi tiết giải trình)
  const [gtRows, setGtRows] = useState(null)
  // Giải trình kỳ trước đã thực hiện (kỳ này hết hàng)
  const [daXuLy, setDaXuLy] = useState(null)
  // Chỉ xoá khi đổi kỳ / khối; tải lại sau khi đóng drawer thì giữ số cũ để bảng không nhảy vị trí
  useEffect(() => {
    setGtRows(null)
    setDaXuLy(null)
  }, [cycledate, khoi])
  useEffect(() => {
    if (!cycledate || !khoi) return
    layTongHopGiaiTrinh(cycledate, khoi)
      .then((r) => {
        setLoGt(tienDoLo(r))
        setGtRows(r)
      })
      .catch((e) => console.error(e))
  }, [cycledate, khoi, nonce, gtVer])
  useEffect(() => {
    if (!cycledate || !khoi) return
    layGtDaXuLy(cycledate, khoi)
      .then(setDaXuLy)
      .catch((e) => console.error(e))
  }, [cycledate, khoi, nonce, gtVer])
  // Bấm số ở "Giải trình so với kỳ trước": lọc trạng thái + BU / nhóm SP rồi cuộn tới danh sách bên dưới
  const [moTrangThai, setMoTrangThai] = useState(null)
  const xemBienDong = useCallback((k, b, n) => {
    if (b) setLocBu(b)
    if (b) setLocNhom(n ? [`${b}|${n}`] : [])
    setMoTrangThai({ value: k, lan: Date.now() })
    // Chừa chiều cao header dính trên cùng
    requestAnimationFrame(() => {
      const el = document.getElementById('ds-giai-trinh')
      const cao = document.querySelector('header')?.offsetHeight || 0
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - cao - 12, behavior: 'smooth' })
    })
  }, [])
  const tenGt = useMemo(() => {
    if (!modelDu) return null
    const b = new Map(modelDu.bus.map((g, i) => [g.bu, { ten: g.ten, i }]))
    const n = new Map(modelDu.bus.flatMap((g) => g.nhom.map((r, j) => [`${g.bu}|${r.nhom_sp}`, { ten: r.ten, j }])))
    return {
      bu: (x) => b.get(x)?.ten || x,
      nhom: (x, y) => n.get(`${x}|${y}`)?.ten || y,
      thuTu: (x) => b.get(x)?.i ?? 999,
      thuTuNhom: (x, y) => (b.get(x)?.i ?? 999) * 1000 + (n.get(`${x}|${y}`)?.j ?? 999),
    }
  }, [modelDu])
  const heSoDu = useMemo(() => dongHeSo(modelDu, std, gths, gtsp, loGt), [modelDu, std, gths, gtsp, loGt])
  const heSoTheo = useMemo(() => new Map(heSoDu.map((d) => [`${d.bu}|${d.nhom_sp}`, d])), [heSoDu])
  const heSoLoc = useMemo(
    () => heSoDu.filter((d) => (locBu === 'all' || d.bu === locBu) && trongNhom(d.bu, d.nhom_sp)),
    [heSoDu, locBu, trongNhom],
  )
  const taiLaiGtHeSo = async () => {
    const [a, b] = await Promise.all([layGiaiTrinhHeSo(cycledate), layGiaiTrinhHeSoSp(cycledate)])
    setGths(a)
    setGtsp(b)
  }
  const moHeSo = useCallback((d) => setHeSoMo(d.key), [])
  const heSoDangMo = heSoMo ? heSoTheo.get(heSoMo) : null

  const k = view?.model.khoi
  const cb = view?.canhBao
  const tdNay = cb?.[cb.length - 1]
  const tdTruoc = cb?.[cb.length - 2]
  const info = data?.info
  const tabInfo = tabs.find((t) => t.key === tab)
  const ghiChu = data
    ? [
        ...(info && Number(info.co_warnington) === 0
          ? [`Snapshot ${fmtNgay(cycledate)} chưa có warnington — luân chuyển tính toàn bộ là "dưới 6T", CLC = 0.`]
          : []),
        // Kỳ ước tính từ snapshot không cảnh báo; chỉ báo kỳ chưa có số liệu
        ...data.periods.filter((p) => p.nguon === 'Chưa có số liệu' && !p.boQua).map((p) => `Kỳ ${fmtThang(p.ky)}: ${p.nguon.toLowerCase()}.`),
      ]
    : []

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-3">
          <div className="flex items-center gap-3">
            <img src="favicon.svg" alt="VietMedical" className="h-11 w-11 shrink-0" />
            <div className="leading-tight">
              <div className="text-base font-bold text-slate-900 md:text-lg">BÁO CÁO TỒN KHO</div>
              <div className="mt-0.5 text-xs text-slate-500" title={user.username}>
                {user.ho_ten}
              </div>
            </div>
          </div>
          <div className="flex flex-col items-end gap-2">
            <div className="text-right text-[9px] italic text-slate-400">
              Designed and developed by <span className="font-semibold not-italic text-slate-500">Do Hoang Giang</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setNonce((n) => n + 1)}
                className="flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-blue-700"
              >
                <RefreshCw size={14} />
                Reload
              </button>
              <button
                type="button"
                onClick={onDangXuat}
                title="Đăng xuất"
                className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-[13px] font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50"
              >
                <LogOut size={14} />
                Đăng xuất
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 border-t border-slate-100 px-6 py-2">
          <span className="pl-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Lọc</span>
          <FilterSelect
            label="Tháng cập nhật"
            value={cycledate}
            options={thangs.map((x) => ({ value: x.cycledate, label: x.thang, hint: `số liệu ${fmtNgay(x.cycledate)}` }))}
            onChange={setCycledate}
          />
          {tab !== 'kiem_tra' && (
            <>
              <FilterSelect
                label="BU"
                value={locBu}
                options={[{ value: 'all', label: 'Tất cả' }, ...dsBu.map((g) => ({ value: g.bu, label: g.ten }))]}
                onChange={(v) => {
                  setLocBu(v)
                  setLocNhom([])
                }}
              />
              <FilterMulti
                label="Nhóm SP"
                donVi="nhóm"
                values={locNhom}
                options={dsBu
                  .filter((g) => locBu === 'all' || g.bu === locBu)
                  .flatMap((g) => g.nhom.map((n) => ({ value: `${g.bu}|${n.nhom}`, label: n.ten, group: locBu === 'all' ? g.ten : undefined })))}
                onChange={setLocNhom}
              />
              {(locBu !== 'all' || locNhom.length > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setLocBu('all')
                    setLocNhom([])
                  }}
                  className="text-[12px] font-medium text-blue-600 hover:underline"
                >
                  Bỏ lọc
                </button>
              )}
            </>
          )}
          <button
            type="button"
            disabled={!view || exporting || tab === 'kiem_tra'}
            title={tab === 'kiem_tra' ? 'Không có dữ liệu để xuất ở tab này' : 'Xuất Excel phần đang xem'}
            onClick={async () => {
              setExporting(true)
              try {
                if (tab === 'bao_cao_gt' || tab === 'chi_tiet_gt') await xuatGt.current?.()
                else await xuatExcel({ ...view, cycledate, khoi })
              } finally {
                setExporting(false)
              }
            }}
            className="ml-auto flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-4 py-1.5 text-[13px] font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download size={14} />
            {exporting ? 'Đang xuất…' : 'Xuất Excel'}
          </button>
        </div>

        <Tabs
          tabs={tabs}
          value={tab}
          onChange={(t) => {
            setTab(t)
            nho('inv.tab', t)
          }}
        />
      </header>

      <main className="space-y-4 px-6 py-4">
        {err && <LoadingBlock error={err} />}
        {!view && !err && <LoadingBlock />}
        {view && loading && <RefreshingBar />}

        {view && ghiChu.length > 0 && (
          <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            <div className="space-y-0.5">{ghiChu.map((g) => <div key={g}>{g}</div>)}</div>
          </div>
        )}

        {view && (
          <>
            {tab !== 'kiem_tra' && tab !== 'chi_tiet_gt' && tab !== 'bao_cao_gt' && (
              <div className="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,3fr)]">
                <TongCard k={k} />
                <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                  <StatCard
                    label="Cận date"
                    title="Cận date = HSD 6-12 tháng + HSD dưới 6 tháng"
                    swatch="var(--st-warning)"
                    value={fmtTy(k.hsd_6_12t + k.hsd_duoi_6t)}
                    unit="tỷ"
                    sub={k.tong_kd ? `${fmtPct((k.hsd_6_12t + k.hsd_duoi_6t) / k.tong_kd)} tổng tồn` : null}
                  />
                  <StatCard
                    label="Hàng hết date, hỏng"
                    title="Hàng hết date, hỏng (không gồm chờ hủy, lỗi / KT)"
                    swatch="var(--st-critical)"
                    value={fmtTy(k.het_han)}
                    unit="tỷ"
                    sub={k.tong_kd ? `${fmtPct(k.het_han / k.tong_kd)} tổng tồn` : null}
                    warn={k.tong_kd && k.het_han / k.tong_kd > NGUONG.pct_xau}
                  />
                  <StatCard
                    label="Chậm luân chuyển"
                    title="Chậm luân chuyển (CLC): tồn trên 06T + trên 12T + trên 24T"
                    swatch="var(--st-clc)"
                    value={fmtTy(k.clc)}
                    unit="tỷ"
                    sub={k.tong_kd ? `${fmtPct(k.clc / k.tong_kd)} tổng tồn` : null}
                    warn={k.tong_kd && k.clc / k.tong_kd > NGUONG.pct_clc}
                  />
                  <StatCard
                    label="Tồn đọng / tổng tồn"
                    title="Tồn đọng = hết date + chờ hủy + lỗi / KT + CLC"
                    swatch="var(--st-warning)"
                    value={tdNay?.ton_dong != null && tdNay.tong_kd ? fmtPct(tdNay.ton_dong / tdNay.tong_kd) : '–'}
                    sub={tdTruoc?.ton_dong != null && tdTruoc.tong_kd ? `kỳ trước ${fmtPct(tdTruoc.ton_dong / tdTruoc.tong_kd)}` : 'HH + hủy + lỗi + CLC'}
                  />
                  <StatCard
                    label="Hệ số tồn kho TB"
                    swatch="var(--s1)"
                    value={fmtHs(k.he_so) || '–'}
                    unit="tháng"
                    sub={info ? `${fmtSo(info.so_dong)} dòng snapshot` : null}
                    warn={k.he_so > NGUONG.he_so}
                  />
                </div>
              </div>
            )}

            {tab === 'kiem_tra' ? (
              <DataCheck
                cycledate={cycledate}
                khoi={khoi}
                onDaNap={() => setNonce((n) => n + 1)}
                heSo={heSoDu}
                std={std}
                onDaLuuStd={setStd}
              />
            ) : tab === 'bao_cao_gt' || tab === 'chi_tiet_gt' ? (
              // Cùng vị trí, cùng loại component nên 2 tab dùng chung state (bộ lọc, dữ liệu đã tải)
              <div className="space-y-4">
                {tab === 'chi_tiet_gt' && tenGt && (
                  <BienDongGiaiTrinh rows={gtRows} daXuLy={daXuLy} ten={tenGt} bu={locBu} nhom={nhomSet} onXem={xemBienDong} />
                )}
                <BaoCaoGiaiTrinh
                  phan={tab === 'chi_tiet_gt' ? 'chi_tiet' : 'bao_cao'}
                  cycledate={cycledate}
                  khoi={khoi}
                  model={view.model}
                  bu={locBu}
                  nhom={nhomSet}
                  tenLoc={view.tenLoc}
                  onChuyenBu={chuyenBu}
                  xuatRef={xuatGt}
                  phienBan={gtVer + nonce}
                  onDrill={onDrill}
                  heSo={heSoLoc}
                  onHeSo={moHeSo}
                  moTrangThai={moTrangThai}
                />
              </div>
            ) : tab === 'excel' ? (
              <div className="space-y-4">
                {view.model.bus.map((g) => (
                  <Panel
                    key={g.bu}
                    title={g.ten}
                    subtitle={`Tồn ${fmtTr(g.tong.tong_kd)} triệu VNĐ ~ ${fmtPct(k.tong_kd ? g.tong.tong_kd / k.tong_kd : null)} tổng tồn khối ${tenKhoiCau(khoi)}`}
                    right={
                      <span className="text-[11px] text-slate-400">
                        Đơn vị: triệu VNĐ · bấm ô số để xem chi tiết lô ·{' '}
                        <span className={`${MAU_GIAI_TRINH} font-semibold`}>số phải giải trình</span> ·{' '}
                        <span className="font-semibold text-red-600">hệ số vượt hệ số tiêu chuẩn</span>
                      </span>
                    }
                  >
                    <ReportTable g={g} onDrill={onDrill} heSo={heSoTheo} onHeSo={moHeSo} />
                  </Panel>
                ))}
              </div>
            ) : (
              <Panel
                title={tabInfo.label}
                subtitle={tabInfo.sub}
                right={
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                    <span>Bấm ô số để xem chi tiết lô</span>
                    <span>
                      <span className="text-red-600">▲</span> tồn tăng · <span className="text-emerald-700">▼</span> tồn giảm
                    </span>
                  </div>
                }
              >
                <CompactTable model={view.modelXh} periods={view.periodsXh} tab={tab} onDrill={onDrill} />
              </Panel>
            )}

            {tab === 'so_sanh' && (
              <HeSoTonKho khoiTen={view.model.khoiTen} model={view.modelXh} periods={view.periodsXh} nhanKy={view.nhanKyXh} heSoTc={heSoTheo} onDrill={onDrill} />
            )}
          </>
        )}
      </main>

      {/* drill.ky: snapshot của kỳ cũ (tab Xu hướng), chỉ xem, không giải trình */}
      {drill && <DetailDrawer drill={drill} cycledate={drill.ky || cycledate} khoi={khoi} onClose={closeDrill} />}
      {heSoDangMo && (
        <GiaiTrinhHeSoDrawer
          d={heSoDangMo}
          cycledate={cycledate}
          khoi={khoi}
          chuaHetThang={thangChuaHet(cycledate)}
          onClose={() => setHeSoMo(null)}
          onDaLuu={taiLaiGtHeSo}
        />
      )}
    </div>
  )
}

export default function App() {
  const [user, setUser] = useState(layPhien)
  const [thongBao, setThongBao] = useState('')

  useEffect(
    () =>
      onHetPhien((msg) => {
        setThongBao(msg)
        setUser(null)
      }),
    [],
  )

  if (!user)
    return (
      <Login
        thongBao={thongBao}
        onDangNhap={(u) => {
          setThongBao('')
          setUser(u)
        }}
      />
    )
  return (
    <Dashboard
      user={user}
      onDangXuat={() => {
        dangXuat()
        setUser(null)
      }}
    />
  )
}

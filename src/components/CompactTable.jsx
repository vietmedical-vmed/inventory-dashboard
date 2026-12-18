import { Fragment, useMemo, useState } from 'react'
import { fmtNgay, fmtThang, pct } from '../lib/report'
import { fmtHs, fmtPct, fmtTr } from '../lib/format'
import { ChevronRight, TH } from './ui'

// Ngưỡng tô cảnh báo
export const NGUONG = { he_so: 6, pct_clc: 0.2, pct_xau: 0.03 }

/**
 * Cấu hình cột cho từng tab. Mỗi cột:
 *   val(r)  giá trị;  fmt  tr | pct | hs | vs | spark
 *   drill   mã cột drill-down (null = toàn bộ), bỏ trống = không drill
 *   bar     vẽ thanh dữ liệu trong ô;  share  ghi tỷ trọng/tổng tồn dưới số (dòng BU, khối)
 *   warn(r) tô nền cảnh báo
 */
export function cotTheoTab(tab, periods, tongTon) {
  const p3 = periods[periods.length - 1]
  switch (tab) {
    case 'so_sanh':
      return [
        // kỳ cũ: bấm số mở chi tiết lô theo snapshot của kỳ (snap), chỉ xem
        ...periods.map((p, i) => ({ key: 'ls' + i, label: fmtThang(p.ky), sub: p.nguon === 'Chưa có số liệu' ? 'chưa có' : null, val: (r) => r.lich_su[i], fmt: 'tr', muted: true, drill: p.snap ? null : undefined, snap: p.snap })),
        { key: 'tong_kd', label: 'Kỳ này', val: (r) => r.tong_kd, fmt: 'tr', strong: true, drill: null },
        // tỷ trọng kỳ này trong tổng tồn các nhóm đang xem (theo bộ lọc BU / nhóm SP)
        { key: 'ty_trong', label: '% trong tổng tồn', val: (r) => (tongTon && r.tong_kd != null ? r.tong_kd / tongTon : null), fmt: 'pct' },
        { key: 'xu_huong', label: 'Xu hướng', val: (r) => [...r.lich_su, r.tong_kd], fmt: 'spark' },
        // chênh lệch so kỳ trước liền kề: ▲ 21 (21,3%)
        {
          key: 'vs',
          label: 'vs kỳ trước',
          sub: p3 ? fmtThang(p3.ky) : null,
          val: (r) => (r.ky_truoc == null || r.tong_kd == null ? null : { d: r.tong_kd - r.ky_truoc, p: r.pct_ky_truoc }),
          fmt: 'vs',
        },
      ]
    default:
      return []
  }
}

/**
 * Chia nhóm SP xuống loại hàng rồi chi tiết (tab Xu hướng), dạng cây: các dòng con cộng đúng bằng dòng mẹ.
 * Tổng tồn = Đang sử dụng (HSD trên 12T + cận date) + Hết date, chờ hủy, lỗi / KT.
 * Chậm luân chuyển là một cách chia khác của hàng đang sử dụng: hiện riêng, không cộng vào tổng (khongCong).
 * parts: dòng cộng từ nhiều cột; drill: mã cột chi tiết lô (bỏ trống = không drill).
 */
const PHAN_LOAI = [
  {
    key: 'dang_sd',
    label: 'Đang sử dụng',
    color: 'var(--s1)',
    drill: 'dang_sd',
    con: [
      { key: 'hsd_tren_12t', label: 'HSD trên 12T / không HSD', drill: 'hsd_tren_12t' },
      {
        key: 'can_date',
        label: 'Cận date',
        color: 'var(--st-warning)',
        parts: ['hsd_6_12t', 'hsd_duoi_6t'],
        drill: 'can_date',
        con: [
          { key: 'hsd_6_12t', label: 'HSD 6-12 tháng', drill: 'hsd_6_12t' },
          { key: 'hsd_duoi_6t', label: 'HSD dưới 6 tháng', drill: 'hsd_duoi_6t' },
        ],
      },
    ],
  },
  {
    key: 'xau',
    label: 'Hết date, chờ hủy, lỗi / KT',
    color: 'var(--st-critical)',
    drill: 'xau',
    con: [
      { key: 'het_han', label: 'Hàng hết date, hỏng', drill: 'het_han' },
      { key: 'cho_huy', label: 'Hàng đã duyệt chờ hủy', drill: 'cho_huy' },
      { key: 'loi_kt', label: 'Hàng lỗi / KT', drill: 'loi_kt' },
    ],
  },
  {
    key: 'clc',
    label: 'Chậm luân chuyển',
    ghiChu: 'nằm trong đang sử dụng, không cộng',
    khongCong: true,
    color: 'var(--st-clc)',
    drill: 'clc',
    con: [
      { key: 'clc_tren_24t', label: 'Tồn kho trên 24T', drill: 'clc_tren_24t' },
      { key: 'clc_tren_12t', label: 'Tồn kho trên 12T', drill: 'clc_tren_12t' },
      { key: 'clc_tren_06t', label: 'Tồn kho trên 06T', drill: 'clc_tren_06t' },
    ],
  },
]

const congNull = (vs) => (vs.every((v) => v == null) ? null : vs.reduce((s, v) => s + (v || 0), 0))

/** Dòng của 1 loại / chi tiết dưới nhóm SP: kỳ này từ dòng nhóm r, các kỳ trước từ bảng của kỳ. */
function dongLoai(l, r, periods, bu, nhom) {
  const keys = l.parts || [l.key]
  const cur = congNull(keys.map((k) => r[k]))
  const lich_su = periods.map((p) => congNull(keys.map((k) => p.bang.get(bu, nhom, k))))
  const truoc = lich_su[lich_su.length - 1]
  return { tong_kd: cur, lich_su, ky_truoc: truoc, pct_ky_truoc: pct(cur, truoc) }
}

function Spark({ values }) {
  const pts = values.map((v, i) => [i, v]).filter(([, v]) => v != null)
  if (pts.length < 2) return null
  const W = 72, H = 20, pad = 3
  const ys = pts.map(([, v]) => v)
  const lo = Math.min(...ys), hi = Math.max(...ys)
  const x = (i) => pad + (i / (values.length - 1)) * (W - 2 * pad)
  const y = (v) => (hi === lo ? H / 2 : H - pad - ((v - lo) / (hi - lo)) * (H - 2 * pad))
  const d = pts.map(([i, v], j) => `${j ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const [li, lv] = pts[pts.length - 1]
  return (
    <svg width={W} height={H} className="inline-block align-middle" aria-hidden="true">
      <path d={d} fill="none" stroke="var(--s1)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(li)} cy={y(lv)} r="2.5" fill="var(--s1)" />
    </svg>
  )
}

/** ▲ 21 (21,3%): tăng đỏ, giảm xanh (tồn tăng là xấu). */
function VsKyTruoc({ v }) {
  if (!v || !Number.isFinite(v.d) || Math.abs(v.d) < 0.5) return <span className="text-slate-300">·</span>
  const up = v.d > 0
  return (
    <span className={`font-medium ${up ? 'text-red-600' : 'text-emerald-700'}`}>
      {up ? '▲' : '▼'} {fmtTr(Math.abs(v.d))}
      {v.p != null && Number.isFinite(v.p) && <span className="font-normal"> ({fmtPct(Math.abs(v.p))})</span>}
    </span>
  )
}

function GiaTri({ c, v }) {
  if (c.fmt === 'spark') return <Spark values={v} />
  if (c.fmt === 'vs') return <VsKyTruoc v={v} />
  if (v == null || !Number.isFinite(v)) return <span className="text-slate-300">·</span>
  if (c.fmt === 'pct') return fmtPct(v)
  if (c.fmt === 'hs') return fmtHs(v)
  return Math.abs(v) < 0.5 ? <span className="text-slate-300">·</span> : fmtTr(v)
}

export default function CompactTable({ model, periods, tab, onDrill }) {
  // ẩn cột không có giá trị nào (vd kỳ cũ chỉ có tổng tồn, chưa có tách đang SD/hàng xấu)
  const cols = useMemo(() => {
    const rows = [model.khoi, ...model.bus.flatMap((g) => [g.tong, ...g.nhom])]
    return cotTheoTab(tab, periods, model.khoi.tong_kd).filter((c) => c.fmt === 'spark' || rows.some((r) => c.val(r) != null))
  }, [tab, periods, model])
  const [mo, setMo] = useState(() => new Set())
  // nhóm SP đang mở loại hàng ('bu|nhom') và loại đang mở chi tiết ('bu|nhom|loai')
  const [moNhom, setMoNhom] = useState(() => new Set())
  const lat = (set, k) => {
    const n = new Set(set)
    n.has(k) ? n.delete(k) : n.add(k)
    return n
  }
  const tatCaMo = mo.size === model.bus.length

  // max theo cột, tách mức nhóm và mức BU để thanh dữ liệu so cùng cấp
  const maxes = useMemo(() => {
    const m = { nhom: {}, bu: {} }
    for (const c of cols) {
      if (!c.bar) continue
      m.nhom[c.key] = Math.max(0, ...model.bus.flatMap((g) => g.nhom.map((r) => c.val(r) || 0)))
      m.bu[c.key] = Math.max(0, ...model.bus.map((g) => c.val(g.tong) || 0))
    }
    return m
  }, [cols, model])

  const toggle = (bu) =>
    setMo((s) => {
      const n = new Set(s)
      n.has(bu) ? n.delete(bu) : n.add(bu)
      return n
    })

  // sub: dòng loại / chi tiết dưới nhóm SP: { drill, label }; cột drill toàn bộ (tong_kd) thì drill theo loại
  const o = (r, c, level, bu, nhom, buTen, nhomTen, sub) => {
    const v = c.val(r)
    const cot = c.drill === undefined ? undefined : sub ? sub.drill : c.drill
    const click = onDrill && c.drill !== undefined && cot !== undefined && typeof v === 'number' && Math.abs(v) >= 0.5
    const mx = level === 'khoi' ? 0 : maxes[level]?.[c.key]
    const w = c.bar && mx > 0 && v > 0 ? Math.min(100, (v / mx) * 100) : 0
    const warn = c.warn?.(r)
    // vạch mảnh 3px ở đáy ô, dài theo tỷ lệ với giá trị lớn nhất cùng cấp
    const style = w
      ? {
          backgroundImage: 'linear-gradient(#7aa7fb, #7aa7fb)',
          backgroundRepeat: 'no-repeat',
          backgroundPosition: 'right 12px bottom 4px',
          backgroundSize: `calc((100% - 24px) * ${(w / 100).toFixed(3)}) 3px`,
        }
      : undefined
    return (
      <td
        key={c.key}
        style={style}
        className={`num whitespace-nowrap px-3 py-2 text-right ${c.strong ? 'font-semibold text-slate-900' : ''} ${c.muted ? 'text-slate-500' : ''} ${warn ? 'bg-red-50 font-semibold text-red-700' : ''} ${click ? 'cursor-pointer hover:text-blue-600 hover:underline' : ''}`}
        onClick={
          click
            ? () =>
                onDrill({
                  bu,
                  nhom,
                  buTen,
                  nhomTen,
                  cot,
                  label: [sub ? sub.label : c.snap ? 'Tồn kho' : c.label, c.snap && `kỳ ${c.label} (snapshot ${fmtNgay(c.snap)})`].filter(Boolean).join(' · '),
                  ky: c.snap,
                })
            : undefined
        }
        title={warn ? 'Vượt ngưỡng cảnh báo' : click ? 'Xem chi tiết lô' : undefined}
      >
        <GiaTri c={c} v={v} />
        {c.share && level !== 'nhom' && r.tong_kd > 0 && typeof v === 'number' && Math.abs(v) >= 0.5 && (
          <div className="text-[11px] font-normal text-slate-400">{fmtPct(v / r.tong_kd)}</div>
        )}
      </td>
    )
  }

  // Dòng của 1 nút trong cây loại hàng dưới nhóm SP r (và các con đang mở), thụt theo độ sâu
  const dongCay = (l, sau, kn, r, g) => {
    const kl = `${kn}|${l.key}`
    const coCon = !!l.con?.length
    const moL = coCon && moNhom.has(kl)
    const pl = 56 + sau * 20
    return [
      <tr key={kl} className={`bg-white text-[12px] hover:bg-blue-50/40 ${sau ? 'text-slate-500' : 'text-slate-600'} ${l.khongCong ? 'italic' : ''}`}>
        <td className="sticky left-0 z-[1] bg-white py-1 pr-3" style={{ paddingLeft: coCon ? pl : pl + 17 }}>
          {coCon ? (
            <button className="flex items-center gap-1.5 text-left hover:text-blue-600" onClick={() => setMoNhom((s) => lat(s, kl))} aria-expanded={moL}>
              <ChevronRight size={11} className={`text-slate-400 transition-transform ${moL ? 'rotate-90' : ''}`} />
              {l.color && <span className="h-2 w-2 rounded-sm" style={{ background: l.color }} aria-hidden />}
              {l.label}
              {l.ghiChu && <span className="text-[10px] font-normal text-slate-400">({l.ghiChu})</span>}
            </button>
          ) : (
            l.label
          )}
        </td>
        {cols.map((c) => o(dongLoai(l, r, periods, g.bu, r.nhom_sp), c, 'loai', g.bu, r.nhom_sp, g.ten, r.ten, { drill: l.drill, label: l.label }))}
      </tr>,
      ...(moL ? l.con.flatMap((x) => dongCay(x, sau + 1, kn, r, g)) : []),
    ]
  }

  return (
    <div className="scroll-shadow overflow-x-auto">
      <table className="bang-ke min-w-full text-[13px]">
        <thead className="sticky top-0 z-10">
          <tr className="bg-slate-50 text-left">
            <th className={`${TH} sticky left-0 z-20 min-w-[260px] bg-slate-50 normal-case tracking-normal`}>
              <button className="text-[12px] font-semibold text-blue-600 hover:underline" onClick={() => setMo(tatCaMo ? new Set() : new Set(model.bus.map((g) => g.bu)))}>
                {tatCaMo ? '− Thu gọn tất cả' : '+ Mở tất cả nhóm SP'}
              </button>
            </th>
            {cols.map((c) => (
              <th key={c.key} className={`${TH} text-right align-bottom`}>
                {c.label}
                {c.sub && <div className="font-normal normal-case text-slate-400">{c.sub}</div>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-blue-100 bg-blue-50 font-bold text-slate-900">
            <td className="sticky left-0 z-[1] bg-blue-50 px-3 py-2.5">Khối {model.khoiTen}</td>
            {cols.map((c) => o(model.khoi, c, 'khoi', null, null))}
          </tr>
          {model.bus.map((g) => {
            const open = mo.has(g.bu)
            return (
              <Fragment key={g.bu}>
                <tr className="border-t border-slate-100 bg-white font-semibold text-slate-800 hover:bg-blue-50/40">
                  <td className="sticky left-0 z-[1] bg-white px-3 py-2">
                    <button className="flex items-center gap-2 hover:text-blue-600" onClick={() => toggle(g.bu)} aria-expanded={open}>
                      <ChevronRight size={14} className={`text-slate-400 transition-transform ${open ? 'rotate-90' : ''}`} />
                      {g.ten}
                      <span className="text-[11px] font-normal text-slate-400">{g.nhom.length} nhóm</span>
                    </button>
                  </td>
                  {cols.map((c) => o(g.tong, c, 'bu', g.bu, null, g.ten))}
                </tr>
                {open &&
                  g.nhom.map((r, i) => {
                    const kn = `${g.bu}|${r.nhom_sp}`
                    const moN = moNhom.has(kn)
                    return (
                      <Fragment key={r.nhom_sp}>
                        <tr className={`text-slate-700 hover:bg-blue-50/40 ${i % 2 ? 'bg-slate-50/50' : 'bg-white'}`}>
                          <td className={`sticky left-0 z-[1] py-1.5 pl-8 pr-3 text-slate-600 ${i % 2 ? 'bg-[#f8f9fa]' : 'bg-white'}`}>
                            <button className="flex items-center gap-1.5 text-left hover:text-blue-600" onClick={() => setMoNhom((s) => lat(s, kn))} aria-expanded={moN}>
                              <ChevronRight size={12} className={`text-slate-400 transition-transform ${moN ? 'rotate-90' : ''}`} />
                              {r.ten}
                            </button>
                          </td>
                          {cols.map((c) => o(r, c, 'nhom', g.bu, r.nhom_sp, g.ten, r.ten))}
                        </tr>
                        {moN && PHAN_LOAI.flatMap((l) => dongCay(l, 0, kn, r, g))}
                      </Fragment>
                    )
                  })}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

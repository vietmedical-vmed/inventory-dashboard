import { useEffect, useRef, useState } from 'react'
import StackedBars from './StackedBars'
import { NGUONG } from './CompactTable'
import { AlertTriangle, Panel, TH } from './ui'
import { fmtNgay, pct } from '../lib/report'
import { fmtHs, fmtPct, fmtTr } from '../lib/format'

const td = 'num whitespace-nowrap px-3 py-1.5 text-right'
const BU_COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)']

function Delta({ v, tr }) {
  if (v == null || !Number.isFinite(v) || Math.abs(v) < (tr ? 0.5 : 0.0005)) return <span className="text-slate-300">·</span>
  return (
    <span className={`font-medium ${v > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
      {v > 0 ? '▲' : '▼'} {tr ? fmtTr(Math.abs(v)) : fmtPct(Math.abs(v))}
    </span>
  )
}

function Bang({ head, children }) {
  return (
    <div className="scroll-shadow overflow-x-auto border-t border-slate-100">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr className="bg-slate-50">
            {head.map((h, i) => (
              <th key={i} className={`${TH} ${i ? 'text-right' : 'text-left'}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

export function CanhBaoTonDong({ khoiTen, cot, nhanKy }) {
  const dong = [
    { key: 'tong_kd', label: 'Tổng tồn kho (hàng đang KD)', dam: true },
    { key: 'het_han', label: 'Hàng hết date, hỏng', color: 'var(--st-critical)' },
    { key: 'cho_huy', label: 'Hàng đã duyệt chờ hủy', color: 'var(--st-serious)' },
    { key: 'loi_kt', label: 'Hàng lỗi / KT', color: 'var(--st-warning)' },
    { key: 'clc', label: 'Chậm luân chuyển (CLC)', color: 'var(--st-clc)' },
    { key: 'ton_dong', label: 'Tổng tồn đọng', dam: true },
  ]
  const series = dong
    .filter((d) => d.color)
    .map((d) => ({ key: d.key, label: d.label, color: d.color, values: cot.map((c) => c[d.key]) }))

  return (
    <Panel title="Cảnh báo tồn đọng" subtitle={`Khối ${khoiTen} · xu hướng 4 kỳ · triệu VNĐ · % là tỷ trọng trên tổng tồn`}>
      <div className="px-4 pb-2 pt-3">
        <StackedBars categories={nhanKy} series={series} height={220} />
      </div>
      <Bang head={['Chỉ tiêu', ...nhanKy, 'Δ kỳ trước']}>
        {dong.map((d, i) => {
          const last = cot[cot.length - 1][d.key]
          const prev = cot[cot.length - 2]?.[d.key]
          return (
            <tr key={d.key} className={`${d.dam ? 'font-semibold text-slate-900' : 'text-slate-700'} ${i % 2 ? 'bg-slate-50/50' : 'bg-white'} hover:bg-blue-50/40`}>
              <td className="whitespace-nowrap px-3 py-1.5">
                <span className="flex items-center gap-1.5">
                  {d.color && <span className="h-2.5 w-2.5 rounded-sm" style={{ background: d.color }} aria-hidden />}
                  {d.label}
                </span>
              </td>
              {cot.map((c, j) => (
                <td key={j} className={td}>
                  {fmtTr(c[d.key])}
                  {d.key !== 'tong_kd' && c[d.key] != null && c.tong_kd ? (
                    <div className="text-[11px] font-normal text-slate-400">{fmtPct(c[d.key] / c.tong_kd)}</div>
                  ) : null}
                </td>
              ))}
              <td className={td}>{last != null && prev != null ? <Delta v={last - prev} tr /> : ''}</td>
            </tr>
          )
        })}
      </Bang>
    </Panel>
  )
}

export function XuHuongBu({ khoiTen, model, periods, nhanKy }) {
  const dong = model.bus.map((g) => ({
    bu: g.bu,
    ten: g.ten,
    values: [...periods.map((p) => p.bang.get(g.bu, '', 'tong_kd')), g.tong.tong_kd],
  }))
  const tong = [...periods.map((p) => p.bang.get('', '', 'tong_kd')), model.khoi.tong_kd]
  const series = dong.map((d, i) => ({ key: d.bu, label: d.ten, color: BU_COLORS[i] || 'var(--muted)', values: d.values }))

  return (
    <Panel title="Xu hướng tồn kho theo BU" subtitle={`Khối ${khoiTen} · hàng đang KD · triệu VNĐ`}>
      <div className="px-4 pb-2 pt-3">
        <StackedBars categories={nhanKy} series={series} height={220} />
      </div>
      <Bang head={['BU', ...nhanKy]}>
        {dong.map((d, i) => (
          <tr key={d.bu} className={`text-slate-700 ${i % 2 ? 'bg-slate-50/50' : 'bg-white'} hover:bg-blue-50/40`}>
            <td className="whitespace-nowrap px-3 py-1.5">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: BU_COLORS[i] }} aria-hidden />
                {d.ten}
              </span>
            </td>
            {d.values.map((v, j) => <td key={j} className={td}>{fmtTr(v)}</td>)}
          </tr>
        ))}
        <tr className="border-t border-blue-100 bg-blue-50 font-bold text-slate-900">
          <td className="whitespace-nowrap px-3 py-1.5">Tổng khối</td>
          {tong.map((v, j) => <td key={j} className={td}>{fmtTr(v)}</td>)}
        </tr>
        <tr className="bg-white text-slate-600">
          <td className="whitespace-nowrap px-3 py-1.5">So tháng trước</td>
          {tong.map((v, j) => (
            <td key={j} className={td}>
              {j ? (
                <>
                  <Delta v={v != null && tong[j - 1] != null ? v - tong[j - 1] : null} tr />
                  <div className="text-[11px]"><Delta v={pct(v, tong[j - 1])} /></div>
                </>
              ) : (
                ''
              )}
            </td>
          ))}
        </tr>
      </Bang>
    </Panel>
  )
}

const heSo = (dangSd, gv) => (dangSd != null && gv ? dangSd / gv : null)

/** Hệ số tồn kho TB (tồn đang SD / GV bán TB) của 1 dòng qua các kỳ: các kỳ trước + kỳ này. */
const chuoiHeSo = (periods, bu, nhom, cur) => [
  ...periods.map((p) => heSo(p.bang.get(bu, nhom, 'dang_sd'), p.bang.get(bu, nhom, 'gv_ban_tb'))),
  cur.he_so ?? null,
]

/** dd/mm/yyyy -> mm/yy cho trục của biểu đồ nhỏ */
const nhanNgan = (s) => `${s.slice(3, 5)}/${s.slice(8, 10)}`

/** Đường hệ số của 1 nhóm SP (SVG thuần), trục y dùng chung để so giữa các nhóm. */
function DuongHeSo({ values, nhanKy, yMax, color, chiTiet }) {
  const box = useRef(null)
  const [W, setW] = useState(200)
  const [hover, setHover] = useState(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(140, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const H = 84
  const pad = { l: 6, r: 6, t: 8, b: 18 }
  const band = (W - pad.l - pad.r) / values.length
  const x = (i) => pad.l + band * (i + 0.5)
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - Math.min(v, yMax) / yMax)
  // nối các điểm liền nhau có số; kỳ thiếu số thì đứt đoạn
  const doan = []
  values.forEach((v, i) => {
    if (v == null) return
    if (i && values[i - 1] != null) doan[doan.length - 1].push(i)
    else doan.push([i])
  })

  return (
    <div ref={box} className="relative">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block" role="img" aria-label={values.map((v, i) => `${nhanKy[i]}: ${fmtHs(v) || 'chưa có'}`).join(', ')}>
        <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} stroke="var(--axis)" strokeWidth="1" />
        <line x1={pad.l} x2={W - pad.r} y1={y(NGUONG.he_so)} y2={y(NGUONG.he_so)} stroke="var(--muted)" strokeWidth="1" strokeDasharray="3 3" />
        <text x={pad.l} y={y(NGUONG.he_so) - 3} fontSize="9" fill="var(--muted)">ngưỡng {NGUONG.he_so}</text>
        {doan.map((d) => (
          <polyline key={d[0]} points={d.map((i) => `${x(i)},${y(values[i])}`).join(' ')} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {values.map((v, i) => (
          <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <rect x={pad.l + band * i} y={0} width={band} height={H} fill="transparent" />
            {v != null && (
              <circle
                cx={x(i)}
                cy={y(v)}
                r={hover === i ? 5 : 4}
                fill={v > NGUONG.he_so ? 'var(--st-critical)' : color}
                stroke="var(--surface)"
                strokeWidth="2"
              />
            )}
            <text x={x(i)} y={H - 4} textAnchor="middle" fontSize="9.5" fill="var(--ink-2)" className="num">{nhanNgan(nhanKy[i])}</text>
          </g>
        ))}
      </svg>
      {hover != null && (
        <div
          className="pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs shadow-lg"
          style={{ left: `${(x(hover) / W) * 100}%`, transform: 'translateX(-50%)' }}
        >
          <div className="font-semibold">{nhanKy[hover]}</div>
          <div className="flex justify-between gap-3">
            <span className="text-ink2">Hệ số</span>
            <span className="num font-semibold">{fmtHs(values[hover]) || 'chưa có'}</span>
          </div>
          {chiTiet[hover].dangSd != null && (
            <div className="flex justify-between gap-3">
              <span className="text-ink2">Tồn đang SD</span>
              <span className="num">{fmtTr(chiTiet[hover].dangSd)}</span>
            </div>
          )}
          <div className="flex justify-between gap-3">
            <span className="text-ink2">GV bán TB</span>
            <span className="num">{chiTiet[hover].gv != null ? fmtTr(chiTiet[hover].gv) : 'chưa có'}</span>
          </div>
        </div>
      )}
    </div>
  )
}

function OHeSo({ v, dam }) {
  const vuot = v != null && v > NGUONG.he_so
  return (
    <td className={`${td} ${dam ? 'font-semibold' : ''} ${vuot ? 'bg-red-50 font-semibold text-red-700' : ''}`} title={vuot ? `Vượt ngưỡng ${NGUONG.he_so}` : undefined}>
      {v == null ? <span className="text-slate-300">–</span> : fmtHs(v)}
    </td>
  )
}

export function HeSoTonKho({ khoiTen, model, periods, nhanKy }) {
  const bus = model.bus.map((g, i) => {
    const color = BU_COLORS[i] || 'var(--muted)'
    const nhom = g.nhom.map((r) => ({
      key: r.nhom_sp,
      ten: r.ten,
      values: chuoiHeSo(periods, g.bu, r.nhom_sp, r),
      chiTiet: [
        ...periods.map((p) => ({ dangSd: p.bang.get(g.bu, r.nhom_sp, 'dang_sd'), gv: p.bang.get(g.bu, r.nhom_sp, 'gv_ban_tb') })),
        { dangSd: r.dang_sd, gv: r.gv_ban_tb },
      ],
    }))
    return { bu: g.bu, ten: g.ten, color, nhom, tong: chuoiHeSo(periods, g.bu, '', g.tong) }
  })
  const khoi = chuoiHeSo(periods, '', '', model.khoi)
  const tatCa = bus.flatMap((b) => b.nhom.flatMap((n) => n.values)).filter((v) => v != null)
  const yMax = Math.ceil(Math.max(NGUONG.he_so * 1.25, ...tatCa) / 2) * 2
  const delta = (vs) => {
    const a = vs[vs.length - 1]
    const b = vs[vs.length - 2]
    return a != null && b != null ? a - b : null
  }
  const DeltaHs = ({ v }) =>
    v == null || Math.abs(v) < 0.005 ? (
      <span className="text-slate-300">·</span>
    ) : (
      <span className={`font-medium ${v > 0 ? 'text-red-600' : 'text-emerald-700'}`}>{v > 0 ? '▲' : '▼'} {fmtHs(Math.abs(v))}</span>
    )

  return (
    <Panel
      className="xl:col-span-2"
      title="Hệ số tồn kho TB theo nhóm SP"
      subtitle={`Khối ${khoiTen} · tồn đang SD / GV bán TB tháng · xu hướng 4 kỳ · cùng trục 0–${yMax} để so giữa các nhóm`}
    >
      <div className="space-y-3 px-4 pb-3 pt-3">
        {bus.map((b) => (
          <div key={b.bu}>
            <div className="mb-1.5 flex items-center gap-2 text-xs">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: b.color }} aria-hidden />
              <span className="font-semibold text-slate-800">BU {b.ten}</span>
              <span className="text-slate-500">
                tổng BU <span className="num font-medium text-slate-700">{fmtHs(b.tong[b.tong.length - 1]) || '–'}</span>
              </span>
            </div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-2">
              {b.nhom.map((n) => {
                const cuoi = n.values[n.values.length - 1]
                const vuot = cuoi != null && cuoi > NGUONG.he_so
                return (
                  <div key={n.key} className="rounded-md border border-slate-100 bg-white px-2.5 pb-1 pt-2">
                    <div className="flex items-start justify-between gap-2">
                      <span className="line-clamp-2 text-[12px] leading-tight text-slate-600" title={n.ten}>{n.ten}</span>
                      <span className="shrink-0 text-right">
                        <span className={`num flex items-center justify-end gap-1 text-sm font-semibold ${vuot ? 'text-red-700' : 'text-slate-900'}`}>
                          {vuot && (
                            <>
                              <AlertTriangle size={13} />
                              <span className="sr-only">Vượt ngưỡng {NGUONG.he_so}:</span>
                            </>
                          )}
                          {fmtHs(cuoi) || '–'}
                        </span>
                        <span className="block text-[11px]"><DeltaHs v={delta(n.values)} /></span>
                      </span>
                    </div>
                    <DuongHeSo values={n.values} nhanKy={nhanKy} yMax={yMax} color={b.color} chiTiet={n.chiTiet} />
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>
      <Bang head={['Nhóm SP', ...nhanKy, 'Δ kỳ trước']}>
        {bus.map((b) => [
          ...b.nhom.map((n, i) => (
            <tr key={`${b.bu}|${n.key}`} className={`text-slate-700 ${i % 2 ? 'bg-slate-50/50' : 'bg-white'} hover:bg-blue-50/40`}>
              <td className="whitespace-nowrap px-3 py-1.5 pl-6">{n.ten}</td>
              {n.values.map((v, j) => <OHeSo key={j} v={v} />)}
              <td className={td}><DeltaHs v={delta(n.values)} /></td>
            </tr>
          )),
          <tr key={`${b.bu}|tong`} className="border-t border-slate-100 bg-slate-50 text-slate-900">
            <td className="whitespace-nowrap px-3 py-1.5 font-semibold">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: b.color }} aria-hidden />
                Tổng BU {b.ten}
              </span>
            </td>
            {b.tong.map((v, j) => <OHeSo key={j} v={v} dam />)}
            <td className={td}><DeltaHs v={delta(b.tong)} /></td>
          </tr>,
        ])}
        <tr className="border-t border-blue-100 bg-blue-50 font-bold text-slate-900">
          <td className="whitespace-nowrap px-3 py-1.5">Tổng khối</td>
          {khoi.map((v, j) => <OHeSo key={j} v={v} dam />)}
          <td className={td}><DeltaHs v={delta(khoi)} /></td>
        </tr>
      </Bang>
      <p className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400">
        Kỳ trước dùng GV bán TB bản gần nhất trước ngày kỳ đó; kỳ chưa có GV bán TB thì để trống. Điểm đỏ / ô đỏ: vượt ngưỡng {NGUONG.he_so}.
      </p>
    </Panel>
  )
}

export const nhanCacKy = (periods, cycledate) => [...periods.map((p) => fmtNgay(p.ky)), fmtNgay(cycledate)]

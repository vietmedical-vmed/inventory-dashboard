import { Fragment, useState } from 'react'
import { NGUONG } from './CompactTable'
import { ChevronRight, Panel, TH } from './ui'
import { fmtNgay, fmtThang } from '../lib/report'
import { fmtHs, fmtTr } from '../lib/format'

// Tab Xu hướng tồn kho: bảng nhiệt hệ số tồn kho TB (tồn đang SD / GV bán TB tháng), nhóm SP × kỳ.
// Ô tô màu theo hệ số so với hệ số tiêu chuẩn của nhóm (nhóm chưa có tiêu chuẩn so ngưỡng chung NGUONG.he_so).
// Nhìn ngang thấy xu hướng của nhóm, nhìn dọc so các nhóm trong một kỳ.

const heSo = (dangSd, gv) => (dangSd != null && gv ? dangSd / gv : null)

/** Hệ số tồn kho TB của 1 dòng qua các kỳ: các kỳ trước + kỳ này. */
const chuoiHeSo = (periods, bu, nhom, cur) => [
  ...periods.map((p) => heSo(p.bang.get(bu, nhom, 'dang_sd'), p.bang.get(bu, nhom, 'gv_ban_tb'))),
  cur.he_so ?? null,
]
const chuoiChiTiet = (periods, bu, nhom, cur) => [
  ...periods.map((p) => ({ dangSd: p.bang.get(bu, nhom, 'dang_sd'), gv: p.bang.get(bu, nhom, 'gv_ban_tb') })),
  { dangSd: cur.dang_sd, gv: cur.gv_ban_tb },
]

const cuoi = (vs) => vs[vs.length - 1]
const chenh = (vs) => {
  const a = vs[vs.length - 1]
  const b = vs[vs.length - 2]
  return a != null && b != null ? a - b : null
}

// Mức màu theo tỷ lệ hệ số / tiêu chuẩn (màu trạng thái, luôn kèm số trong ô)
const MUC = [
  { key: 'tot', label: '≤ 80% tiêu chuẩn', toi: 0.8, bg: '#e8f5e9', fg: '#1b5e20' },
  { key: 'gan', label: '80–100%', toi: 1, bg: '#fff4e0', fg: '#8a5300' },
  { key: 'vuot', label: 'vượt ≤ 1,5 lần', toi: 1.5, bg: '#fdecee', fg: '#b3132f' },
  { key: 'cao', label: 'vượt > 1,5 lần', toi: Infinity, bg: '#f6c3cb', fg: '#8c0f25' },
]
const mucCua = (v, tc) => (v == null || !tc ? null : MUC.find((m) => v / tc <= m.toi))

/** ▲ 0,35: hệ số tăng đỏ, giảm xanh. */
function DeltaHs({ v }) {
  if (v == null || Math.abs(v) < 0.005) return <span className="text-slate-300">·</span>
  return <span className={`font-medium ${v > 0 ? 'text-red-600' : 'text-emerald-700'}`}>{v > 0 ? '▲' : '▼'} {fmtHs(Math.abs(v))}</span>
}

/**
 * heSoTc: Map 'bu|nhom_sp' -> { he_so_tc } (dongHeSo trong HeSoTieuChuan); nhóm không có thì dùng NGUONG.he_so.
 */
export function HeSoTonKho({ khoiTen, model, periods, nhanKy, heSoTc, onDrill }) {
  const [dong, setDong] = useState(() => new Set())
  const bus = model.bus.map((g) => {
    const nhom = g.nhom
      .map((r) => {
        const tcRieng = heSoTc?.get(`${g.bu}|${r.nhom_sp}`)?.he_so_tc ?? null
        return {
          key: r.nhom_sp,
          ten: r.ten,
          values: chuoiHeSo(periods, g.bu, r.nhom_sp, r),
          chiTiet: chuoiChiTiet(periods, g.bu, r.nhom_sp, r),
          tc: tcRieng ?? NGUONG.he_so,
          coTc: tcRieng != null,
        }
      })
      .sort((a, b) => (cuoi(b.values) ?? -1) - (cuoi(a.values) ?? -1))
    return {
      bu: g.bu,
      ten: g.ten,
      nhom,
      values: chuoiHeSo(periods, g.bu, '', g.tong),
      chiTiet: chuoiChiTiet(periods, g.bu, '', g.tong),
      soVuot: nhom.filter((n) => cuoi(n.values) != null && cuoi(n.values) > n.tc + 1e-9).length,
    }
  })
  const khoi = chuoiHeSo(periods, '', '', model.khoi)
  const khoiCt = chuoiChiTiet(periods, '', '', model.khoi)
  const tongVuot = bus.reduce((s, b) => s + b.soVuot, 0)
  const nKy = nhanKy.length
  const lat = (bu) =>
    setDong((s) => {
      const n = new Set(s)
      n.has(bu) ? n.delete(bu) : n.add(bu)
      return n
    })

  // Ô hệ số của 1 kỳ; tc = null (dòng BU / khối): không tô màu.
  // d: { bu, nhom, buTen, nhomTen } để bấm mở chi tiết lô đang sử dụng của kỳ (kỳ cũ theo snapshot của kỳ, chỉ xem)
  const oKy = (ten, v, ct, i, tc, dam, d) => {
    const m = mucCua(v, tc)
    const nay = i === nKy - 1
    const snap = nay ? undefined : periods[i]?.snap
    const bam = onDrill && v != null && (nay || snap)
    return (
      <td
        key={i}
        onClick={
          bam
            ? () =>
                onDrill({
                  ...d,
                  cot: 'dang_sd',
                  label: ['Hàng đang sử dụng (tử số hệ số)', snap && `kỳ ${nhanKy[i]} (snapshot ${fmtNgay(snap)})`].filter(Boolean).join(' · '),
                  ky: snap,
                })
            : undefined
        }
        className={`num whitespace-nowrap px-2 py-1 text-center ${dam ? 'font-semibold' : ''} ${nay ? 'border-x-2 border-slate-300' : ''} ${bam ? 'cursor-pointer hover:underline' : ''}`}
        title={[
          `${ten} · ${nhanKy[i]}`,
          `Hệ số: ${fmtHs(v) || 'chưa có'}${tc ? ` (tiêu chuẩn ${fmtHs(tc)})` : ''}`,
          `Tồn đang SD: ${fmtTr(ct?.dangSd) || '–'} tr · GV bán TB: ${fmtTr(ct?.gv) || 'chưa có'} tr`,
        ].join('\n')}
      >
        {v == null ? (
          <span className="text-slate-300">–</span>
        ) : (
          <span
            className={`inline-block min-w-[56px] rounded px-1.5 py-0.5 ${m?.key === 'cao' ? 'font-semibold' : ''}`}
            style={m ? { background: m.bg, color: m.fg } : undefined}
          >
            {fmtHs(v)}
          </span>
        )}
      </td>
    )
  }

  return (
    <Panel
      title="Hệ số tồn kho TB theo nhóm SP"
      subtitle={`Khối ${khoiTen} · tồn đang SD / GV bán TB tháng · ${nKy} kỳ · kỳ này ${tongVuot} nhóm vượt hệ số tiêu chuẩn · rê chuột vào ô để xem tồn và GV bán, bấm ô để xem lô`}
      right={
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
          {MUC.map((m) => (
            <span key={m.key} className="flex items-center gap-1">
              <span className="h-3 w-4 rounded-sm" style={{ background: m.bg, boxShadow: `inset 0 0 0 1px ${m.fg}33` }} aria-hidden />
              {m.label}
            </span>
          ))}
        </div>
      }
    >
      <div className="scroll-shadow overflow-x-auto">
        <table className="bang-ke w-full border-collapse text-[13px]">
          <thead>
            <tr className="bg-slate-50">
              <th className={`${TH} text-left`}>Nhóm SP</th>
              <th className={`${TH} whitespace-nowrap text-right`}>Tiêu chuẩn</th>
              {nhanKy.map((k, i) => (
                <th
                  key={k}
                  className={`${TH} whitespace-nowrap text-center ${i === nKy - 1 ? 'border-x-2 border-t-2 border-slate-300 text-slate-800' : ''}`}
                >
                  {i === nKy - 1 ? 'Kỳ này' : k.slice(0, 7)}
                  {i === nKy - 1 && <div className="font-normal normal-case text-slate-400">{k}</div>}
                </th>
              ))}
              <th className={`${TH} whitespace-nowrap text-right`}>vs kỳ trước</th>
            </tr>
          </thead>
          <tbody>
            {bus.map((b) => {
              const mo = !dong.has(b.bu)
              return (
                <Fragment key={b.bu}>
                  <tr className="border-t border-slate-200 bg-slate-50/70 text-slate-800">
                    <td className="whitespace-nowrap px-3 py-1.5 font-semibold">
                      <button type="button" className="flex items-center gap-1.5 hover:text-blue-600" onClick={() => lat(b.bu)} aria-expanded={mo}>
                        <ChevronRight size={13} className={`text-slate-400 transition-transform ${mo ? 'rotate-90' : ''}`} />
                        BU {b.ten}
                        {b.soVuot > 0 && <span className="rounded bg-red-50 px-1.5 text-[11px] font-medium text-red-700">{b.soVuot} vượt</span>}
                      </button>
                    </td>
                    <td />
                    {b.values.map((v, i) => oKy(`BU ${b.ten}`, v, b.chiTiet[i], i, null, true, { bu: b.bu, buTen: b.ten }))}
                    <td className="num whitespace-nowrap px-3 py-1.5 text-right">
                      <DeltaHs v={chenh(b.values)} />
                    </td>
                  </tr>
                  {mo &&
                    b.nhom.map((n) => (
                      <tr key={n.key} className="border-t border-slate-100 text-slate-700 hover:bg-blue-50/40">
                        <td className="py-1 pl-9 pr-3">{n.ten}</td>
                        <td className="num whitespace-nowrap px-3 py-1 text-right text-slate-500">
                          {n.coTc ? fmtHs(n.tc) : <span className="text-slate-300" title={`Chưa có tiêu chuẩn, so ngưỡng chung ${NGUONG.he_so}`}>({NGUONG.he_so})</span>}
                        </td>
                        {n.values.map((v, i) => oKy(n.ten, v, n.chiTiet[i], i, n.tc, false, { bu: b.bu, buTen: b.ten, nhom: n.key, nhomTen: n.ten }))}
                        <td className="num whitespace-nowrap px-3 py-1 text-right">
                          <DeltaHs v={chenh(n.values)} />
                        </td>
                      </tr>
                    ))}
                </Fragment>
              )
            })}
            <tr className="border-t border-blue-100 bg-blue-50 font-bold text-slate-900">
              <td className="whitespace-nowrap px-3 py-1.5">Tổng khối</td>
              <td />
              {khoi.map((v, i) => oKy('Tổng khối', v, khoiCt[i], i, null, true, {}))}
              <td className="num whitespace-nowrap px-3 py-1.5 text-right">
                <DeltaHs v={chenh(khoi)} />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400">
        Hệ số tiêu chuẩn = số tháng đặt + safety stock (cấu hình chung với app Đặt hàng); nhóm chưa có tiêu chuẩn so ngưỡng chung {NGUONG.he_so}.
        Trong mỗi BU, nhóm xếp theo hệ số kỳ này giảm dần. Kỳ trước dùng GV bán TB bản gần nhất trước ngày kỳ đó; kỳ chưa có GV bán TB thì để trống.
      </p>
    </Panel>
  )
}

export const nhanCacKy = (periods, cycledate) => [...periods.map((p) => fmtThang(p.ky)), fmtThang(cycledate)]

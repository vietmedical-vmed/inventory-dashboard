import { COT_CLC, COT_HSD, COT_XAU, LOAI_GIAI_TRINH } from '../lib/report'
import { fmtHs, fmtPct, fmtTr } from '../lib/format'
import { AlertTriangle, Check } from './ui'

// Cột giá trị kỳ này (có drill-down), theo thứ tự trong file Excel
const COT_SO = [
  ...COT_HSD,
  { key: 'dang_sd', label: 'Tổng GT hàng đang sử dụng', tong: true },
  ...COT_XAU,
  { key: 'tong_kd', label: 'Tổng tồn kho - Hàng đang KD', tong: true },
  ...COT_CLC,
  { key: 'clc', label: 'Tổng giá trị CLC', tong: true },
]
// Cột sau phần giá trị: GV bán TB, hệ số tồn kho
const SO_COT_SAU = 2

// Cột tô màu riêng: hàng hết date và CLC màu đỏ, hệ số tồn kho màu tím
const MAU = {
  het_han: { th: '!bg-red-600', td: 'text-red-700' },
  clc: { th: '!bg-red-600', td: 'text-red-700' },
  he_so: { th: '!bg-violet-600', td: 'text-violet-700' },
}

// Số thuộc nhóm phải giải trình (HSD 6-12T, dưới 6T, hết date, CLC trên 24T, trên 12T): chữ màu cam
export const MAU_GIAI_TRINH = 'text-orange-600'

const th = 'border border-white/30 px-2 py-1.5 font-semibold text-white text-[11px] leading-tight align-middle'
const tdl = 'border border-slate-200 px-3 py-1.5 whitespace-nowrap text-left'
const td = 'border border-slate-200 px-2 py-1.5 text-right num whitespace-nowrap'

const fmtThang = (v) => fmtHs(v).replace(/,00$/, '')

/**
 * Ô hệ số tồn kho của nhóm SP: đỏ khi vượt hệ số tiêu chuẩn (phải giải trình), bấm để giải trình.
 * Nhóm chưa ánh xạ sang app Đặt hàng không có hệ số tiêu chuẩn: ô thường, không giải trình.
 */
function OHeSo({ r, hs, onHeSo }) {
  if (!hs || hs.he_so_tc == null) return <td className={`${td} ${MAU.he_so.td}`}>{fmtHs(r.he_so)}</td>
  const click = onHeSo && r.he_so != null
  const title = hs.vuot
    ? `Hệ số ${fmtHs(r.he_so)} > hệ số tiêu chuẩn ${fmtThang(hs.he_so_tc)} · ${hs.coGt ? 'đã giải trình' : 'phải giải trình'}`
    : `Hệ số tiêu chuẩn ${fmtThang(hs.he_so_tc)}${hs.coGt ? ' · đã giải trình' : ''}`
  return (
    <td
      className={`${td} ${hs.vuot ? (hs.coGt ? 'font-semibold text-red-600' : 'bg-red-50 font-semibold text-red-600') : MAU.he_so.td} ${click ? 'cursor-pointer hover:underline' : ''}`}
      onClick={click ? () => onHeSo(hs) : undefined}
      title={click ? `${title} · bấm để giải trình` : undefined}
    >
      <span className="inline-flex items-center gap-1">
        {hs.vuot && !hs.coGt && <AlertTriangle size={11} />}
        {hs.coGt && <Check size={11} className="text-emerald-600" />}
        {fmtHs(r.he_so)}
      </span>
    </td>
  )
}

function DongSo({ r, drill, onDrill, hs, onHeSo }) {
  return (
    <>
      {COT_SO.map((c) => {
        const v = r[c.key]
        const click = onDrill && Math.abs(v) >= 0.5
        const gt = LOAI_GIAI_TRINH.has(c.key) && Math.abs(v) >= 0.5
        return (
          <td
            key={c.key}
            className={`${td} ${c.tong ? 'bg-slate-50 font-semibold' : ''} ${gt ? MAU_GIAI_TRINH : MAU[c.key]?.td ?? ''} ${click ? 'cursor-pointer hover:text-blue-600 hover:underline' : ''}`}
            onClick={click ? () => onDrill({ ...drill, cot: c.key === 'tong_kd' ? null : c.key, label: c.label }) : undefined}
            title={click ? (gt ? 'Phải giải trình · xem chi tiết lô' : 'Xem chi tiết lô') : undefined}
          >
            {fmtTr(v)}
          </td>
        )
      })}
      <td className={td}>{fmtTr(r.gv_ban_tb)}</td>
      <OHeSo r={r} hs={hs} onHeSo={onHeSo} />
    </>
  )
}

/** Bảng bố cục Excel cho 1 BU: các nhóm SP + Tổng + Tỷ trọng. */
export default function ReportTable({ g, onDrill, heSo, onHeSo }) {
  const t = g.tong
  return (
    <div className="scroll-shadow overflow-x-auto">
      <table className="bang-ke min-w-full border-collapse text-[12px]">
        <thead>
          <tr className="bg-head">
            <th rowSpan={2} className={`${th} sticky left-0 min-w-[200px] bg-head text-left`}>Nhóm SP</th>
            <th colSpan={3} className={th}>Phân loại hàng theo HSD</th>
            <th rowSpan={2} className={`${th} w-24`}>Tổng GT hàng đang sử dụng</th>
            <th rowSpan={2} className={`${th} ${MAU.het_han.th} w-20`}>Hàng hết date, hỏng</th>
            <th rowSpan={2} className={`${th} w-20`}>Hàng đã duyệt chờ hủy</th>
            <th rowSpan={2} className={`${th} w-20`}>Hàng lỗi/KT</th>
            <th rowSpan={2} className={`${th} w-24`}>Tổng tồn kho - Hàng đang KD</th>
            <th colSpan={3} className={th}>Phân loại theo mức độ luân chuyển</th>
            <th rowSpan={2} className={`${th} ${MAU.clc.th} w-20`}>Tổng giá trị CLC</th>
            <th rowSpan={2} className={`${th} w-24`}>GV bán TB tháng gần nhất</th>
            <th rowSpan={2} className={`${th} ${MAU.he_so.th} w-16`}>Hệ số tồn kho TB</th>
          </tr>
          <tr className="bg-head-2">
            {COT_HSD.map((c) => <th key={c.key} className={th}>{c.label}</th>)}
            {COT_CLC.map((c) => <th key={c.key} className={th}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {g.nhom.map((r, i) => (
            <tr key={r.nhom_sp} className={`text-slate-700 hover:bg-blue-50/40 ${i % 2 ? 'bg-slate-50/50' : 'bg-white'}`}>
              <td className={`${tdl} sticky left-0 ${i % 2 ? 'bg-[#f8f9fa]' : 'bg-white'}`}>
                {r.ten}
              </td>
              <DongSo
                r={r}
                drill={{ bu: g.bu, nhom: r.nhom_sp, buTen: g.ten, nhomTen: r.ten }}
                onDrill={onDrill}
                hs={heSo?.get(`${g.bu}|${r.nhom_sp}`)}
                onHeSo={onHeSo}
              />
            </tr>
          ))}
          <tr className="bg-blue-50 font-bold text-slate-900">
            <td className={`${tdl} sticky left-0 bg-blue-50`}>Tổng</td>
            <DongSo r={t} drill={{ bu: g.bu, nhom: null, buTen: g.ten }} onDrill={onDrill} />
          </tr>
          <tr className="bg-white italic text-slate-500">
            <td className={`${tdl} sticky left-0 bg-white not-italic`}>Tỷ trọng/tổng giá trị tồn kho</td>
            {COT_SO.map((c) => (
              <td key={c.key} className={td}>{t.tong_kd ? fmtPct(t[c.key] / t.tong_kd) : ''}</td>
            ))}
            <td className={td} colSpan={SO_COT_SAU} />
          </tr>
        </tbody>
      </table>
    </div>
  )
}

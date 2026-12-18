import { Fragment, useMemo, useState } from 'react'
import { BIEN_DONG_GT, bienDongCua, fmtNgay, fmtThang } from '../lib/report'
import { fmtSo, fmtTr } from '../lib/format'
import { ChevronDown, ChevronRight, Panel, TH } from './ui'

// Màn Tổng quan: giải trình so với kỳ trước. Khi họp kỳ mới chỉ cần xem các nhóm có thay đổi
// (mới phát sinh, quá hạn, chưa giải trình, vừa cập nhật / vừa giải trình, đã thực hiện);
// "Giữ nguyên" (kế thừa, chưa tới tháng dự kiến) chưa cần quan tâm.
// Đơn vị đếm: dòng mã × kho (× lô) trong 1 loại; một lô có thể thuộc 2 loại nên giá trị có thể tính trùng.

const tr = (v) => (Math.abs(v) < 0.5 ? '0' : fmtTr(v))
const CAN_XEM = new Set(['moi_ps', 'qua_han', 'chua_cu'])
// Nhóm mở được ở tab Chi tiết giải trình (đã thực hiện không còn trong danh sách tồn kỳ này)
const MO_DUOC = new Set(['moi_ps', 'qua_han', 'chua_cu', 'cap_nhat', 'moi', 'giu'])

const rong = () => Object.fromEntries(BIEN_DONG_GT.map((b) => [b.key, { n: 0, gt: 0 }]))

export default function BienDongGiaiTrinh({ rows, daXuLy, ten, bu, nhom, onXem }) {
  const [moXl, setMoXl] = useState(false)
  // BU đang mở xuống nhóm SP; đang lọc 1 BU thì luôn mở
  const [moBu, setMoBu] = useState(() => new Set())
  // nhom: Set khoá 'bu|nhom_sp' đang lọc (rỗng = tất cả)
  const trongLoc = (r) => (bu === 'all' || r.bu === bu) && (!nhom.size || nhom.has(`${r.bu}|${r.nhom_sp}`))
  const xl = useMemo(() => (daXuLy || []).filter((r) => r.ket_qua === 'da_xu_ly' && trongLoc(r)), [daXuLy, bu, nhom]) // eslint-disable-line react-hooks/exhaustive-deps
  const chuyen = useMemo(() => (daXuLy || []).filter((r) => r.ket_qua === 'chuyen_loai' && trongLoc(r)).length, [daXuLy, bu, nhom]) // eslint-disable-line react-hooks/exhaustive-deps
  const kyTruoc = daXuLy?.[0]?.ky_truoc

  // dong: BU, mỗi BU có các nhóm SP (con)
  const { tong, dong } = useMemo(() => {
    const t = rong()
    const m = new Map()
    const them = (o, k, r) => {
      o.c[k].n++
      o.c[k].gt += r.gia_tri
    }
    const cong = (r, k) => {
      if (!m.has(r.bu)) m.set(r.bu, { khoa: r.bu, bu: r.bu, nhom_sp: null, c: rong(), con: new Map() })
      const b = m.get(r.bu)
      if (!b.con.has(r.nhom_sp)) b.con.set(r.nhom_sp, { khoa: `${r.bu}|${r.nhom_sp}`, bu: r.bu, nhom_sp: r.nhom_sp, c: rong() })
      them(b, k, r)
      them(b.con.get(r.nhom_sp), k, r)
      t[k].n++
      t[k].gt += r.gia_tri
    }
    for (const r of rows || []) if (trongLoc(r)) cong(r, bienDongCua(r))
    for (const r of xl) cong(r, 'da_xu_ly')
    const dong = [...m.values()]
      .sort((a, b) => ten.thuTu(a.bu) - ten.thuTu(b.bu))
      .map((b) => ({ ...b, con: [...b.con.values()].sort((x, y) => ten.thuTuNhom(x.bu, x.nhom_sp) - ten.thuTuNhom(y.bu, y.nhom_sp)) }))
    return { tong: t, dong }
  }, [rows, xl, bu, nhom, ten]) // eslint-disable-line react-hooks/exhaustive-deps
  const laMo = (b) => bu !== 'all' || moBu.has(b)
  const tatCaMo = bu !== 'all' || (dong.length > 0 && dong.every((d) => moBu.has(d.bu)))

  const tongGt = BIEN_DONG_GT.reduce((s, b) => s + tong[b.key].gt, 0)
  const canXem = BIEN_DONG_GT.filter((b) => CAN_XEM.has(b.key)).reduce((s, b) => s + tong[b.key].n, 0)
  const xem = (k, d) => MO_DUOC.has(k) && onXem(k, d?.bu, d?.nhom_sp)

  if (!rows) return null
  return (
    <Panel
      title="Giải trình so với kỳ trước"
      subtitle={
        kyTruoc
          ? `Kỳ trước: ${fmtNgay(kyTruoc)} · ${fmtSo(canXem)} dòng cần xem · "Giữ nguyên" chưa cần quan tâm · bấm số để mở danh sách`
          : 'Chưa có snapshot kỳ trước để so sánh'
      }
      right={
        <span className="text-[11px] text-slate-400">
          Đơn vị: triệu VNĐ · dòng = mã × kho (× lô) trong 1 loại · đã thực hiện tính theo giá trị kỳ trước
        </span>
      }
    >
      <div className="space-y-3 p-4">
        {/* Phân bố giá trị theo trạng thái: thanh chia đoạn, khe 2px */}
        {tongGt > 0 && (
          <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded" role="img" aria-label="Phân bố giá trị giải trình theo trạng thái">
            {BIEN_DONG_GT.filter((b) => tong[b.key].gt > 0).map((b) => (
              <div
                key={b.key}
                title={`${b.label}: ${tr(tong[b.key].gt)} tr · ${fmtSo(tong[b.key].n)} dòng`}
                style={{ width: `${(tong[b.key].gt / tongGt) * 100}%`, background: b.mau, minWidth: 3 }}
              />
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-7">
          {BIEN_DONG_GT.map((b) => {
            const c = tong[b.key]
            const mo = MO_DUOC.has(b.key) || b.key === 'da_xu_ly'
            return (
              <button
                key={b.key}
                type="button"
                disabled={!mo || !c.n}
                onClick={() => (b.key === 'da_xu_ly' ? setMoXl((v) => !v) : xem(b.key))}
                title={b.sub}
                className={`min-w-0 rounded-lg border p-2.5 text-left transition-colors ${
                  b.key === 'giu' ? 'border-slate-100 bg-slate-50' : 'border-slate-200 bg-white hover:border-slate-300'
                } disabled:cursor-default`}
              >
                <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                  <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: b.mau }} aria-hidden />
                  <span className="truncate">{b.label}</span>
                </div>
                <div className={`num mt-0.5 text-[18px] font-bold ${b.key === 'giu' ? 'text-slate-400' : 'text-slate-800'}`}>
                  {fmtSo(c.n)} <span className="text-[11px] font-semibold text-slate-400">dòng</span>
                </div>
                <div className="num text-[11px] text-slate-500">{tr(c.gt)} tr</div>
              </button>
            )
          })}
        </div>
        {chuyen > 0 && (
          <div className="text-[11px] text-slate-500">
            {fmtSo(chuyen)} dòng có giải trình kỳ trước đã chuyển sang loại khác (vd cận date thành hết date): tính ở "Mới phát sinh" của loại mới.
          </div>
        )}

        {dong.length > 0 && (
          <div className="scroll-shadow overflow-auto">
            <table className="bang-ke min-w-full text-[12px]">
              <thead className="bg-slate-50">
                <tr>
                  <th className={`${TH} text-left normal-case tracking-normal`}>
                    {bu === 'all' ? (
                      <button
                        type="button"
                        className="text-[12px] font-semibold text-blue-600 hover:underline"
                        onClick={() => setMoBu(tatCaMo ? new Set() : new Set(dong.map((d) => d.bu)))}
                      >
                        {tatCaMo ? '− Thu gọn tất cả' : '+ Mở tất cả nhóm SP'}
                      </button>
                    ) : (
                      'BU / Nhóm SP'
                    )}
                  </th>
                  {BIEN_DONG_GT.map((b) => (
                    <th key={b.key} className={`${TH} whitespace-nowrap text-right ${b.key === 'giu' ? 'text-slate-400' : ''}`}>
                      <span className="mr-1 inline-block h-2 w-2 rounded-sm align-middle" style={{ background: b.mau }} aria-hidden />
                      {b.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dong.flatMap((b) => [b, ...(laMo(b.bu) ? b.con : [])]).map((d) => {
                  const coThayDoi = BIEN_DONG_GT.some((b) => b.key !== 'giu' && d.c[b.key].n > 0)
                  const laBu = d.nhom_sp == null
                  return (
                    <tr
                      key={d.khoa}
                      className={`border-t border-slate-100 ${laBu ? 'bg-white font-semibold' : 'text-[12px]'} ${coThayDoi ? '' : 'text-slate-400'}`}
                    >
                      <td className={`whitespace-nowrap py-1.5 pr-3 ${laBu ? 'pl-3' : 'pl-9 font-normal'}`}>
                        {laBu ? (
                          <button
                            type="button"
                            className="flex items-center gap-1.5 hover:text-blue-600"
                            onClick={() => setMoBu((s) => {
                              const n = new Set(s)
                              n.has(d.bu) ? n.delete(d.bu) : n.add(d.bu)
                              return n
                            })}
                            aria-expanded={laMo(d.bu)}
                            disabled={bu !== 'all'}
                          >
                            <ChevronRight size={13} className={`text-slate-400 transition-transform ${laMo(d.bu) ? 'rotate-90' : ''}`} />
                            {ten.bu(d.bu)}
                          </button>
                        ) : (
                          ten.nhom(d.bu, d.nhom_sp)
                        )}
                      </td>
                      {BIEN_DONG_GT.map((b) => {
                        const c = d.c[b.key]
                        const bam = c.n > 0 && MO_DUOC.has(b.key)
                        return (
                          <td
                            key={b.key}
                            onClick={bam ? () => xem(b.key, d) : undefined}
                            className={`num whitespace-nowrap px-3 py-1.5 text-right ${bam ? 'cursor-pointer hover:bg-blue-50' : ''} ${
                              c.n && CAN_XEM.has(b.key) ? 'font-semibold text-red-700' : b.key === 'giu' ? 'text-slate-400' : ''
                            }`}
                            title={bam ? 'Bấm để mở danh sách ở tab Chi tiết giải trình' : undefined}
                          >
                            {c.n ? (
                              <>
                                {tr(c.gt)} <span className="text-[10px] font-normal text-slate-400">({fmtSo(c.n)})</span>
                              </>
                            ) : (
                              <span className="text-slate-300">–</span>
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {moXl && xl.length > 0 && <BangDaXuLy list={xl} ten={ten} />}
      </div>
    </Panel>
  )
}

/** Giải trình kỳ trước đã thực hiện (kỳ này hàng không còn phải giải trình), lớn trước. */
function BangDaXuLy({ list, ten }) {
  const [moHet, setMoHet] = useState(false)
  const hien = moHet ? list : list.slice(0, 20)
  return (
    <div className="rounded-lg border border-emerald-100">
      <div className="flex items-center justify-between bg-emerald-50 px-3 py-1.5 text-[12px] font-semibold text-emerald-800">
        <span>Đã thực hiện: {fmtSo(list.length)} dòng</span>
        {list.length > 20 && (
          <button type="button" onClick={() => setMoHet((v) => !v)} className="flex items-center gap-1 text-[11px] font-normal text-emerald-700">
            {moHet ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            {moHet ? 'Thu gọn' : `Xem hết ${fmtSo(list.length)}`}
          </button>
        )}
      </div>
      <div className="max-h-[50vh] overflow-auto">
        <table className="bang-ke min-w-full text-[12px]">
          <thead className="sticky top-0 bg-slate-50">
            <tr>
              <th className={`${TH} text-left`}>Mã hàng</th>
              <th className={`${TH} text-left`}>Tên mặt hàng</th>
              <th className={`${TH} text-left`}>Số lô</th>
              <th className={`${TH} text-left`}>BU / Nhóm SP</th>
              <th className={`${TH} text-left`}>Kho</th>
              <th className={`${TH} whitespace-nowrap text-right`}>GT kỳ trước (Tr)</th>
              <th className={`${TH} min-w-[260px] text-left`}>Giải trình</th>
              <th className={`${TH} whitespace-nowrap text-left`}>Dự kiến</th>
            </tr>
          </thead>
          <tbody>
            {hien.map((r) => (
              <Fragment key={`${r.loai}|${r.bu}|${r.nhom_sp}|${r.ma_bravo}|${r.kho}|${r.lo}`}>
                <tr className="border-t border-slate-100 align-top">
                  <td className="whitespace-nowrap px-3 py-1.5 font-mono">{r.ma_bravo}</td>
                  <td className="min-w-[180px] px-3 py-1.5">{r.ten_mat_hang}</td>
                  <td className="whitespace-nowrap px-3 py-1.5 font-mono">{r.lo === '#' ? '(không số)' : r.lo}</td>
                  <td className="px-3 py-1.5">
                    <div>{ten.nhom(r.bu, r.nhom_sp)}</div>
                    <div className="text-[11px] text-slate-400">{ten.bu(r.bu)}</div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5">{r.kho}</td>
                  <td className="num whitespace-nowrap px-3 py-1.5 text-right">{fmtTr(r.gia_tri)}</td>
                  <td className="whitespace-pre-wrap px-3 py-1.5 text-slate-600">{r.noi_dung}</td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-blue-700">{fmtThang(r.thang_du_kien)}</td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

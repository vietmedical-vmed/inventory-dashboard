import { useEffect, useMemo, useState } from 'react'
import { fmtNgay, fmtThang, kyTruoc, layKiemTra } from '../lib/report'
import { fmtSo, fmtTr } from '../lib/format'
import { taiCsv } from '../lib/exportExcel'
import { Badge, ChevronRight, Download, LoadingBlock, TH, Upload } from './ui'
import NapExcel from './NapExcel'
import { HeSoTcSection } from './HeSoTieuChuan'

// Màn kiểm tra dữ liệu chia 3 nhóm, đọc từ trên xuống:
//   1. Nguồn dữ liệu: đã nạp đủ chưa (snapshot, master, GV bán, chốt kỳ)
//   2. Lỗi làm sai số báo cáo: danh sách ngoại lệ cần sửa
//   3. Đối chiếu kho: số liệu tham chiếu để back test với file tài chính

function Dau({ ok }) {
  return (
    <span
      className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white ${ok ? 'bg-emerald-600' : 'bg-red-500'}`}
      aria-label={ok ? 'Ổn' : 'Cần xử lý'}
    >
      {ok ? '✓' : '!'}
    </span>
  )
}

function Nhom({ so, title, note, right, children }) {
  return (
    <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-4 py-2">
        <div>
          <h3 className="text-[13px] font-semibold text-slate-800">
            <span className="mr-1.5 text-slate-400">{so}.</span>
            {title}
          </h3>
          {note && <p className="text-[11px] text-slate-400">{note}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  )
}

/** Một dòng trong nhóm Nguồn dữ liệu: tên | trạng thái chính | việc cần làm (chỉ khi lỗi). */
function DongNguon({ ok, ten, chinh, phu, canLam }) {
  return (
    <div className="grid grid-cols-[16px_150px_1fr] items-start gap-x-3 px-4 py-2 text-[13px] md:grid-cols-[16px_170px_minmax(0,1fr)_minmax(0,1fr)]">
      <div className="pt-0.5">
        <Dau ok={ok} />
      </div>
      <div className="font-medium text-slate-700">{ten}</div>
      <div className="text-slate-700">
        {chinh}
        {phu && <div className="text-[11px] text-slate-400">{phu}</div>}
      </div>
      <div className="col-start-3 text-[12px] text-red-600 md:col-start-4">{!ok && canLam}</div>
    </div>
  )
}

/** Một loại lỗi: 0 lỗi thì chỉ 1 dòng ✓, có lỗi thì bấm để mở bảng chi tiết. */
function DongLoi({ ten, moTa, count, tongKet, actions, children }) {
  const ok = count === 0
  const [open, setOpen] = useState(false)
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
        <button
          className={`flex items-center gap-2 text-left text-[13px] ${ok ? 'cursor-default text-slate-500' : 'font-medium text-slate-800 hover:text-blue-600'}`}
          onClick={() => !ok && setOpen(!open)}
          aria-expanded={ok ? undefined : open}
          disabled={ok}
        >
          <ChevronRight size={14} className={`transition-transform ${ok ? 'invisible' : 'text-slate-400'} ${open ? 'rotate-90' : ''}`} />
          <Dau ok={ok} />
          <span>{ten}</span>
          {ok ? <span className="text-[12px] text-slate-400">không có</span> : <Badge tone="red">{fmtSo(count)}</Badge>}
          {!ok && tongKet && <span className="text-[12px] font-normal text-slate-500">{tongKet}</span>}
        </button>
        {open && actions}
      </div>
      {open && (
        <div className="border-t border-slate-100">
          {moTa && <p className="bg-amber-50/50 px-4 py-1.5 text-[11px] text-slate-500">{moTa}</p>}
          {children}
        </div>
      )}
    </div>
  )
}

function Bang({ cols, rows, foot, empty = 'Không có' }) {
  if (!rows.length) return <div className="px-4 py-4 text-center text-[13px] text-slate-400">{empty}</div>
  return (
    <div className="scroll-shadow max-h-[420px] overflow-auto">
      <table className="min-w-full text-[13px]">
        <thead className="sticky top-0 bg-slate-50 text-left">
          <tr>
            {cols.map((c) => (
              <th key={c.key} className={`${TH} whitespace-nowrap ${c.num ? 'text-right' : ''}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={`text-slate-700 hover:bg-blue-50/40 ${r._hl ? 'bg-amber-50' : i % 2 ? 'bg-slate-50/50' : 'bg-white'}`}>
              {cols.map((c) => (
                <td
                  key={c.key}
                  className={`px-3 py-1.5 ${c.num ? 'num text-right' : ''} ${c.wrap ? 'max-w-[360px]' : 'whitespace-nowrap'}`}
                >
                  {c.render ? c.render(r) : c.num ? fmtSo(r[c.key]) : r[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {foot && (
          <tfoot className="sticky bottom-0 bg-slate-100 font-semibold text-slate-800">
            <tr>
              {cols.map((c) => (
                <td key={c.key} className={`px-3 py-1.5 ${c.num ? 'num text-right' : ''}`}>
                  {foot[c.key] == null ? '' : c.num ? fmtSo(foot[c.key]) : foot[c.key]}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}

const OTim = ({ value, onChange, placeholder }) => (
  <input
    value={value}
    onChange={(e) => onChange(e.target.value)}
    placeholder={placeholder}
    className="w-44 rounded-md border border-slate-200 px-2.5 py-1 text-[13px] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
  />
)

const NutCsv = ({ onClick }) => (
  <button
    className="flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[13px] text-slate-700 hover:bg-slate-50"
    onClick={onClick}
  >
    <Download size={13} /> CSV
  </button>
)

const maMono = (k) => (r) => <span className="font-mono">{r[k]}</span>
const tong = (rows, k) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0)
const coChu = (s, ...vals) => !s || vals.some((v) => v && String(v).toLowerCase().includes(s))

// Thứ tự phân loại kho theo cột "PL kho" của file tài chính
const PL_KHO = ['Đạt', 'Gửi', 'Kiểm tra', 'Hết hạn', 'Hủy']

export default function DataCheck({ cycledate, khoi, onDaNap, heSo, std, onDaLuuStd }) {
  const [nap, setNap] = useState(false)
  const [ver, setVer] = useState(0)
  const [d, setD] = useState(null)
  const [err, setErr] = useState(null)
  const [chiCoBu, setChiCoBu] = useState(true)
  const [qMa, setQMa] = useState('')
  const [plKho, setPlKho] = useState(null)
  const [chiKhoKhoi, setChiKhoKhoi] = useState(true)
  const [qKho, setQKho] = useState('')

  useEffect(() => {
    setD(null)
    setErr(null)
    layKiemTra(cycledate, khoi)
      .then(setD)
      .catch((e) => setErr(e.message))
  }, [cycledate, khoi, ver])

  const thieu = useMemo(() => {
    if (!d) return []
    const s = qMa.trim().toLowerCase()
    return d.thieu_master.filter((r) => (!chiCoBu || r.bu) && coChu(s, r.ma_bravo, r.ten, r.kho, r.nhom_san_pham))
  }, [d, chiCoBu, qMa])

  // Kho của khối đang xem: có ít nhất 1 dòng tồn thuộc master của khối
  const khoXet = useMemo(() => (d ? d.kho.filter((k) => !chiKhoKhoi || k.so_dong_khoi > 0) : []), [d, chiKhoKhoi])

  const tongPl = useMemo(
    () =>
      PL_KHO.map((pl) => {
        const ks = khoXet.filter((k) => k.pl_kho === pl)
        return {
          pl_kho: pl,
          so_kho: ks.length,
          so_kho_moi: ks.filter((k) => k.kho_moi).length,
          so_dong_khoi: tong(ks, 'so_dong_khoi'),
          sl: tong(ks, 'sl'),
        }
      }),
    [khoXet],
  )

  const kho = useMemo(() => {
    const s = qKho.trim().toLowerCase()
    return khoXet.filter((k) => (!plKho || k.pl_kho === plKho) && coChu(s, k.warehousecode)).map((k) => ({ ...k, _hl: k.kho_moi }))
  }, [khoXet, plKho, qKho])

  if (err || !d) return <LoadingBlock error={err} />

  const kyCanChot = kyTruoc(cycledate, 1)[0]
  const daChot = d.chot_ky.find((c) => c.ky === kyCanChot)
  const sn = d.snapshot
  const thieuCoBu = d.thieu_master.filter((r) => r.bu).length
  const gvOk = d.gv_ban.ky && d.gv_ban.ky >= kyCanChot
  const tonOk = sn.so_dong > 0 && sn.co_warnington === sn.so_dong
  const masterOk = d.master.so_ma > 0

  const nguonLoi = [tonOk, masterOk, gvOk, !!daChot].filter((x) => !x).length
  const soLoi = [thieuCoBu, d.gia_0.length, d.lo_am.length, d.kho_mat.length].filter((x) => x > 0).length
  const tongCanXuLy = nguonLoi + soLoi
  const truoc = sn.snapshot_truoc ? fmtNgay(sn.snapshot_truoc) : 'trước'

  return (
    <div className="space-y-3">
      <div
        className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border px-4 py-2.5 text-[13px] ${tongCanXuLy ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}
      >
        <span className="font-semibold">{tongCanXuLy ? `${tongCanXuLy} mục cần xử lý` : 'Dữ liệu đầy đủ, không có lỗi'}</span>
        <span className="text-slate-500">
          Snapshot {fmtNgay(cycledate)} · khối {khoi} · so với snapshot {truoc}
        </span>
        {tongCanXuLy > 0 && (
          <span className="text-[12px] text-slate-500">
            Nguồn dữ liệu: {nguonLoi} · Lỗi số liệu: {soLoi}
          </span>
        )}
      </div>

      <Nhom
        so={1}
        title="Nguồn dữ liệu"
        note="Đã nạp đủ dữ liệu cho kỳ này chưa"
        right={
          <button
            className="flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-blue-700"
            onClick={() => setNap(true)}
          >
            <Upload size={14} /> Nạp file Excel
          </button>
        }
      >
        <div className="divide-y divide-slate-100">
          <DongNguon
            ok={tonOk}
            ten="Snapshot tồn kho"
            chinh={`${fmtSo(sn.so_dong)} dòng · có warnington ${fmtSo(sn.co_warnington)}/${fmtSo(sn.so_dong)}`}
            phu={`Có HSD: ${fmtSo(sn.co_expirydate)} dòng`}
            canLam={sn.so_dong ? 'Thiếu warnington: CLC bị tính là "dưới 6T"' : 'Chưa có snapshot ngày này'}
          />
          <DongNguon
            ok={masterOk}
            ten="Master đơn giá"
            chinh={`${fmtSo(d.master.so_ma)} mã (${fmtSo(d.master.so_ma_kd)} đang KD) · cập nhật ${d.master.cap_nhat_cuoi ? fmtNgay(d.master.cap_nhat_cuoi.slice(0, 10)) : '—'}`}
            phu={<span title={d.master.nguon}>{d.master.nguon || '—'}</span>}
            canLam="Chưa có master của khối: bấm Nạp file Excel"
          />
          <DongNguon
            ok={gvOk}
            ten="GV bán TB tháng"
            chinh={`Kỳ ${d.gv_ban.ky ? fmtThang(d.gv_ban.ky) : 'chưa có'} · ${d.gv_ban.so_nhom} nhóm`}
            canLam={`Cần kỳ ${fmtThang(kyCanChot)}: bấm Nạp file Excel với file báo cáo kỳ này`}
          />
          <DongNguon
            ok={!!daChot}
            ten={`Chốt kỳ ${fmtThang(kyCanChot)}`}
            chinh={daChot ? `Đã chốt (${daChot.nguon})` : 'Chưa chốt'}
            phu={`Các kỳ đã chốt: ${
              d.chot_ky
                .slice(0, 3)
                .map((c) => fmtThang(c.ky))
                .join(', ') || '—'
            }`}
            canLam={
              <code className="break-all font-mono text-[11px]">
                select app_inventory.chot_ky('{kyCanChot}', '&lt;snapshot&gt;', '{khoi}')
              </code>
            }
          />
        </div>
      </Nhom>

      <Nhom so={2} title="Lỗi làm sai số báo cáo" note="Bấm vào dòng có lỗi để xem chi tiết">
        <div className="divide-y divide-slate-100">
          <DongLoi
            ten="Mã có tồn nhưng chưa có master"
            count={chiCoBu ? thieuCoBu : d.thieu_master.length}
            tongKet={`bị loại khỏi báo cáo · SL ${fmtSo(tong(thieu, 'sl'))}`}
            moTa="Bổ sung đơn giá, BU, nhóm SP, PL hàng hóa vào sheet DuLieu_goc rồi nạp lại file (nút Nạp file Excel). Mã không có BU phần lớn thuộc khối khác."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-[12px] text-slate-500">
                  <input type="checkbox" checked={chiCoBu} onChange={(e) => setChiCoBu(e.target.checked)} />
                  Chỉ mã có BU
                </label>
                <OTim value={qMa} onChange={setQMa} placeholder="Tìm mã, tên, kho…" />
                <NutCsv onClick={() => taiCsv(thieu, `thieu_master_${cycledate}.csv`)} />
              </div>
            }
          >
            <Bang
              rows={thieu}
              cols={[
                {
                  key: 'ma_bravo',
                  label: 'Mã hàng',
                  render: maMono('ma_bravo'),
                },
                { key: 'ten', label: 'Tên', wrap: true },
                { key: 'bu', label: 'BU' },
                { key: 'nhom_san_pham', label: 'Nhóm SP' },
                { key: 'sl', label: 'SL tồn', num: true },
                { key: 'so_dong', label: 'Số lô', num: true },
                { key: 'kho', label: 'Kho', wrap: true },
              ]}
            />
          </DongLoi>

          <DongLoi
            ten="Mã đang KD có tồn nhưng đơn giá = 0"
            count={d.gia_0.length}
            tongKet={`giá trị tính bằng 0 · SL ${fmtSo(tong(d.gia_0, 'sl'))}`}
            moTa="Cập nhật đơn giá trong sheet DuLieu_goc rồi nạp lại file (nút Nạp file Excel)."
            actions={<NutCsv onClick={() => taiCsv(d.gia_0, `don_gia_0_${cycledate}.csv`)} />}
          >
            <Bang
              rows={d.gia_0}
              cols={[
                {
                  key: 'ma_bravo',
                  label: 'Mã hàng',
                  render: maMono('ma_bravo'),
                },
                { key: 'ten', label: 'Tên', wrap: true },
                { key: 'bu', label: 'BU' },
                { key: 'nhom_sp', label: 'Nhóm SP' },
                { key: 'sl', label: 'SL tồn', num: true },
              ]}
            />
          </DongLoi>

          <DongLoi
            ten="Lô số lượng âm"
            count={d.lo_am.length}
            tongKet={`giá trị ${fmtTr(tong(d.lo_am, 'gia_tri'))} tr`}
            moTa="Lô âm làm giảm tổng tồn. Kiểm tra lại phiếu xuất/nhập trên Bravo."
            actions={<NutCsv onClick={() => taiCsv(d.lo_am, `lo_am_${cycledate}.csv`)} />}
          >
            <Bang
              rows={d.lo_am}
              cols={[
                {
                  key: 'ma_bravo',
                  label: 'Mã hàng',
                  render: maMono('ma_bravo'),
                },
                { key: 'ten', label: 'Tên', wrap: true },
                { key: 'nhom_sp', label: 'Nhóm SP' },
                {
                  key: 'warehousecode',
                  label: 'Kho',
                  render: maMono('warehousecode'),
                },
                { key: 'so_lo', label: 'Số lô' },
                { key: 'sl', label: 'SL', num: true },
                {
                  key: 'gia_tri',
                  label: 'Giá trị (tr)',
                  num: true,
                  render: (r) => fmtTr(r.gia_tri),
                },
              ]}
            />
          </DongLoi>

          <DongLoi
            ten={`Kho có tồn ở snapshot ${truoc} nhưng mất ở snapshot này`}
            count={d.kho_mat.length}
            tongKet={`SL kỳ trước ${fmtSo(tong(d.kho_mat, 'sl'))}`}
            moTa="Thường do bộ nạp tồn kho bỏ sót kho. Kiểm tra lại nguồn app_order.stock."
          >
            <Bang
              rows={d.kho_mat}
              cols={[
                {
                  key: 'warehousecode',
                  label: 'Mã kho',
                  render: maMono('warehousecode'),
                },
                { key: 'so_dong', label: 'Số dòng (kỳ trước)', num: true },
                { key: 'sl', label: 'SL tồn (kỳ trước)', num: true },
              ]}
            />
          </DongLoi>
        </div>
      </Nhom>

      <Nhom
        so={3}
        title="Đối chiếu kho"
        note="Dùng để back test với cột PL kho của file tài chính. Bấm một phân loại để lọc danh sách kho."
        right={
          <label className="flex items-center gap-1.5 text-[12px] text-slate-500">
            <input type="checkbox" checked={chiKhoKhoi} onChange={(e) => setChiKhoKhoi(e.target.checked)} />
            Chỉ kho có hàng {khoi}
          </label>
        }
      >
        <div className="overflow-x-auto">
          <table className="min-w-full text-[13px]">
            <thead className="bg-slate-50 text-left">
              <tr>
                <th className={TH}>Phân loại kho</th>
                <th className={`${TH} text-right`}>Số kho</th>
                <th className={`${TH} text-right`}>Kho mới</th>
                <th className={`${TH} text-right`}>Dòng thuộc {khoi}</th>
                <th className={`${TH} text-right`}>SL tồn (mọi khối)</th>
              </tr>
            </thead>
            <tbody>
              {tongPl.map((r) => {
                const chon = plKho === r.pl_kho
                return (
                  <tr
                    key={r.pl_kho}
                    onClick={() => setPlKho(chon ? null : r.pl_kho)}
                    className={`cursor-pointer text-slate-700 ${chon ? 'bg-blue-50 font-medium text-blue-700' : 'hover:bg-slate-50'}`}
                  >
                    <td className="px-3 py-1.5">{r.pl_kho}</td>
                    <td className="num px-3 py-1.5 text-right">{fmtSo(r.so_kho)}</td>
                    <td className="num px-3 py-1.5 text-right">{r.so_kho_moi ? <Badge tone="amber">{r.so_kho_moi}</Badge> : ''}</td>
                    <td className="num px-3 py-1.5 text-right">{fmtSo(r.so_dong_khoi)}</td>
                    <td className="num px-3 py-1.5 text-right">{fmtSo(r.sl)}</td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot className="bg-slate-100 font-semibold text-slate-800">
              <tr>
                <td className="px-3 py-1.5">Tổng</td>
                <td className="num px-3 py-1.5 text-right">{fmtSo(khoXet.length)}</td>
                <td className="num px-3 py-1.5 text-right">
                  {khoXet.some((k) => k.kho_moi) ? fmtSo(khoXet.filter((k) => k.kho_moi).length) : ''}
                </td>
                <td className="num px-3 py-1.5 text-right">{fmtSo(tong(khoXet, 'so_dong_khoi'))}</td>
                <td className="num px-3 py-1.5 text-right">{fmtSo(tong(khoXet, 'sl'))}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-2">
          <div className="text-[13px] font-medium text-slate-700">
            Danh sách kho{plKho ? `: ${plKho}` : ''} <span className="font-normal text-slate-400">({fmtSo(kho.length)})</span>
            {plKho && (
              <button className="ml-2 text-[12px] font-normal text-blue-600 hover:underline" onClick={() => setPlKho(null)}>
                bỏ lọc
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <OTim value={qKho} onChange={setQKho} placeholder="Tìm mã kho…" />
            <NutCsv onClick={() => taiCsv(kho, `kho_${cycledate}.csv`)} />
          </div>
        </div>
        <Bang
          rows={kho}
          foot={{
            warehousecode: 'Tổng',
            so_dong_khoi: tong(kho, 'so_dong_khoi'),
            so_dong_co_ton: tong(kho, 'so_dong_co_ton'),
            sl: tong(kho, 'sl'),
          }}
          cols={[
            {
              key: 'warehousecode',
              label: 'Mã kho',
              render: maMono('warehousecode'),
            },
            { key: 'pl_kho', label: 'Phân loại' },
            { key: 'so_dong_khoi', label: `Dòng thuộc ${khoi}`, num: true },
            {
              key: 'so_dong_co_ton',
              label: 'Dòng có tồn (mọi khối)',
              num: true,
            },
            { key: 'sl', label: 'SL tồn (mọi khối)', num: true },
            {
              key: 'kho_moi',
              label: '',
              render: (r) => (r.kho_moi ? <Badge tone="amber">mới so snapshot {truoc}</Badge> : ''),
            },
          ]}
        />
        <p className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400">
          Phân loại theo đuôi mã kho: GU = Gửi, HH = Hết hạn, HU = Hủy, có chữ KT (KT, 22KT, KT-CTCH) = Kiểm tra, còn lại = Đạt.
        </p>
      </Nhom>

      <Nhom
        so={4}
        title="Hệ số tồn kho tiêu chuẩn theo nhóm SP"
        note="Hệ số tiêu chuẩn = số tháng đặt + safety stock, dùng chung với app Đặt hàng: sửa ở app nào thì app kia thấy ngay. So với hệ số tồn kho TB của snapshot này."
      >
        <HeSoTcSection ds={heSo || []} std={std} onDaLuu={onDaLuuStd} />
      </Nhom>

      {nap && (
        <NapExcel
          khoiDangXem={khoi}
          onClose={() => setNap(false)}
          onDaNap={() => {
            setVer((v) => v + 1)
            onDaNap?.()
          }}
        />
      )}
    </div>
  )
}

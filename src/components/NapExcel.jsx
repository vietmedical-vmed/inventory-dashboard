import { useEffect, useRef, useState } from 'react'
import { docFileExcel } from '../lib/docExcel'
import { fmtNgay, napExcel } from '../lib/report'
import { fmtSo, fmtVnd } from '../lib/format'
import { taiCsv } from '../lib/exportExcel'
import { Badge, Check, Download, Loader2, TH, Upload, XIcon } from './ui'

// Nạp file báo cáo Excel (BaoCao_TonKho_<Khoi>_dd_mm_yyyy.xlsx) từ màn Kiểm tra dữ liệu, chỉ admin.
// Bước: chọn file → đọc trên trình duyệt → server so với DB (chưa ghi) → xem trước → Nạp.
// Cùng kết quả với scripts/nap_excel.py.

const NUT = 'rounded-md px-3 py-1.5 text-[13px] font-semibold disabled:opacity-50'

function Dong({ ten, children, phu }) {
  return (
    <div className="grid grid-cols-[140px_1fr] gap-x-3 py-1.5 text-[13px]">
      <div className="text-slate-500">{ten}</div>
      <div className="text-slate-800">
        {children}
        {phu && <div className="text-[11px] text-slate-400">{phu}</div>}
      </div>
    </div>
  )
}

export default function NapExcel({ khoiDangXem, onClose, onDaNap }) {
  const input = useRef(null)
  const [file, setFile] = useState(null)
  const [kyChon, setKyChon] = useState('') // ngày người dùng chọn; rỗng = theo tên file
  const [duLieu, setDuLieu] = useState(null)
  const [xem, setXem] = useState(null)
  const [ketQua, setKetQua] = useState(null)
  const [trangThai, setTrangThai] = useState('') // doc | so | ghi
  const [loi, setLoi] = useState(null)
  const [keo, setKeo] = useState(false)

  // Đọc file + so với DB mỗi khi đổi file hoặc ngày báo cáo
  useEffect(() => {
    if (!file) return
    let huy = false
    setLoi(null)
    setXem(null)
    setTrangThai('doc')
    docFileExcel(file, kyChon || null)
      .then((d) => {
        if (huy) return
        setDuLieu(d)
        setTrangThai('so')
        return napExcel(d, false).then((x) => !huy && setXem(x))
      })
      .catch((e) => !huy && setLoi(e.message))
      .finally(() => !huy && setTrangThai(''))
    return () => {
      huy = true
    }
  }, [file, kyChon])

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && trangThai !== 'ghi' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, trangThai])

  const chon = (f) => {
    if (!f) return
    setKetQua(null)
    setDuLieu(null)
    setKyChon('')
    setFile(f)
  }

  const ghi = async () => {
    setLoi(null)
    setTrangThai('ghi')
    try {
      const r = await napExcel(duLieu, true)
      setKetQua(r)
      onDaNap()
    } catch (e) {
      setLoi(e.message)
    } finally {
      setTrangThai('')
    }
  }

  const ds = xem?.thay_doi || []
  const khacKhoi = duLieu && khoiDangXem && duLieu.khoi !== khoiDangXem

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onClick={() => trangThai !== 'ghi' && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="nap-excel-tieu-de"
        className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div>
            <h2 id="nap-excel-tieu-de" className="font-semibold text-slate-800">
              Nạp file báo cáo Excel
            </h2>
            <p className="text-[11px] text-slate-400">
              Master đơn giá (sheet DuLieu_goc), thứ tự nhóm, GV bán TB và số liệu các kỳ trong sheet báo cáo
            </p>
          </div>
          <button
            className="rounded p-1 text-slate-400 hover:bg-slate-100"
            onClick={onClose}
            disabled={trangThai === 'ghi'}
            aria-label="Đóng"
          >
            <XIcon size={16} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
          {ketQua ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-800">
              <div className="flex items-center gap-1.5 font-semibold">
                <Check size={14} /> Đã nạp {ketQua.nguon}
              </div>
              <div className="mt-1">
                Kỳ {fmtNgay(ketQua.ky)} · master: {fmtSo(ketQua.ma_moi)} mã mới, {fmtSo(ketQua.ma_doi)} mã đổi
                {ketQua.so_nhom ? ` · ${fmtSo(ketQua.so_nhom)} nhóm` : ''}
                {ketQua.so_gv ? ` · GV bán TB ${fmtSo(ketQua.so_gv)} nhóm` : ''}
                {ketQua.so_tkk ? ` · ${fmtSo(ketQua.so_tkk)} dòng số liệu kỳ` : ''}
                {ketQua.so_kho_loai_tru != null ? ` · ${fmtSo(ketQua.so_kho_loai_tru)} kho loại trừ` : ''}
              </div>
              <div className="mt-1 text-[12px] text-emerald-700">Báo cáo và màn kiểm tra đã được tải lại.</div>
            </div>
          ) : (
            <>
              <div
                onDragOver={(e) => {
                  e.preventDefault()
                  setKeo(true)
                }}
                onDragLeave={() => setKeo(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setKeo(false)
                  chon(e.dataTransfer.files?.[0])
                }}
                className={`flex flex-wrap items-center gap-3 rounded-lg border border-dashed px-4 py-3 text-[13px] ${keo ? 'border-blue-500 bg-blue-50' : 'border-slate-300 bg-slate-50/60'}`}
              >
                <button
                  type="button"
                  className={`${NUT} flex items-center gap-1.5 border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}
                  onClick={() => input.current?.click()}
                  disabled={!!trangThai}
                >
                  <Upload size={14} /> Chọn file
                </button>
                <input
                  ref={input}
                  type="file"
                  accept=".xlsx"
                  className="hidden"
                  onChange={(e) => {
                    chon(e.target.files?.[0])
                    e.target.value = ''
                  }}
                />
                <span className={file ? 'font-medium text-slate-800' : 'text-slate-400'}>
                  {file ? file.name : 'hoặc kéo thả file BaoCao_TonKho_<Khối>_dd_mm_yyyy.xlsx vào đây'}
                </span>
              </div>

              {trangThai && trangThai !== 'ghi' && (
                <div className="flex items-center gap-2 py-6 text-[13px] text-slate-500">
                  <Loader2 size={14} className="animate-spin" />
                  {trangThai === 'doc' ? 'Đang đọc file…' : 'Đang so với dữ liệu hiện có…'}
                </div>
              )}

              {file && (
                <div className="mt-3 divide-y divide-slate-100">
                  <Dong ten="Ngày báo cáo" phu="Lấy từ tên file. Cũng là ngày hiệu lực của phiên bản master mới.">
                    <input
                      type="date"
                      value={kyChon || duLieu?.ky || ''}
                      onChange={(e) => e.target.value && setKyChon(e.target.value)}
                      disabled={!!trangThai}
                      className="rounded-md border border-slate-300 px-2 py-0.5 text-[13px] focus:border-blue-500 focus:outline-none"
                    />
                  </Dong>
                  {duLieu && (
                    <>
                      <Dong ten="Khối">
                        {duLieu.khoi}
                        {khacKhoi && <span className="ml-2 text-[12px] text-amber-700">khác khối đang xem ({khoiDangXem})</span>}
                      </Dong>
                      <Dong ten="Sheet báo cáo">
                        {duLieu.sheet_bao_cao ? duLieu.sheet_bao_cao : <span className="text-slate-500">không có: chỉ nạp master</span>}
                      </Dong>
                      {xem && (
                        <>
                          <Dong ten="Master đơn giá" phu="Mã không đổi giữ phiên bản cũ; mã mới hoặc đổi giá/phân loại thêm phiên bản mới.">
                            {fmtSo(xem.so_ma)} mã ·{' '}
                            <span className={xem.ma_moi ? 'font-semibold text-blue-700' : ''}>{fmtSo(xem.ma_moi)} mới</span> ·{' '}
                            <span className={xem.ma_doi ? 'font-semibold text-amber-700' : ''}>{fmtSo(xem.ma_doi)} đổi</span> ·{' '}
                            {fmtSo(xem.ma_giu)} giữ nguyên
                          </Dong>
                          {xem.co_sheet_bao_cao && (
                            <>
                              <Dong ten="Nhóm báo cáo">{fmtSo(xem.so_nhom)} nhóm (thứ tự dòng)</Dong>
                              <Dong ten="GV bán TB">
                                {fmtSo(xem.so_gv)} nhóm · kỳ {fmtNgay(xem.ky)}
                              </Dong>
                              <Dong
                                ten="Số liệu kỳ"
                                phu={xem.tkk_ghi_de ? `${fmtSo(xem.tkk_ghi_de)} giá trị khác số đang lưu sẽ bị ghi đè` : null}
                              >
                                {fmtSo(xem.so_tkk)} dòng · kỳ {(xem.tkk_ky || []).map(fmtNgay).join(', ')}
                              </Dong>
                            </>
                          )}
                          <Dong
                            ten="Kho loại trừ"
                            phu={
                              xem.so_kho_loai_tru != null
                                ? [
                                    xem.kho_loai_tru_moi?.length && `thêm: ${xem.kho_loai_tru_moi.join(', ')}`,
                                    xem.kho_loai_tru_bo?.length && `bỏ: ${xem.kho_loai_tru_bo.join(', ')}`,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ') || null
                                : null
                            }
                          >
                            {xem.so_kho_loai_tru != null ? (
                              <>
                                {fmtSo(xem.so_kho_loai_tru)} mã kho "không lấy dữ liệu tồn kho" (sheet {duLieu.sheet_kho})
                              </>
                            ) : (
                              <span className="text-slate-500">file không có sheet mã kho: giữ danh sách cũ</span>
                            )}
                          </Dong>
                        </>
                      )}
                    </>
                  )}
                </div>
              )}

              {ds.length > 0 && (
                <div className="mt-3 overflow-hidden rounded-lg border border-slate-200">
                  <div className="flex items-center justify-between bg-slate-50 px-3 py-1.5">
                    <span className="text-[12px] font-semibold text-slate-600">Mã mới / đổi ({fmtSo(ds.length)})</span>
                    <button
                      className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[12px] text-slate-700 hover:bg-slate-50"
                      onClick={() =>
                        taiCsv(
                          ds.map((r) => ({
                            loai: r.loai === 'moi' ? 'Mới' : 'Đổi',
                            ma_bravo: r.ma_bravo,
                            ten: r.ten,
                            thay_doi: (r.truong || []).join(', '),
                            bu: r.bu,
                            nhom_sp: r.nhom_sp,
                            nhom_sp_cu: r.nhom_sp_cu,
                            pl_hang_hoa: r.pl_hang_hoa,
                            don_gia_cu: r.don_gia_cu,
                            don_gia: r.don_gia,
                          })),
                          `nap_excel_thay_doi_${xem.ky}.csv`,
                        )
                      }
                    >
                      <Download size={12} /> CSV
                    </button>
                  </div>
                  <div className="max-h-64 overflow-auto">
                    <table className="min-w-full text-[12px]">
                      <thead className="sticky top-0 bg-white text-left shadow-[0_1px_0_#e2e8f0]">
                        <tr>
                          <th className={TH}></th>
                          <th className={TH}>Mã hàng</th>
                          <th className={TH}>Tên</th>
                          <th className={TH}>Thay đổi</th>
                          <th className={`${TH} text-right`}>Đơn giá cũ</th>
                          <th className={`${TH} text-right`}>Đơn giá mới</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ds.slice(0, 500).map((r) => (
                          <tr key={r.ma_bravo} className="border-t border-slate-100 text-slate-700">
                            <td className="px-3 py-1">
                              <Badge tone={r.loai === 'moi' ? 'blue' : 'amber'}>{r.loai === 'moi' ? 'Mới' : 'Đổi'}</Badge>
                            </td>
                            <td className="whitespace-nowrap px-3 py-1 font-mono">{r.ma_bravo}</td>
                            <td className="max-w-[260px] truncate px-3 py-1" title={r.ten}>
                              {r.ten}
                            </td>
                            <td className="px-3 py-1 text-slate-500">{(r.truong || []).join(', ')}</td>
                            <td className="num whitespace-nowrap px-3 py-1 text-right text-slate-400">
                              {r.don_gia_cu == null ? '' : fmtVnd(Number(r.don_gia_cu))}
                            </td>
                            <td className="num whitespace-nowrap px-3 py-1 text-right">{fmtVnd(Number(r.don_gia))}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {ds.length > 500 && (
                      <div className="px-3 py-1.5 text-center text-[11px] text-slate-400">
                        Hiện 500/{fmtSo(ds.length)} mã. Tải CSV để xem đủ.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
          {loi && <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{loi}</div>}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-4 py-3">
          {ketQua ? (
            <button className={`${NUT} bg-blue-600 text-white hover:bg-blue-700`} onClick={onClose}>
              Đóng
            </button>
          ) : (
            <>
              <span className="mr-auto text-[11px] text-slate-400">
                Chưa ghi gì cho tới khi bấm Nạp. Nạp lại cùng file không sinh dòng trùng.
              </span>
              <button
                className={`${NUT} border border-slate-200 text-slate-700 hover:bg-slate-50`}
                onClick={onClose}
                disabled={trangThai === 'ghi'}
              >
                Huỷ
              </button>
              <button
                className={`${NUT} flex items-center gap-1.5 bg-blue-600 text-white hover:bg-blue-700`}
                onClick={ghi}
                disabled={!xem || !!trangThai}
              >
                {trangThai === 'ghi' && <Loader2 size={14} className="animate-spin" />}
                {trangThai === 'ghi' ? 'Đang nạp…' : 'Nạp vào hệ thống'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

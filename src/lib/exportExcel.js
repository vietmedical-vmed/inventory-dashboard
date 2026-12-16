import { COT_CLC, COT_HSD, fmtNgay } from './report'

function taiFile(blob, ten) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = ten
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export function taiCsv(rows, ten) {
  if (!rows.length) return
  const cols = Object.keys(rows[0])
  const esc = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n')
  taiFile(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }), ten)
}

const XANH = 'FF2E5395'
const XANH2 = 'FF4472C4'
const NEN = 'FFEEF2F9'
// cột tô màu riêng (số cột): hết date + CLC đỏ, hệ số tồn kho tím
const MAU_COT = { 7: 'FFE41E3F', 14: 'FFE41E3F', 16: 'FF7C3AED' }

/** Xuất bảng báo cáo chính theo bố cục sheet Excel gốc (giá trị, không công thức). */
export async function xuatExcel({ model, cycledate, khoi, canhBao, nhanKy, tenLoc }) {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Bao_cao', { views: [{ state: 'frozen', xSplit: 2, ySplit: 5 }] })
  const nCol = 16

  ws.mergeCells(1, 1, 1, nCol)
  ws.getCell(1, 1).value = `BÁO CÁO TỒN KHO - KHỐI ${khoi}${tenLoc ? ` - ${tenLoc}` : ''} (tại ${fmtNgay(cycledate)})`
  ws.getCell(1, 1).font = { bold: true, size: 14 }
  ws.mergeCells(2, 1, 2, nCol)
  ws.getCell(2, 1).value =
    'Đơn vị: Triệu VNĐ. CHỈ TÍNH HÀNG ĐANG KINH DOANH (không bao gồm TSCĐ/CCDC và hàng ngừng kinh doanh).'
  ws.getCell(2, 1).font = { italic: true, color: { argb: 'FF595959' } }

  const h1 = [
    'Ngành hàng', 'Nhóm SP', 'Phân loại hàng theo HSD (Triệu VNĐ)', '', '', 'Tổng GT Hàng đang sử dụng (Triệu)',
    'Hàng hết date, hỏng (Triệu)', 'Hàng đã duyệt chờ hủy (Triệu)', 'Hàng lỗi/KT (Triệu)', 'Tổng tồn kho - Hàng đang KD (Triệu VNĐ)',
    'Phân loại theo mức độ luân chuyển (Triệu VNĐ)', '', '', 'Tổng giá trị CLC (Triệu VNĐ)', 'GV bán trung bình tháng gần nhất (Triệu VNĐ)',
    'Hệ số tồn kho TB',
  ]
  const h2 = ['', '', ...COT_HSD.map((c) => c.label), '', '', '', '', '', ...COT_CLC.map((c) => c.label), '', '', '']
  ws.getRow(4).values = h1
  ws.getRow(5).values = h2
  for (const c of [1, 2, 6, 7, 8, 9, 10, 14, 15, 16]) ws.mergeCells(4, c, 5, c)
  ws.mergeCells(4, 3, 4, 5)
  ws.mergeCells(4, 11, 4, 13)
  for (const r of [4, 5]) {
    ws.getRow(r).eachCell({ includeEmpty: true }, (cell, c) => {
      if (c > nCol) return
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: MAU_COT[c] || (r === 4 ? XANH : XANH2) } }
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      cell.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' }
    })
  }
  ws.getRow(4).height = 48

  const giaTri = (r) => [
    r.hsd_tren_12t, r.hsd_6_12t, r.hsd_duoi_6t, r.dang_sd, r.het_han, r.cho_huy, r.loi_kt, r.tong_kd,
    r.clc_tren_24t, r.clc_tren_12t, r.clc_tren_06t, r.clc, r.gv_ban_tb ?? null, r.he_so ?? null,
  ]
  const dinhDang = (row, kieu) => {
    row.eachCell({ includeEmpty: true }, (cell, c) => {
      if (c > nCol) return
      cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } }
      if (c >= 3) cell.numFmt = kieu === 'pct' ? '0.0%' : c === 16 ? '0.00' : '#,##0'
      const mau = MAU_COT[c] ? { color: { argb: MAU_COT[c] } } : {}
      if (kieu === 'tong') {
        cell.font = { bold: true, ...mau }
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NEN } }
      } else if (MAU_COT[c]) {
        cell.font = mau
      }
    })
  }

  let r = 6
  for (const g of model.bus) {
    const dau = r
    for (const n of g.nhom) {
      const row = ws.getRow(r++)
      row.values = [r - 1 === dau ? g.ten : '', n.ten, ...giaTri(n)]
      dinhDang(row)
    }
    if (g.nhom.length > 1) ws.mergeCells(dau, 1, r - 1, 1)
    ws.getCell(dau, 1).alignment = { vertical: 'middle', horizontal: 'center' }
    ws.getCell(dau, 1).font = { bold: true }
    let row = ws.getRow(r++)
    row.values = ['', 'Tổng', ...giaTri(g.tong)]
    dinhDang(row, 'tong')
    row = ws.getRow(r++)
    const t = g.tong
    row.values = ['', 'Tỷ trọng/tổng giá trị tồn kho', ...giaTri(t).slice(0, 12).map((v) => (t.tong_kd ? v / t.tong_kd : null))]
    dinhDang(row, 'pct')
  }
  let row = ws.getRow(r++)
  row.values = [`KHỐI ${khoi}`, '', ...giaTri(model.khoi)]
  dinhDang(row, 'tong')
  row = ws.getRow(r++)
  row.values = ['TỶ TRỌNG/TỔNG GIÁ TRỊ TỒN KHO', '', ...giaTri(model.khoi).slice(0, 12).map((v) => (model.khoi.tong_kd ? v / model.khoi.tong_kd : null))]
  dinhDang(row, 'pct')

  // Cảnh báo tồn đọng
  r += 2
  ws.getCell(r++, 1).value = `CẢNH BÁO TỒN ĐỌNG - KHỐI ${khoi} (xu hướng 4 kỳ, Triệu VNĐ)`
  ws.getCell(r - 1, 1).font = { bold: true }
  ws.getRow(r++).values = ['Chỉ tiêu', ...nhanKy]
  const cb = [
    ['tong_kd', 'Tổng tồn kho (hàng đang KD)'], ['het_han', 'Hàng hết date, hỏng'], ['cho_huy', 'Hàng đã duyệt chờ hủy'],
    ['loi_kt', 'Hàng lỗi/KT'], ['clc', 'Tổng giá trị CLC (chậm luân chuyển)'], ['ton_dong', 'Tổng tồn đọng (HH + Chờ hủy + Lỗi/KT + CLC)'],
  ]
  for (const [k, label] of cb) {
    const x = ws.getRow(r++)
    x.values = [label, ...canhBao.map((c) => c[k] ?? null)]
    x.eachCell((cell, c) => c > 1 && (cell.numFmt = '#,##0'))
    if (k !== 'tong_kd') {
      const y = ws.getRow(r++)
      y.values = ['  % / Tổng tồn kho', ...canhBao.map((c) => (c[k] != null && c.tong_kd ? c[k] / c.tong_kd : null))]
      y.eachCell((cell, c) => c > 1 && (cell.numFmt = '0.0%'))
    }
  }

  ws.getColumn(1).width = 14
  ws.getColumn(2).width = 32
  for (let c = 3; c <= nCol; c++) ws.getColumn(c).width = 14

  const buf = await wb.xlsx.writeBuffer()
  const [y, m, d] = cycledate.split('-')
  taiFile(
    new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `BaoCao_TonKho_${khoi.replace(/\s+/g, '')}_${d}_${m}_${y}.xlsx`,
  )
}

/**
 * Xuất màn "Báo cáo giải trình": sheet Ly_do (gom theo nội dung, cùng thứ tự màn hình)
 * và sheet Chi_tiet (mỗi dòng 1 mã × kho × loại).
 */
export async function xuatBaoCaoGiaiTrinh({ khoi, cach, rows, warning, ten, tenLoai, cycledate, khoiTen, buTen, thangNay }) {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  const vien = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } }
  const thang = (d) => (d ? `${String(d).slice(5, 7)}/${String(d).slice(0, 4)}` : '')
  const tieuDe = (ws, n, dong2) => {
    ws.mergeCells(1, 1, 1, n)
    ws.getCell(1, 1).value = `BÁO CÁO GIẢI TRÌNH TỒN KHO - KHỐI ${khoiTen}${buTen ? ` - ${buTen}` : ''} (tại ${fmtNgay(cycledate)})`
    ws.getCell(1, 1).font = { bold: true, size: 14 }
    ws.mergeCells(2, 1, 2, n)
    ws.getCell(2, 1).value = dong2
    ws.getCell(2, 1).font = { italic: true, color: { argb: 'FF595959' } }
  }
  const dauBang = (row) =>
    row.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XANH } }
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      cell.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' }
      cell.border = vien
    })

  // ---------- Lý do ----------
  const ws = wb.addWorksheet('Ly_do', { views: [{ state: 'frozen', ySplit: 4 }] })
  const cot = ['Lý do', 'Số mã', 'Số kho', 'Giá trị (Tr)', 'Tỷ trọng', 'Dự kiến xử lý', 'Quá hạn dự kiến (Tr)', 'Người giải trình']
  tieuDe(ws, cot.length, 'Đơn vị: Triệu VNĐ. Giải trình gom theo nội dung. Không cộng các loại với nhau: một lô có thể thuộc nhiều loại.')
  ws.getRow(4).values = cot
  dauBang(ws.getRow(4))
  let r = 5
  const tong = (list) => list.reduce((s, x) => s + x.gia_tri, 0)
  for (const k of khoi) {
    const row = ws.getRow(r++)
    row.values = [k.title.toUpperCase(), '', '', cach === 'loai' ? tong(k.list) : null]
    ws.mergeCells(r - 1, 1, r - 1, 3)
    row.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    row.eachCell({ includeEmpty: true }, (cell, c) => {
      if (c > cot.length) return
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XANH2 } }
      if (c === 4) cell.numFmt = '#,##0'
    })
    for (const c of k.con) {
      const t = tong(c.list)
      const da = c.list.reduce((s, x) => s + (x.noi_dung ? x.gia_tri : 0), 0)
      const sub = ws.getRow(r++)
      sub.values = [`${c.title} (đã giải trình ${t ? Math.round((da / t) * 1000) / 10 : 0}%)`, '', '', t]
      sub.font = { bold: true }
      sub.eachCell({ includeEmpty: true }, (cell, i) => {
        if (i > cot.length) return
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NEN } }
        cell.border = vien
        if (i === 4) cell.numFmt = '#,##0'
      })
      for (const g of c.lyDo) {
        const chua = !g.khoa
        const dk = g.thangs.length === 0 ? '' : g.thangs.length === 1 ? thang(`${g.thangs[0]}-01`) : `${thang(`${g.thangs[0]}-01`)} - ${thang(`${g.thangs.at(-1)}-01`)}`
        const x = ws.getRow(r++)
        x.values = [chua ? 'Chưa giải trình' : g.text, g.ma.size, g.kho.size, g.gt, t ? g.gt / t : null, dk, g.quaHan || null, [...g.nguoi].join(', ')]
        x.eachCell({ includeEmpty: true }, (cell, i) => {
          if (i > cot.length) return
          cell.border = vien
          cell.alignment = { vertical: 'top', wrapText: i === 1 || i === 8 }
          if (i === 4 || i === 7) cell.numFmt = '#,##0'
          if (i === 5) cell.numFmt = '0.0%'
        })
        if (chua) x.getCell(1).font = { bold: true, color: { argb: 'FFE41E3F' } }
        if (g.quaHan) x.getCell(7).font = { color: { argb: 'FFE41E3F' } }
      }
    }
    r++
  }
  ws.getColumn(1).width = 70
  for (const [c, w] of [[2, 8], [3, 8], [4, 14], [5, 10], [6, 18], [7, 14], [8, 24]]) ws.getColumn(c).width = w

  // Lô của dòng giải trình theo lô (migration 0030): '#' = lô không số, '' = dòng mã × kho
  const tenLo = (lo) => (!lo ? '' : lo === '#' ? '(không số)' : lo)

  // ---------- Chi tiết ----------
  const ct = wb.addWorksheet('Chi_tiet', { views: [{ state: 'frozen', ySplit: 4 }] })
  const cot2 = ['Loại', 'BU', 'Nhóm SP', 'Mã hàng', 'Mã NCC', 'Tên mặt hàng', 'Kho', 'SL', 'Số lô', 'Giá trị (Tr)', 'Giải trình', 'Dự kiến xử lý', 'Quá hạn', 'Warning', 'Người giải trình', 'Lúc giải trình', 'Lô giải trình']
  tieuDe(ct, cot2.length, 'Mỗi dòng 1 mã × kho trong 1 loại; nhóm giải trình theo lô thì 1 dòng 1 lô (cột Lô giải trình). Đơn vị: Triệu VNĐ.')
  ct.getRow(4).values = cot2
  dauBang(ct.getRow(4))
  const ds = [...rows].sort(
    (a, b) => tenLoai(a.loai).localeCompare(tenLoai(b.loai), 'vi') || ten.thuTu(a.bu) - ten.thuTu(b.bu) || b.gia_tri - a.gia_tri,
  )
  r = 5
  for (const x of ds) {
    const t = x.thang_du_kien ? String(x.thang_du_kien).slice(0, 7) : ''
    const row = ct.getRow(r++)
    row.values = [
      tenLoai(x.loai), ten.bu(x.bu), ten.nhom(x.bu, x.nhom_sp), x.ma_bravo, x.ma_ncc || '', x.ten_mat_hang, x.kho, x.so_luong, x.so_lo,
      x.gia_tri, x.noi_dung || 'Chưa giải trình', thang(x.thang_du_kien), t && t < thangNay ? 'Quá hạn' : '', x.canh_bao ? 'Warning' : '', x.nguoi_cap_nhat || '',
      x.cap_nhat_luc ? new Date(x.cap_nhat_luc) : null, tenLo(x.lo),
    ]
    row.getCell(8).numFmt = '#,##0'
    row.getCell(10).numFmt = '#,##0.00'
    row.getCell(16).numFmt = 'dd/mm/yyyy hh:mm'
    if (!x.noi_dung) row.getCell(11).font = { color: { argb: 'FFE41E3F' } }
    // mã warning: chữ cam cả dòng
    if (x.canh_bao) row.eachCell((cell) => (cell.font = { ...(cell.font || {}), color: { argb: 'FFEA580C' } }))
  }
  ct.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: cot2.length } }

  // ---------- Mã warning: mỗi dòng 1 mã × kho, giá trị theo loại lớn nhất ----------
  if (warning?.length) {
    const wn = wb.addWorksheet('Warning', { views: [{ state: 'frozen', ySplit: 4 }] })
    const cot3 = ['Mã hàng', 'Mã NCC', 'Tên mặt hàng', 'BU', 'Nhóm SP', 'Kho', 'Loại', 'Giá trị (Tr)', 'Giải trình', 'Dự kiến xử lý', 'Người giải trình', 'Lô giải trình']
    tieuDe(wn, cot3.length, 'Mã × kho được tick Warning. Mã thuộc nhiều loại: giá trị lấy loại lớn nhất, không cộng.')
    wn.getRow(4).values = cot3
    dauBang(wn.getRow(4))
    let i = 5
    for (const g of warning) {
      const x = g.r
      const row = wn.getRow(i++)
      row.values = [
        x.ma_bravo, x.ma_ncc || '', x.ten_mat_hang, ten.bu(x.bu), ten.nhom(x.bu, x.nhom_sp), x.kho,
        g.loais.map((l) => tenLoai(l.loai)).join(', '), g.gt, x.noi_dung || '', thang(x.thang_du_kien), x.nguoi_cap_nhat || '', tenLo(x.lo),
      ]
      row.getCell(8).numFmt = '#,##0.00'
      row.getCell(9).alignment = { wrapText: true, vertical: 'top' }
    }
    for (const [c, w] of [[1, 14], [2, 14], [3, 40], [4, 18], [5, 22], [6, 12], [7, 28], [8, 12], [9, 60], [10, 12], [11, 20], [12, 14]])
      wn.getColumn(c).width = w
  }
  for (const [c, w] of [[1, 16], [2, 18], [3, 22], [4, 14], [5, 14], [6, 40], [7, 12], [8, 10], [9, 8], [10, 12], [11, 60], [12, 12], [13, 10], [14, 10], [15, 20], [16, 16], [17, 14]])
    ct.getColumn(c).width = w

  const buf = await wb.xlsx.writeBuffer()
  const [y, m, d] = cycledate.split('-')
  taiFile(
    new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `GiaiTrinh_TonKho_${khoiTen.replace(/\s+/g, '')}_${d}_${m}_${y}.xlsx`,
  )
}

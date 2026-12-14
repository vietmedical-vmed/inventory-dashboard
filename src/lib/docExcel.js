// Đọc file báo cáo tồn kho Excel (BaoCao_TonKho_<Khoi>_dd_mm_yyyy.xlsx) trên trình duyệt.
// Cùng logic với scripts/nap_excel.py (doc_master + doc_bao_cao). Sửa một bên thì sửa cả bên kia.
// Kết quả gửi cho RPC app_inventory.nap_excel; chuẩn hoá tên nhóm SP và row_hash do server làm.

const SHEET_RAW = 'DuLieu_goc'
// Sheet danh sách mã kho (Sheet2 của file tài chính): cột A "Mã kho", cột B "có lấy dữ liệu?"
const laSheetKho = (ws) => norm(ws.getCell('A1').value) === 'Mã kho' && /lấy dữ liệu/i.test(norm(ws.getCell('B1').value))

// Cột trong sheet báo cáo (hàng 6 trở đi) -> chỉ tiêu
const COT_BAO_CAO = {
  C: 'hsd_tren_12t', D: 'hsd_6_12t', E: 'hsd_duoi_6t',
  G: 'het_han', H: 'cho_huy', I: 'loi_kt',
  K: 'clc_tren_24t', L: 'clc_tren_12t', M: 'clc_tren_06t',
}
const NHAN_KHONG_PHAI_NHOM = ['tổng', 'tỷ trọng', 'tăng/giảm', '% tăng/giảm']
// Bảng "Cảnh báo tồn đọng" mức khối
const CANH_BAO = {
  'hàng hết date, hỏng': 'het_han',
  'hàng đã duyệt chờ hủy': 'cho_huy',
  'hàng lỗi/kt': 'loi_kt',
  'tổng giá trị clc (chậm luân chuyển)': 'clc',
  'tổng tồn kho (hàng đang kd)': 'tong_kd',
}
const MAU_NGAY = /^\d{2}\/\d{2}\/\d{4}/

/** Giá trị đã tính của ô (công thức lấy kết quả cache, rich text ghép chữ). */
function giaTri(v) {
  if (v == null) return null
  if (typeof v !== 'object' || v instanceof Date) return v
  if ('result' in v || 'formula' in v || 'sharedFormula' in v) return giaTri(v.result)
  if (v.richText) return v.richText.map((t) => t.text).join('')
  if ('text' in v) return giaTri(v.text)
  if (v.error) return v.error
  return null
}

const laSo = (v) => typeof v === 'number' && Number.isFinite(v)

// str(float) của Python: số nguyên có ".0"
const soPy = (v) => (Number.isInteger(v) ? (Math.abs(v) < 1e16 ? `${v}.0` : String(v)) : String(v))

/** norm() của Python: str(v or "") rồi gộp khoảng trắng. */
export function norm(v) {
  v = giaTri(v)
  if (v == null || v === '' || v === 0 || v === false) return ''
  let s
  if (v instanceof Date) s = v.toISOString().slice(0, 19).replace('T', ' ')
  else if (typeof v === 'number') s = Number.isInteger(v) ? String(v) : soPy(v)
  else if (typeof v === 'boolean') s = 'True'
  else s = String(v)
  return s.replace(/\s+/g, ' ').trim()
}

const iso = (d, m, y) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`

function parseNgay(s) {
  const [d, m, y] = s.trim().slice(0, 10).split('/').map(Number)
  return iso(d, m, y)
}

/** Ngày báo cáo (YYYY-MM-DD) từ tên file dd_mm_yyyy, không có thì null. */
export function kyTuTenFile(ten) {
  const m = /(\d{2})_(\d{2})_(\d{4})/.exec(ten)
  return m ? iso(+m[1], +m[2], +m[3]) : null
}

function docMaster(ws) {
  const hdr = []
  ws.getRow(1).eachCell({ includeEmpty: true }, (c, col) => (hdr[col] = norm(c.value)))
  const ix = {}
  hdr.forEach((h, col) => {
    if (h && !(h in ix)) ix[h] = col
  })
  const need = ['Mã mặt hàng', 'Tên mặt hàng', 'Khối', 'BU', 'Nhóm SP', 'Hãng', 'PL hàng hóa', 'Đơn giá 2']
  const thieu = need.filter((n) => !(n in ix))
  if (thieu.length) throw new Error(`Thiếu cột ${thieu.map((n) => `"${n}"`).join(', ')} trong sheet ${SHEET_RAW}`)

  const out = new Map()
  const khoi = new Set()
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r)
    const o = (n) => row.getCell(ix[n]).value
    const k = norm(o('Khối'))
    if (k) khoi.add(k)
    const ma = norm(o('Mã mặt hàng'))
    if (!ma || out.has(ma)) continue
    const gia = Number(giaTri(o('Đơn giá 2'))) || 0
    out.set(ma, {
      ma_bravo: ma,
      ten_mat_hang: norm(o('Tên mặt hàng')),
      khoi: k,
      bu: norm(o('BU')),
      nhom_sp: norm(o('Nhóm SP')),
      hang: norm(o('Hãng')),
      pl_hang_hoa: norm(o('PL hàng hóa')),
      don_gia: Number(gia.toFixed(6)),
    })
  }
  return { master: [...out.values()], khoi: [...khoi] }
}

function docBaoCao(ws, ky) {
  const val = (a) => giaTri(ws.getCell(a).value)
  const congThuc = (a) => String(ws.getCell(a).formula || '')

  // cột kỳ trước: V5.. (dd/mm/yyyy)
  const kyTruoc = {}
  for (const col of 'VWXYZ') {
    const v = val(`${col}5`)
    if (typeof v === 'string' && MAU_NGAY.test(v.trim())) kyTruoc[col] = parseNgay(v)
  }
  let m = /\((\d{2}\/\d{2}\/\d{4})/.exec(norm(val('R4')))
  const kyR = m ? parseNgay(m[1]) : null
  m = /\((\d{2}\/\d{2}\/\d{4})\)/.exec(norm(val('T4')))
  const kyT = m ? parseNgay(m[1]) : null

  const thuTu = []
  const gv = []
  const tkk = []
  const them = (k, bu, nhom, ct, v) => tkk.push({ ky: k, bu, nhom_sp: nhom, chi_tieu: ct, gia_tri: v })
  let bu = null
  for (let r = 6; r <= ws.rowCount; r++) {
    const a = norm(val(`A${r}`))
    const b = norm(val(`B${r}`))
    if (a.toUpperCase().startsWith('BU ')) bu = a.slice(3).trim()
    else if (a.toUpperCase().startsWith('KHỐI')) {
      bu = null
      continue
    }
    if (!bu || !b) {
      if (a.toUpperCase().startsWith('CẢNH BÁO')) break
      continue
    }
    const bl = b.toLowerCase()
    if (bl === 'tổng') {
      // mức BU: kỳ trước (R), dang_sd 2 kỳ trước (T), xấu 2 kỳ trước (U)
      if (kyR && laSo(val(`R${r}`))) them(kyR, bu, '', 'tong_kd', val(`R${r}`))
      for (const [col, ct] of [['T', 'dang_sd'], ['U', 'xau']]) {
        const mm = /-\s*([\d.]+)\)\s*\//.exec(congThuc(`${col}${r}`))
        if (kyT && mm) them(kyT, bu, '', ct, parseFloat(mm[1]))
      }
      continue
    }
    if (NHAN_KHONG_PHAI_NHOM.some((x) => bl.startsWith(x))) continue
    // dòng nhóm SP
    thuTu.push({ bu, nhom_sp: b, thu_tu: thuTu.length + 1 })
    if (laSo(val(`P${r}`))) gv.push({ ky, bu, nhom_sp: b, gia_tri: val(`P${r}`) })
    const v = {}
    for (const [c, ct] of Object.entries(COT_BAO_CAO)) v[ct] = Number(val(`${c}${r}`)) || 0
    const dangSd = v.hsd_tren_12t + v.hsd_6_12t + v.hsd_duoi_6t
    const clc = v.clc_tren_24t + v.clc_tren_12t + v.clc_tren_06t
    const xau = v.het_han + v.cho_huy + v.loi_kt
    for (const [ct, x] of [
      ['tong_kd', dangSd + xau],
      ['dang_sd', dangSd],
      ['het_han', v.het_han],
      ['cho_huy', v.cho_huy],
      ['loi_kt', v.loi_kt],
      ['clc', clc],
      ['xau', xau],
    ])
      them(ky, bu, b, ct, x)
    for (const [col, k] of Object.entries(kyTruoc)) if (laSo(val(`${col}${r}`))) them(k, bu, b, 'tong_kd', val(`${col}${r}`))
  }

  // bảng cảnh báo tồn đọng mức khối (B..D = kỳ trước, E = kỳ này)
  for (let r = 1; r <= ws.rowCount; r++) {
    if (norm(val(`A${r}`)).toLowerCase() !== 'chỉ tiêu') continue
    const hdr = {}
    for (const c of 'BCDE') {
      const v = val(`${c}${r}`)
      if (typeof v === 'string' && MAU_NGAY.test(v)) hdr[c] = parseNgay(v)
    }
    for (let rr = r + 1; rr < r + 15; rr++) {
      const ct = CANH_BAO[norm(val(`A${rr}`)).toLowerCase()]
      if (!ct) continue
      for (const [c, k] of Object.entries(hdr)) if (k !== ky && laSo(val(`${c}${rr}`))) them(k, '', '', ct, val(`${c}${rr}`))
    }
    break
  }
  return { thu_tu: thuTu, gv, tkk }
}

/** Mã kho có cột "có lấy dữ liệu?" khác "ok" (vd. "không lấy dữ liệu tồn kho"). */
function docKhoLoaiTru(ws) {
  const out = new Set()
  for (let r = 2; r <= ws.rowCount; r++) {
    const kho = norm(ws.getCell(`A${r}`).value)
    const lay = norm(ws.getCell(`B${r}`).value).toLowerCase()
    if (kho && lay && lay !== 'ok') out.add(kho)
  }
  return [...out].sort()
}

/**
 * Đọc workbook ExcelJS đã load. ky = ngày báo cáo YYYY-MM-DD (null thì lấy từ tên file).
 * Trả { ky, khoi, nguon, sheet_bao_cao, master, thu_tu, gv, tkk, kho_loai_tru }.
 * kho_loai_tru: chỉ có khi file có sheet mã kho; không có thì DB giữ danh sách cũ.
 */
export function docWorkbook(wb, tenFile, ky = null) {
  ky = ky || kyTuTenFile(tenFile)
  if (!ky) throw new Error('Không đọc được ngày từ tên file (cần dạng dd_mm_yyyy): chọn ngày báo cáo')
  const raw = wb.getWorksheet(SHEET_RAW)
  if (!raw) throw new Error(`File không có sheet ${SHEET_RAW}`)
  const { master, khoi } = docMaster(raw)
  if (khoi.length !== 1) throw new Error(`File cần đúng 1 khối, đang có: ${khoi.join(', ') || 'không có'}`)
  const wsKho = wb.worksheets.find(laSheetKho)
  const ws = wb.worksheets.find((s) => s.name !== SHEET_RAW && s !== wsKho)
  const bc = ws ? docBaoCao(ws, ky) : { thu_tu: [], gv: [], tkk: [] }
  return {
    ky, khoi: khoi[0], nguon: tenFile, sheet_bao_cao: ws?.name || null, master, ...bc,
    ...(wsKho && { sheet_kho: wsKho.name, kho_loai_tru: docKhoLoaiTru(wsKho) }),
  }
}

/** Đọc File (input type=file) trên trình duyệt. */
export async function docFileExcel(file, ky = null) {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(await file.arrayBuffer())
  } catch {
    throw new Error('Không mở được file: cần file .xlsx')
  }
  return docWorkbook(wb, file.name, ky)
}

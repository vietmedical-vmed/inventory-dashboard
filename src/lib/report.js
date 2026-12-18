import { goi } from './api'

// Chỉ tiêu lưu trong ton_kho_ky
export const CHI_TIEU = ['tong_kd', 'dang_sd', 'het_han', 'cho_huy', 'loi_kt', 'clc', 'xau']

// Cột số của bảng báo cáo (theo thứ tự hiển thị trong file Excel)
export const COT_HSD = [
  { key: 'hsd_tren_12t', label: 'Trên 12T/Ko HSD' },
  { key: 'hsd_6_12t', label: '6-12 Tháng' },
  { key: 'hsd_duoi_6t', label: 'Dưới 06 Tháng' },
]
export const COT_XAU = [
  { key: 'het_han', label: 'Hàng hết date, hỏng' },
  { key: 'cho_huy', label: 'Hàng đã duyệt chờ hủy' },
  { key: 'loi_kt', label: 'Hàng lỗi/KT' },
]
export const COT_CLC = [
  { key: 'clc_tren_24t', label: 'Tồn kho trên 24T' },
  { key: 'clc_tren_12t', label: 'Tồn kho trên 12T' },
  { key: 'clc_tren_06t', label: 'Tồn kho trên 06T' },
]
const COT_GOC = [...COT_HSD, ...COT_XAU, ...COT_CLC].map((c) => c.key)

async function rpc(name, args) {
  try {
    return await goi(name, args)
  } catch (e) {
    throw new Error(`${name}: ${e.message}`)
  }
}

export const iso = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const parseIso = (s) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
// Ngày hiển thị dạng yyyy-mm-dd, tháng dạng yyyy-mm (toàn báo cáo)
export const fmtNgay = (s) => {
  return s ? String(s).slice(0, 10) : ''
}

/**
 * Tháng đầu tiên có dữ liệu dùng được (yyyy-mm). Dữ liệu từ tháng 9/2026 trở về trước không chính xác:
 * không cho chọn các tháng đó, kỳ so sánh trước mốc này coi như chưa có số liệu (boQua).
 */
export const THANG_BAT_DAU = '2026-10'

/** Số kỳ tối đa ở tab Xu hướng tồn kho, tính cả kỳ đang xem */
export const SO_KY_XU_HUONG = 6

/** 3 ngày cuối tháng trước tháng của snapshot, cũ -> mới. vd 2026-10-01 -> 31/07, 31/08, 30/09 */
export function kyTruoc(cycledate, n = 3) {
  const d = parseIso(cycledate)
  const out = []
  for (let i = n; i >= 1; i--) out.push(iso(new Date(d.getFullYear(), d.getMonth() - i + 1, 0)))
  return out
}

/** Tính các chỉ tiêu dẫn xuất cho 1 dòng (nhóm SP hoặc tổng). */
export function dongTinh(r) {
  const dang_sd = r.hsd_tren_12t + r.hsd_6_12t + r.hsd_duoi_6t
  const xau = r.het_han + r.cho_huy + r.loi_kt
  const clc = r.clc_tren_24t + r.clc_tren_12t + r.clc_tren_06t
  return { ...r, dang_sd, xau, tong_kd: dang_sd + xau, clc }
}

export function cong(rows) {
  const t = Object.fromEntries(COT_GOC.map((k) => [k, 0]))
  let gv = null
  for (const r of rows) {
    for (const k of COT_GOC) t[k] += Number(r[k]) || 0
    if (r.gv_ban_tb != null) gv = (gv || 0) + Number(r.gv_ban_tb)
  }
  return dongTinh({ ...t, gv_ban_tb: gv })
}

/** Bảng giá trị 1 kỳ: key "bu|nhom|chi_tieu" -> giá trị, có fallback cộng dồn. */
function bangKy(entries) {
  const m = new Map(entries.map((e) => [`${e.bu}|${e.nhom_sp}|${e.chi_tieu}`, Number(e.gia_tri)]))
  const sum = (pred) => {
    let s = null
    for (const [k, v] of m) if (pred(k.split('|'))) s = (s || 0) + v
    return s
  }
  return {
    size: m.size,
    get(bu, nhom, ct) {
      const k = `${bu}|${nhom}|${ct}`
      // mức BU: ưu tiên cộng từ nhóm SP để khớp tổng khối và biểu đồ
      // (file Excel cũ có cột "kỳ trước" mức BU lệch với tổng các nhóm)
      if (bu && !nhom) return sum(([b, n, c]) => b === bu && n && c === ct) ?? m.get(k) ?? null
      if (m.has(k)) return m.get(k)
      if (!bu && !nhom) {
        const lvBu = sum(([b, n, c]) => b && !n && c === ct)
        return lvBu ?? sum(([b, n, c]) => b && n && c === ct)
      }
      return null
    },
  }
}

function tuBaoCao(rows) {
  const out = []
  for (const raw of rows) {
    const r = dongTinh(raw)
    for (const ct of CHI_TIEU) out.push({ bu: r.bu, nhom_sp: r.nhom_sp, chi_tieu: ct, gia_tri: r[ct] })
    // Chi tiết HSD / hàng xấu / CLC (ton_kho_ky không lưu): cho tab Xu hướng chia xuống từng loại
    for (const ct of COT_GOC) if (raw[ct] != null) out.push({ bu: r.bu, nhom_sp: r.nhom_sp, chi_tieu: ct, gia_tri: Number(raw[ct]) })
    // GV bán TB của kỳ (bản gần nhất <= ngày snapshot), để tính hệ số tồn kho các kỳ trước
    if (raw.gv_ban_tb != null) out.push({ bu: r.bu, nhom_sp: r.nhom_sp, chi_tieu: 'gv_ban_tb', gia_tri: raw.gv_ban_tb })
  }
  return out
}

const num = (rows) =>
  rows.map((r) => {
    const o = { ...r }
    for (const k of [...COT_GOC, 'gv_ban_tb']) if (o[k] != null) o[k] = Number(o[k])
    return o
  })

export const layDanhSachSnapshot = async () => (await rpc('ds_snapshot')).map((r) => r.cycledate)
export const layDanhSachKhoi = async () => (await rpc('ds_khoi')).map((r) => r.khoi)
export const layChiTiet = (args) => rpc('chi_tiet', args)
export const layKiemTra = (cycledate, khoi) => rpc('kiem_tra', { p_cycledate: cycledate, p_khoi: khoi })
/** Nạp file Excel đã đọc (docExcel.js). ghi=false: chỉ so với DB, không ghi. Chỉ admin. */
export const napExcel = (duLieu, ghi) => goi('nap_excel', { p_du_lieu: duLieu, p_ghi: ghi })

// Nhóm hàng phải giải trình theo mã Bravo (cận date, hết date, chậm luân chuyển)
export const LOAI_GIAI_TRINH = new Set(['hsd_6_12t', 'hsd_duoi_6t', 'het_han', 'clc_tren_24t', 'clc_tren_12t'])

/** Khoá giải trình: mã hàng × kho. */
export const khoaGt = (ma, kho) => `${ma}|${kho ?? ''}`
/** Khoá lô như giai_trinh.so_lo (migration 0030): bỏ khoảng trắng 2 đầu, lô không số = '#'. */
export const khoaSoLo = (soLo) => String(soLo ?? '').trim() || '#'
/** Khoá giải trình theo lô (nhóm giải trình theo lô): mã × kho × lô. */
export const khoaGtLo = (ma, kho, soLo) => `${khoaGt(ma, kho)}|${khoaSoLo(soLo)}`
/** Tách khoá: { ma, kho, lo } (lo = '' khi là khoá mã × kho). */
export const tachKhoaGt = (k) => {
  const [ma, kho = '', ...lo] = k.split('|')
  return { ma, kho, lo: lo.join('|') }
}
export const laKhoaLo = (k) => tachKhoaGt(k).lo !== ''

// Màn chi tiết gộp mọi loại phải giải trình (chi_tiet p_cot = 'can_gt', migration 0027)
export const LOAI_GOP = 'can_gt'

/** Các loại phải giải trình mà 1 dòng lô thuộc vào (cùng quy tắc với tong_hop_giai_trinh). */
export function loaiCuaDong(r) {
  if (r.nhom_trang_thai === 'HET_HAN') return ['het_han']
  if (r.nhom_trang_thai !== 'USABLE') return []
  const out = []
  if (r.pl_hsd === 'Trên 06T') out.push('hsd_6_12t')
  else if (r.pl_hsd === 'Dưới 06T') out.push('hsd_duoi_6t')
  if (r.pl_ton === 'Trên 24T') out.push('clc_tren_24t')
  else if (r.pl_ton === 'Trên 12T') out.push('clc_tren_12t')
  return out
}

/** Khoá giải trình kèm loại: loại × mã × kho. */
export const khoaLoai = (loai, khoa) => `${loai}#${khoa}`

/**
 * Giải trình của tháng chứa snapshot: Map khoaLoai(loại, khoaGt(mã, kho)) -> { noi_dung, thang_du_kien, nguoi_cap_nhat, cap_nhat_luc, canh_bao }.
 * loai = null: mọi loại.
 */
export async function layGiaiTrinh(cycledate, loai) {
  const rows = await rpc('ds_giai_trinh', { p_cycledate: cycledate, p_loai: loai })
  return new Map(rows.map((r) => [khoaLoai(r.loai, r.so_lo ? `${khoaGt(r.ma_bravo, r.kho)}|${r.so_lo}` : khoaGt(r.ma_bravo, r.kho)), r]))
}

// Nhóm hàng giải trình, gom theo loại hàng cho màn tổng hợp tiến độ
export const NHOM_GIAI_TRINH = [
  {
    key: 'hsd',
    label: 'Cận date (HSD)',
    color: 'var(--st-warning)',
    loai: [
      { key: 'hsd_6_12t', label: 'HSD 6-12 tháng' },
      { key: 'hsd_duoi_6t', label: 'HSD dưới 6 tháng' },
    ],
  },
  { key: 'het_han', label: 'Hết date, hỏng', color: 'var(--st-critical)', loai: [{ key: 'het_han', label: 'Hết date, hỏng' }] },
  {
    key: 'clc',
    label: 'Chậm luân chuyển',
    color: 'var(--st-clc)',
    loai: [
      { key: 'clc_tren_24t', label: 'Tồn kho trên 24T' },
      { key: 'clc_tren_12t', label: 'Tồn kho trên 12T' },
    ],
  },
]

/** Mỗi mã Bravo trong 1 nhóm cần giải trình của snapshot, kèm giải trình của tháng (nếu có). */
export const layTongHopGiaiTrinh = async (cycledate, khoi) =>
  (await rpc('tong_hop_giai_trinh', { p_cycledate: cycledate, p_khoi: khoi })).map((r) => ({
    ...r,
    gia_tri: Number(r.gia_tri) || 0,
    so_lo: Number(r.so_lo) || 0,
    so_luong: Number(r.so_luong) || 0,
    // giá trị mã × kho tính mỗi lô 1 lần dù lô thuộc nhiều loại (migration 0027)
    gia_tri_hop: Number(r.gia_tri_hop) || 0,
  }))

/**
 * Giải trình kỳ trước mà kỳ này hàng không còn trong loại đó (migration 0032).
 * ket_qua: 'da_xu_ly' (không còn ở loại nào phải giải trình) / 'chuyen_loai' (sang họ loại khác).
 * gia_tri: giá trị ở kỳ trước; ky_truoc: snapshot kỳ trước.
 */
export const layGtDaXuLy = async (cycledate, khoi) =>
  (await rpc('gt_da_xu_ly', { p_cycledate: cycledate, p_khoi: khoi })).map((r) => ({ ...r, gia_tri: Number(r.gia_tri) || 0 }))

/**
 * Trạng thái giải trình so với kỳ trước, theo dòng của tong_hop_giai_trinh (trang_thai_gt, moi_phat_sinh)
 * và dòng của gt_da_xu_ly. Thứ tự = thứ tự cần xem khi họp; giu là phần không cần xem lại.
 */
export const BIEN_DONG_GT = [
  { key: 'moi_ps', label: 'Mới phát sinh, chưa GT', mau: 'var(--st-critical)', sub: 'Kỳ trước chưa phải giải trình' },
  { key: 'qua_han', label: 'Quá hạn, cần cập nhật', mau: 'var(--st-warning)', sub: 'Đã qua tháng dự kiến mà hàng vẫn còn' },
  { key: 'chua_cu', label: 'Chưa GT từ kỳ trước', mau: 'var(--st-serious)', sub: 'Kỳ trước đã phải giải trình' },
  { key: 'cap_nhat', label: 'Đã cập nhật kỳ này', mau: 'var(--s1)', sub: 'Sửa giải trình cũ' },
  { key: 'moi', label: 'Giải trình mới kỳ này', mau: 'var(--s3)', sub: 'Lần đầu có giải trình' },
  { key: 'da_xu_ly', label: 'Đã thực hiện', mau: 'var(--good)', sub: 'Có GT kỳ trước, kỳ này hết hàng' },
  { key: 'giu', label: 'Giữ nguyên', mau: 'var(--axis)', sub: 'Chưa tới tháng dự kiến, không cần xem lại' },
]

/** Nhóm biến động của 1 dòng tong_hop_giai_trinh. */
export function bienDongCua(r) {
  switch (r.trang_thai_gt) {
    case 'qua_han':
      return 'qua_han'
    case 'cap_nhat':
      return 'cap_nhat'
    case 'moi':
      return 'moi'
    case 'giu':
      return 'giu'
    default:
      return r.moi_phat_sinh ? 'moi_ps' : 'chua_cu'
  }
}

/**
 * Ghi cùng nội dung + tháng dự kiến ('YYYY-MM' hoặc rỗng) + cờ warning cho nhiều cặp mã × kho (mảng khoaGt);
 * nội dung rỗng = xoá.
 */
export const luuGiaiTrinh = (cycledate, loai, khoa, noiDung, thangDuKien = '', canhBao = false) =>
  rpc('luu_giai_trinh', {
    p_cycledate: cycledate,
    p_loai: loai,
    p_ma_bravo: khoa.map((k) => tachKhoaGt(k).ma),
    p_kho: khoa.map((k) => tachKhoaGt(k).kho),
    p_noi_dung: noiDung,
    p_thang_du_kien: thangDuKien ? `${thangDuKien}-01` : null,
    p_canh_bao: !!canhBao,
  })

/**
 * Ghi cùng nội dung cho nhiều đích (loại, mã × kho) trong một transaction.
 * dich: [{ loai, khoa }] (khoa = khoaGt); nội dung rỗng = xoá.
 */
export const luuGiaiTrinhNhieuLoai = (cycledate, dich, noiDung, thangDuKien = '', canhBao = false) =>
  rpc('luu_giai_trinh_nhieu_loai', {
    p_cycledate: cycledate,
    p_loai: dich.map((d) => d.loai),
    p_ma_bravo: dich.map((d) => tachKhoaGt(d.khoa).ma),
    p_kho: dich.map((d) => tachKhoaGt(d.khoa).kho),
    p_noi_dung: noiDung,
    p_thang_du_kien: thangDuKien ? `${thangDuKien}-01` : null,
    p_canh_bao: !!canhBao,
  })

/**
 * Giải trình theo lô (nhóm giải trình theo lô, chỉ PM của nhóm): dich [{ loai, khoa }] với khoa = khoaGtLo.
 * Một transaction; nội dung rỗng = xoá giải trình riêng của lô.
 */
export const luuGiaiTrinhLo = (cycledate, dich, noiDung, thangDuKien = '', canhBao = false) =>
  rpc('luu_giai_trinh_lo', {
    p_cycledate: cycledate,
    p_loai: dich.map((d) => d.loai),
    p_ma_bravo: dich.map((d) => tachKhoaGt(d.khoa).ma),
    p_kho: dich.map((d) => tachKhoaGt(d.khoa).kho),
    p_so_lo: dich.map((d) => tachKhoaGt(d.khoa).lo),
    p_noi_dung: noiDung,
    p_thang_du_kien: thangDuKien ? `${thangDuKien}-01` : null,
    p_canh_bao: !!canhBao,
  })

/**
 * Hệ số tồn kho tiêu chuẩn = số tháng đặt + safety stock (số tháng), cùng công thức và cùng dữ liệu với
 * app Đặt hàng (app_order.app_config 'goi_y'). Trả { so_thang_dat, safety_stock (mặc định),
 * nhom: Map(nhóm danh mục -> { so_thang_dat?, safety_stock? }), map: Map('bu|nhom_sp' -> nhóm danh mục), cua(bu, nhom_sp) }.
 * cua(): { so_thang_dat, safety_stock, he_so_tc, nhom_dat (nhóm danh mục hoặc null) }; nhóm chưa ánh xạ không có
 * hệ số tiêu chuẩn (các trường null): không so sánh, không phải giải trình.
 */
export function moHinhHeSoTc(raw) {
  const so_thang_dat = Number(raw?.so_thang_dat) || 3
  const safety_stock = raw?.safety_stock == null ? 1 : Number(raw.safety_stock)
  const nhom = new Map(Object.entries(raw?.nhom || {}))
  const map = new Map((raw?.map || []).map((r) => [`${r.bu}|${r.nhom_sp}`, r.nhom_san_pham]))
  const tinh = (nhomDat, sua = {}) => {
    const g = (nhomDat && nhom.get(nhomDat)) || {}
    const lay = (k, md) => (sua[k] !== undefined ? sua[k] : g[k] != null ? Number(g[k]) : md)
    const std = lay('so_thang_dat', so_thang_dat)
    const ss = lay('safety_stock', safety_stock)
    return { so_thang_dat: std, safety_stock: ss, he_so_tc: std + ss }
  }
  return {
    so_thang_dat,
    safety_stock,
    nhom,
    map,
    cua(bu, nhomSp) {
      const nhom_dat = map.get(`${bu}|${nhomSp}`) ?? null
      if (nhom_dat == null) return { so_thang_dat: null, safety_stock: null, he_so_tc: null, nhom_dat }
      return { ...tinh(nhom_dat), nhom_dat }
    },
  }
}
export const layHeSoTc = async () => moHinhHeSoTc(await rpc('he_so_tieu_chuan'))
/**
 * Chỉ admin. soThangDat / safetyStock: mặc định, null = giữ nguyên.
 * nhom: { nhóm danh mục: { so_thang_dat?: số | null, safety_stock?: số | null } } (null = bỏ số riêng).
 */
export const luuHeSoTc = async (soThangDat, safetyStock, nhom) =>
  moHinhHeSoTc(await rpc('luu_he_so_tieu_chuan', { p_so_thang_dat: soThangDat, p_safety_stock: safetyStock, p_nhom: nhom }))

/** Hệ số tồn kho TB > hệ số tiêu chuẩn: phải giải trình. */
export const vuotHeSoTc = (heSo, tc) => heSo != null && tc != null && heSo > tc + 1e-9

/** Giải trình hệ số tồn kho của tháng chứa snapshot: Map 'bu|nhom_sp' -> dòng. */
export async function layGiaiTrinhHeSo(cycledate) {
  const rows = await rpc('ds_giai_trinh_he_so', { p_cycledate: cycledate })
  return new Map(rows.map((r) => [`${r.bu}|${r.nhom_sp}`, r]))
}
/** Nội dung rỗng = xoá; thangDuKien 'YYYY-MM' (bắt buộc khi có nội dung). */
export const luuGiaiTrinhHeSo = (cycledate, bu, nhomSp, noiDung, thangDuKien, heSo, heSoTc) =>
  rpc('luu_giai_trinh_he_so', {
    p_cycledate: cycledate,
    p_bu: bu,
    p_nhom_sp: nhomSp,
    p_noi_dung: noiDung,
    p_thang_du_kien: thangDuKien ? `${thangDuKien}-01` : null,
    p_he_so: heSo,
    p_he_so_tieu_chuan: heSoTc,
  })

/**
 * Giải trình hệ số tồn kho theo sản phẩm (migration 0028): Map 'bu|nhom_sp' -> Map(dong_sp -> dòng).
 * dong_sp '' = các mã chưa có dòng sản phẩm.
 */
export async function layGiaiTrinhHeSoSp(cycledate) {
  const rows = await rpc('ds_giai_trinh_he_so_sp', { p_cycledate: cycledate })
  const m = new Map()
  for (const r of rows) {
    const k = `${r.bu}|${r.nhom_sp}`
    if (!m.has(k)) m.set(k, new Map())
    m.get(k).set(r.dong_sp || '', r)
  }
  return m
}
/** Sản phẩm của 1 nhóm SP, giá trị tồn đang sử dụng (tử số hệ số) lớn trước. */
export const layHeSoSanPham = async (cycledate, khoi, bu, nhomSp) =>
  (await rpc('he_so_san_pham', { p_cycledate: cycledate, p_khoi: khoi, p_bu: bu, p_nhom_sp: nhomSp })).map((r) => ({
    dong_sp: r.dong_sp || '',
    so_ma: Number(r.so_ma) || 0,
    so_luong: Number(r.so_luong) || 0,
    gia_tri: Number(r.gia_tri) || 0,
  }))
/** sp: [{ dong_sp, gia_tri }]; nội dung rỗng = xoá; thangDuKien 'YYYY-MM' (bắt buộc khi có nội dung). */
export const luuGiaiTrinhHeSoSp = (cycledate, bu, nhomSp, sp, noiDung, thangDuKien, heSo, heSoTc) =>
  rpc('luu_giai_trinh_he_so_sp', {
    p_cycledate: cycledate,
    p_bu: bu,
    p_nhom_sp: nhomSp,
    p_dong_sp: sp.map((x) => x.dong_sp),
    p_gia_tri: sp.map((x) => x.gia_tri ?? null),
    p_noi_dung: noiDung,
    p_thang_du_kien: thangDuKien ? `${thangDuKien}-01` : null,
    p_he_so: heSo,
    p_he_so_tieu_chuan: heSoTc,
  })

/** 'YYYY-MM-DD' -> 'YYYY-MM' (giá trị của input type=month). */
export const thangInput = (d) => (d ? String(d).slice(0, 7) : '')
/** 'YYYY-MM-DD' -> 'MM/YYYY' để hiển thị. */
export const fmtThang = (d) => (d ? String(d).slice(0, 7) : '')

/**
 * Tải toàn bộ số liệu cho 1 báo cáo:
 *  - hiện tại: bao_cao(snapshot)
 *  - 5 kỳ trước: ton_kho_ky đã chốt; kỳ nào chưa chốt thì tính từ snapshot gần nhất
 *    <= cuối tháng (trong 15 ngày), ghi rõ nguồn.
 * periods: 3 kỳ trước (bảng Excel, so sánh, xuất Excel); periodsXh: 5 kỳ trước (tab Xu hướng, tối đa 6 kỳ cả kỳ này).
 */
export async function taiBaoCao(cycledate, khoi, snapshots) {
  const ky = kyTruoc(cycledate, SO_KY_XU_HUONG - 1)
  const [rows, info, daChot, ten] = await Promise.all([
    rpc('bao_cao', { p_cycledate: cycledate, p_khoi: khoi }),
    rpc('thong_tin_snapshot', { p_cycledate: cycledate, p_khoi: khoi }),
    rpc('ds_ton_kho_ky', { p_khoi: khoi, p_tu: ky[0], p_den: ky[ky.length - 1] }),
    rpc('ds_ten_hien_thi'),
  ])
  const periods = await Promise.all(
    ky.map(async (k) => {
      if (k.slice(0, 7) < THANG_BAT_DAU) return { ky: k, nguon: 'Chưa có số liệu', boQua: true, bang: bangKy([]) }
      const stored = daChot.filter((r) => r.ky === k)
      // Kỳ đã chốt có thể chỉ có vài chỉ tiêu (vd. chỉ tong_kd lấy từ cột "kỳ trước" của file
      // tháng sau): chỉ tiêu nào thiếu thì bổ sung từ snapshot, chỉ tiêu đã chốt giữ nguyên.
      // ton_kho_ky không lưu GV bán TB: luôn lấy từ snapshot (nếu có) để tính hệ số tồn kho.
      const thieu = [...CHI_TIEU, 'gv_ban_tb', ...COT_GOC].filter((ct) => bangKy(stored).get('', '', ct) == null)
      const han = iso(new Date(parseIso(k).getTime() - 15 * 86400000))
      const snap = snapshots.find((s) => s <= k && s >= han)
      if (!snap) return { ky: k, nguon: stored.length ? 'Đã chốt' : 'Chưa có số liệu', bang: bangKy(stored) }
      const r = await rpc('bao_cao', { p_cycledate: snap, p_khoi: khoi })
      const boSung = tuBaoCao(r).filter((e) => thieu.includes(e.chi_tieu))
      return {
        ky: k,
        snap, // snapshot dùng cho kỳ (xem chi tiết lô của kỳ cũ)
        nguon: !stored.length
          ? `Ước tính từ snapshot ${fmtNgay(snap)}`
          : thieu.some((ct) => CHI_TIEU.includes(ct))
            ? `Đã chốt, bổ sung từ snapshot ${fmtNgay(snap)}`
            : 'Đã chốt',
        bang: bangKy([...stored, ...boSung]),
      }
    }),
  )
  return { rows: num(rows), info: info?.[0] || null, periods: periods.slice(-3), periodsXh: periods, ten: tenHienThi(ten) }
}

/** Tên BU / nhóm SP theo danh mục dùng chung; không có trong danh mục thì giữ tên Excel. */
function tenHienThi(rows) {
  const m = new Map(rows.map((r) => [`${r.bu}|${r.nhom_sp}`, r.ten]))
  return {
    bu: (bu) => m.get(`${bu}|`) || bu,
    nhom: (bu, nhom) => m.get(`${bu}|${nhom}`) || nhom,
  }
}

/**
 * Tháng cho phép chọn: snapshot mới nhất mỗi tháng, chỉ giữ tháng đủ dữ liệu
 * (có warnington để phân loại luân chuyển/CLC). Không tháng nào đủ thì trả tất cả.
 */
export async function layDanhSachThang() {
  const rows = (await rpc('ds_thang')).filter((r) => r.thang >= THANG_BAT_DAU)
  const du = rows.filter((r) => Number(r.co_warnington) > 0)
  return du.length ? du : rows
}

/** Tháng của kỳ (cycledate) chưa kết thúc: cùng tháng hoặc sau tháng hiện tại. */
export const thangChuaHet = (cycledate, homNay = new Date()) =>
  !!cycledate && cycledate.slice(0, 7) >= iso(homNay).slice(0, 7)

/** Kỳ mặc định: tháng gần nhất đã hết; không có thì lấy kỳ đầu danh sách. */
export const kyMacDinh = (ds) => ds.find((c) => !thangChuaHet(c)) || ds[0] || null

export const pct =(a, b) => (a == null || b == null || b === 0 ? null : (a - b) / b)

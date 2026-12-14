const nf0 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 })
const nf1 = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const nf2 = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const nf3 = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })

/** Triệu VNĐ, không lẻ. 0 hiển thị "-" như Excel kế toán. */
export const fmtTr = (v) => (v == null || Number.isNaN(v) ? '' : Math.abs(v) < 0.5 ? '-' : nf0.format(v))
/** Triệu VNĐ, 3 số lẻ (bảng chi tiết lô): phẩy thập phân, chấm hàng nghìn. 0 hiển thị "-". */
export const fmtTr3 = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? '' : Number(v) === 0 ? '-' : nf3.format(v))
export const fmtPct = (v, sign = false) =>
  v == null || !Number.isFinite(v) ? '' : `${sign && v > 0 ? '+' : ''}${nf1.format(v * 100)}%`
export const fmtHs = (v) => (v == null || !Number.isFinite(v) ? '' : nf2.format(v))
export const fmtSo = (v) => (v == null ? '' : nf0.format(v))
export const fmtVnd = (v) => (v == null ? '' : nf0.format(v))
/** Tỷ VNĐ cho thẻ KPI */
export const fmtTy = (v) => (v == null ? '–' : nf1.format(v / 1000))

// ════════════════════════════════════════════════════════════════════════
// inventory-api — cổng đọc dữ liệu cho dashboard báo cáo tồn kho.
//
//   POST /functions/v1/inventory-api
//   headers: apikey, x-portal-token: <vmed_token>  (token của sale_target-login, dùng chung với portal)
//   body   : { fn, args }
//
//   fn = một RPC đọc trong schema app_inventory (xem RPC_DOC) → { ok, data }
//        kiem_tra chỉ admin (RPC_ROLE), role khác nhận 403 no_permission.
//   fn = luu_giai_trinh → ghi giải trình theo mã Bravo; p_nguoi do server điền từ token.
//   fn = luu_giai_trinh_nhieu_loai → như luu_giai_trinh, nhiều loại một lần (màn chi tiết gộp mọi loại).
//   fn = luu_giai_trinh_lo → giải trình theo từng lô cho nhóm giải trình theo lô (_nhom_gt_theo_lo, migration 0030):
//        chỉ product_manager có nhóm đó trong users.scope / users.nhom_san_pham được ghi. Nhóm này không ghi được
//        qua luu_giai_trinh / luu_giai_trinh_nhieu_loai. chi_tiet trả thêm duoc_ghi_lo cho từng dòng.
//   fn = nap_excel → nạp file báo cáo Excel đã đọc trên trình duyệt (p_ghi=false: chỉ xem trước). Chỉ admin.
//   fn = he_so_tieu_chuan / luu_he_so_tieu_chuan → đọc / sửa số tháng đặt + safety stock (hệ số tồn kho
//        tiêu chuẩn) dùng chung với app Đặt hàng (app_order.app_config 'goi_y'). Sửa chỉ admin; đổi số tháng
//        đặt mặc định thì tính lại cache usage_indicators.
//   fn = ds_giai_trinh_he_so / luu_giai_trinh_he_so → giải trình hệ số tồn kho TB theo BU × nhóm SP.
//   fn = he_so_san_pham → giá trị tồn đang sử dụng theo sản phẩm của 1 nhóm SP (màn giải trình hệ số).
//   fn = ds_giai_trinh_he_so_sp / luu_giai_trinh_he_so_sp → giải trình hệ số tồn kho theo sản phẩm.
//   fn = 'lam_moi'  → { ok, token, expiresAt }  cấp lại token 2h (thông tin đọc lại từ shared.users)
//
//   product_manager và area_manager chỉ thấy các BU mình phụ trách, đủ mọi nhóm SP của BU đó: BU lấy từ users.bu
//   (chcs / thnk / cttm, đổi qua map_bu; "all" = mọi BU) cộng BU của các nhóm ghi ở users.scope (qua map_nhom).
//   Server lọc kết quả bao_cao / chi_tiet / ds_ton_kho_ky / tong_hop_giai_trinh / ds_giai_trinh và từ chối
//   luu_giai_trinh / luu_giai_trinh_nhieu_loai cho mã ngoài BU. Dòng tổng khối của kỳ đã chốt bị bỏ, client tự cộng từ các BU được xem.
//   Không xác định được BU nào = không thấy gì.
//
//   Anon không gọi RPC trực tiếp được nữa (migration 20261030000006): mọi lần đọc phải có token
//   hợp lệ và tài khoản còn active trong shared.users.
//
// Secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, TOKEN_SECRET (dùng chung với sale_target-login).
// Deploy : supabase functions deploy inventory-api --no-verify-jwt --project-ref nrfxymnfmjhbsgpipvkb
// ════════════════════════════════════════════════════════════════════════
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const RPC_DOC = new Set([
  "ds_snapshot", "ds_khoi", "ds_thang", "ds_ten_hien_thi", "ds_ton_kho_ky",
  "bao_cao", "thong_tin_snapshot", "chi_tiet", "kiem_tra", "ds_giai_trinh", "tong_hop_giai_trinh",
  "he_so_tieu_chuan", "ds_giai_trinh_he_so", "he_so_san_pham", "ds_giai_trinh_he_so_sp", "gt_da_xu_ly",
]);
// RPC ghi: server tự điền người cập nhật (p_nguoi) từ token, không lấy từ client.
const RPC_GHI = new Set(["luu_giai_trinh", "luu_giai_trinh_nhieu_loai", "luu_giai_trinh_lo", "nap_excel", "luu_he_so_tieu_chuan", "luu_giai_trinh_he_so", "luu_giai_trinh_he_so_sp"]);
// Role được xem báo cáo; rỗng = mọi tài khoản đang active.
const ROLE_DUOC_XEM: string[] = [];
// RPC chỉ một số role được gọi (tab "Kiểm tra dữ liệu" và nạp file Excel chỉ admin).
// Giải trình: thêm role vào luu_giai_trinh để giới hạn người được ghi (chưa khai = mọi tài khoản active).
const RPC_ROLE: Record<string, string[]> = { kiem_tra: ["admin"], nap_excel: ["admin"], luu_he_so_tieu_chuan: ["admin"] };
// Role chỉ xem BU mình phụ trách.
const ROLE_THEO_BU = new Set(["product_manager", "area_manager"]);
// RPC trả dòng có cột bu: lọc theo BU được xem.
const RPC_LOC_BU = new Set(["bao_cao", "chi_tiet", "ds_ton_kho_ky", "tong_hop_giai_trinh", "gt_da_xu_ly", "ds_giai_trinh_he_so", "he_so_san_pham", "ds_giai_trinh_he_so_sp"]);
const TOKEN_TTL_SEC = 2 * 60 * 60;

const ALLOWED_ORIGINS = ["https://vietmedical-vmed.github.io"];
const LOCALHOST_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) || LOCALHOST_RE.test(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-portal-token",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string) { super(message ?? code); }
}

Deno.serve(async (req) => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(req), "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);

  const secret = Deno.env.get("TOKEN_SECRET");
  if (!secret) return json({ ok: false, error: "config_error" }, 500);

  try {
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { throw new HttpError(400, "bad_body"); }

    const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", (Deno.env.get("SERVICE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) ?? "");
    const user = await requireUser(db, req.headers.get("x-portal-token") ?? "", secret);
    const fn = String(body.fn ?? "");

    if (fn === "lam_moi") {
      const exp = Math.floor(Date.now() / 1000) + TOKEN_TTL_SEC;
      const token = await signToken({
        username: user.username,
        ho_ten: user.ho_va_ten || user.username,
        role: String(user.role || "").toLowerCase(),
        mien: user.mien || "MB",
        bu: user.bu ?? "",
        scope: user.scope ?? "",
        nhom_san_pham: user.nhom_san_pham ?? "",
        exp,
      }, secret);
      return json({ ok: true, token, expiresAt: exp });
    }

    if (!RPC_DOC.has(fn) && !RPC_GHI.has(fn)) throw new HttpError(400, "unknown_fn");
    if (RPC_ROLE[fn] && !RPC_ROLE[fn].includes(String(user.role ?? "").trim().toLowerCase())) {
      throw new HttpError(403, "no_permission", fn === "kiem_tra" ? "Chỉ admin được xem kiểm tra dữ liệu" : "Tài khoản không có quyền thực hiện thao tác này");
    }
    const args = body.args && typeof body.args === "object" ? { ...body.args as Record<string, unknown> } : {};
    // Log cấu hình của app Đặt hàng ghi username, giữ cùng cách
    if (RPC_GHI.has(fn)) args.p_nguoi = fn === "luu_he_so_tieu_chuan" ? user.username : user.ho_va_ten || user.username;
    const buXem = await buDuocXem(db, user);

    // Nhóm giải trình theo lô: chỉ PM của nhóm, chỉ qua luu_giai_trinh_lo
    if (fn === "luu_giai_trinh" || fn === "luu_giai_trinh_nhieu_loai" || fn === "luu_giai_trinh_lo") {
      const ma = Array.isArray(args.p_ma_bravo) ? [...new Set((args.p_ma_bravo as unknown[]).map(String))] : [];
      const theoLo = await nhomGtLo(db, ma);
      if (fn !== "luu_giai_trinh_lo" && theoLo.size) {
        throw new HttpError(403, "no_permission", `Nhóm ${[...new Set(theoLo.values())].join(", ")} giải trình theo từng lô: tick từng lô ở màn chi tiết lô`);
      }
      if (fn === "luu_giai_trinh_lo") {
        if (ma.some((m) => !theoLo.has(m))) throw new HttpError(400, "bad_args", "Có mã hàng không thuộc nhóm giải trình theo lô");
        const khongQuyen = [...new Set(theoLo.values())].filter((n) => !duocGhiLo(user, n));
        if (khongQuyen.length) {
          throw new HttpError(403, "no_permission", `Chỉ PM của nhóm ${khongQuyen.join(", ")} được giải trình nhóm này`);
        }
      }
    }

    if (buXem && (fn === "luu_giai_trinh" || fn === "luu_giai_trinh_nhieu_loai" || fn === "luu_giai_trinh_lo")) {
      const ma = Array.isArray(args.p_ma_bravo) ? (args.p_ma_bravo as unknown[]).map(String) : [];
      const cuaMa = await buCuaMa(db, String(args.p_cycledate ?? ""), ma);
      if (ma.some((m) => !buXem.has(chuan(cuaMa.get(m))))) {
        throw new HttpError(403, "no_permission", "Có mã hàng không thuộc BU bạn phụ trách");
      }
    }

    if (buXem && (fn === "luu_giai_trinh_he_so" || fn === "luu_giai_trinh_he_so_sp") && !buXem.has(chuan(args.p_bu))) {
      throw new HttpError(403, "no_permission", "Nhóm SP không thuộc BU bạn phụ trách");
    }

    const { data, error } = await db.schema("app_inventory").rpc(fn, args);
    if (error) throw new HttpError(400, "rpc_error", error.message);
    // Số tháng đặt mặc định quyết định số tháng KH trong cache chỉ số của app Đặt hàng (như saveConfig bên đó)
    if (fn === "luu_he_so_tieu_chuan" && args.p_so_thang_dat != null) {
      try { await db.rpc("refresh_usage_indicators"); } catch (e) { console.error("refresh_usage_indicators", e); }
    }
    // Chi tiết lô: dòng của nhóm giải trình theo lô ghi kèm người đang xem có được tick không
    if (fn === "chi_tiet" && Array.isArray(data)) {
      for (const r of data as Record<string, unknown>[]) if (r.nhom_gt_lo) r.duoc_ghi_lo = duocGhiLo(user, r.nhom_gt_lo);
    }
    if (!buXem || !Array.isArray(data)) return json({ ok: true, data });

    let rows = data as Record<string, unknown>[];
    if (RPC_LOC_BU.has(fn)) rows = rows.filter((r) => buXem.has(chuan(r.bu)));
    else if (fn === "ds_giai_trinh" && rows.length) {
      const cuaMa = await buCuaMa(db, String(args.p_cycledate ?? ""), [...new Set(rows.map((r) => String(r.ma_bravo)))]);
      rows = rows.filter((r) => buXem.has(chuan(cuaMa.get(String(r.ma_bravo)))));
    }
    return json({ ok: true, data: rows });
  } catch (e) {
    if (e instanceof HttpError) return json({ ok: false, error: e.code, message: e.message }, e.status);
    console.error(e);
    return json({ ok: false, error: "server_error", message: String((e as Error)?.message || e) }, 500);
  }
});

// ---------- Auth ----------
// Không tin role trong token: đọc lại shared.users để chắc tài khoản còn active.
interface User {
  username: string; role: string; scope: string; bu: string; mien: string;
  nhom_san_pham: string; ho_va_ten: string; active: boolean;
}

async function requireUser(db: SupabaseClient, token: string, secret: string): Promise<User> {
  const username = await verifyToken(token, secret);
  if (!username) throw new HttpError(401, "token_expired", "Phiên đăng nhập đã hết hạn");
  const { data, error } = await db.schema("shared").from("users")
    .select("username, role, scope, bu, mien, nhom_san_pham, ho_va_ten, active")
    .eq("username", username).maybeSingle();
  if (error) throw error;
  if (!data || data.active === false) throw new HttpError(403, "forbidden", "Tài khoản không tồn tại hoặc đã bị khoá");
  const role = String(data.role ?? "").trim().toLowerCase();
  if (ROLE_DUOC_XEM.length && !ROLE_DUOC_XEM.includes(role)) {
    throw new HttpError(403, "forbidden", "Tài khoản không có quyền xem báo cáo tồn kho");
  }
  return data as User;
}

// ---------- Phạm vi BU ----------
const chuan = (s: unknown) => String(s ?? "").normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
const tach = (s: unknown) => String(s ?? "").split(/[,;]/).map(chuan).filter(Boolean);

// null = xem mọi BU. product_manager / area_manager: tập BU (tên báo cáo tồn kho, đã chuẩn hoá) gồm
//  - users.bu: mã BU dùng chung (chcs / thnk / cttm) đổi qua map_bu, hoặc ghi thẳng tên báo cáo (CTCH...);
//    có "all" = mọi BU;
//  - BU của các nhóm ở users.scope (tên danh mục chung hoặc tên báo cáo, đổi qua map_nhom).
// Nhờ vậy PM thấy đủ nhóm SP của BU kể cả nhóm không ghi trong scope (vd Máy chính, Others-NSCT).
async function buDuocXem(db: SupabaseClient, user: User): Promise<Set<string> | null> {
  if (!ROLE_THEO_BU.has(String(user.role ?? "").trim().toLowerCase())) return null;
  const maBu = new Set(tach(user.bu));
  if (maBu.has("all")) return null;
  const nhom = new Set(tach(user.scope));
  const [mb, mn] = await Promise.all([
    db.schema("app_inventory").from("map_bu").select("bu, bu_code"),
    db.schema("app_inventory").from("map_nhom").select("bu, nhom_sp, nhom_san_pham"),
  ]);
  if (mb.error) throw mb.error;
  if (mn.error) throw mn.error;
  const out = new Set<string>();
  for (const r of mb.data ?? []) if (maBu.has(chuan(r.bu_code)) || maBu.has(chuan(r.bu))) out.add(chuan(r.bu));
  for (const r of mn.data ?? []) if (nhom.has(chuan(r.nhom_san_pham)) || nhom.has(chuan(r.nhom_sp))) out.add(chuan(r.bu));
  return out;
}

// Nhóm giải trình theo lô: admin ghi mọi nhóm; product_manager chỉ nhóm (tên nhóm danh mục) trong
// users.scope / users.nhom_san_pham.
function duocGhiLo(user: User, nhom: unknown): boolean {
  const role = String(user.role ?? "").trim().toLowerCase();
  if (role === "admin") return true;
  if (role !== "product_manager") return false;
  return new Set([...tach(user.scope), ...tach(user.nhom_san_pham)]).has(chuan(nhom));
}

// Mã Bravo → nhóm danh mục, chỉ các mã giải trình theo lô.
async function nhomGtLo(db: SupabaseClient, ma: string[]): Promise<Map<string, string>> {
  if (!ma.length) return new Map();
  const { data, error } = await db.schema("app_inventory").rpc("nhom_gt_lo", { p_ma_bravo: ma });
  if (error) throw new HttpError(400, "rpc_error", error.message);
  return new Map((data ?? []).map((r: { ma_bravo: string; nhom: string }) => [r.ma_bravo, r.nhom]));
}

// Mã Bravo → BU theo master hiệu lực tại ngày snapshot.
async function buCuaMa(db: SupabaseClient, cycledate: string, ma: string[]): Promise<Map<string, string>> {
  if (!ma.length) return new Map();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cycledate)) throw new HttpError(400, "bad_args", "Thiếu ngày snapshot");
  const { data, error } = await db.schema("app_inventory").rpc("nhom_cua_ma", { p_cycledate: cycledate, p_ma_bravo: ma });
  if (error) throw new HttpError(400, "rpc_error", error.message);
  return new Map((data ?? []).map((r: { ma_bravo: string; bu: string }) => [r.ma_bravo, r.bu]));
}

// Token chuẩn chung: base64url(JSON payload).base64url(hmacSHA256(payload, TOKEN_SECRET))
const enc = new TextEncoder();

function b64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmac(secret: string, msg: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}

async function signToken(payload: Record<string, unknown>, secret: string) {
  const p = b64url(enc.encode(JSON.stringify(payload)));
  return `${p}.${b64url(await hmac(secret, p))}`;
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function verifyToken(token: string, secret: string): Promise<string | null> {
  const [p, sig] = String(token).split(".");
  if (!p || !sig) return null;
  if (!timingSafeEqual(sig, b64url(await hmac(secret, p)))) return null;
  try {
    const bin = atob(p.replace(/-/g, "+").replace(/_/g, "/"));
    const payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    if (!payload.exp || Math.floor(Date.now() / 1000) > payload.exp) return null;
    return (payload.username ?? payload.u ?? null) as string | null;
  } catch {
    return null;
  }
}

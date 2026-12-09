import { NextResponse } from "next/server";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";

// Nilai default dulu dipakai sebagai fallback. Itu berarti siapa pun yang tahu
// string default-nya bisa menandatangani cookie admin sendiri — tanpa pernah
// menebak password. Sekarang tidak ada fallback: kalau ADMIN_SECRET kosong,
// terlalu pendek, atau masih nilai contoh, login dan verifikasi cookie gagal.
//
// Dibaca saat dipanggil, bukan di top-level: modul ini ikut di-import saat
// `next build`, dan build tidak punya env produksi. Throw di top-level akan
// menggagalkan build, bukan menggagalkan penyerang.
const DEFAULT_SECRET = "change-me-to-a-long-random-string";

function secret(): Uint8Array {
  const raw = process.env.ADMIN_SECRET;
  if (!raw || raw === DEFAULT_SECRET || raw.length < 32) {
    throw new Error(
      "[auth] ADMIN_SECRET kosong, masih nilai contoh, atau kurang dari 32 karakter. " +
        "Buat dengan: openssl rand -hex 32"
    );
  }
  return new TextEncoder().encode(raw);
}

const TOKEN_NAME = "admin_token";
const TOKEN_MAX_AGE = 60 * 60 * 8; // 8 hours

// bcrypt hanya menerima hash 60 karakter ($2a$/$2b$/$2y$ + cost + salt + digest).
// Nilai yang DIISI tetapi tidak berbentuk itu membuat setiap percobaan login
// ditolak dengan 401 biasa — tanpa petunjuk apa pun di UI maupun di log, jadi
// tampak seperti "password salah" padahal password-nya tidak pernah dibandingkan.
// Diperiksa sekali di sini supaya penyebabnya muncul eksplisit saat container
// start, bukan jadi teka-teki berjam-jam.
const ADMIN_HASH = process.env.ADMIN_PASSWORD_HASH;
if (!ADMIN_HASH) {
  console.error("[auth] ADMIN_PASSWORD_HASH kosong — semua login admin ditolak.");
} else if (!/^\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}$/.test(ADMIN_HASH)) {
  console.error(
    "[auth] ADMIN_PASSWORD_HASH di-set tetapi bukan hash bcrypt yang sah " +
      `(${ADMIN_HASH.length} karakter; harus tepat 60). Semua login admin akan ditolak. ` +
      "Buat hash baru dengan: npm run admin:hash -- 'passwordBaru'"
  );
}
if (!process.env.ADMIN_SECRET || process.env.ADMIN_SECRET.length < 32) {
  console.error(
    "[auth] ADMIN_SECRET kosong atau kurang dari 32 karakter. Login admin akan " +
      "gagal dengan 500 SETELAH password lolos. Buat dengan: openssl rand -hex 32"
  );
}

export async function createToken(): Promise<string> {
  return new SignJWT({ role: "admin" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${TOKEN_MAX_AGE}s`)
    .sign(secret());
}

export async function verifyToken(token: string): Promise<boolean> {
  try {
    await jwtVerify(token, secret());
    return true;
  } catch {
    return false;
  }
}

export async function validateAdminPassword(password: string): Promise<boolean> {
  const adminHash = process.env.ADMIN_PASSWORD_HASH;
  if (!adminHash) {
    // Dulu di sini ada fallback ke password "admin123" kalau hash tidak di-set.
    // Itu kredensial default yang diketahui publik dan aktif tanpa ada yang
    // menyadarinya — satu-satunya yang dibutuhkan penyerang untuk masuk /admin.
    // Sekarang gagal tertutup: tanpa hash, tidak ada yang bisa login.
    console.error(
      "[auth] ADMIN_PASSWORD_HASH kosong — login admin ditolak. " +
        "Buat dengan: node -e \"console.log(require('bcryptjs').hashSync('passwordBaru', 12))\""
    );
    return false;
  }
  // Hash yang bentuknya salah tidak akan pernah cocok; dilaporkan di top-level
  // file ini saat start, jadi cukup tolak di sini.
  if (!/^\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}$/.test(adminHash)) return false;
  return bcrypt.compare(password, adminHash);
}

export async function getAdminFromCookie(): Promise<boolean> {
  const cookieStore = await cookies();
  const token = cookieStore.get(TOKEN_NAME)?.value;
  if (!token) return false;
  return verifyToken(token);
}

export async function setAdminCookie(response: NextResponse) {
  const token = await createToken();
  response.cookies.set(TOKEN_NAME, token, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    maxAge: TOKEN_MAX_AGE,
    path: "/",
    // Domain needed for subdomain cookies (e.g. .its.theonezone.my.id)
    // Will auto-detect from Host header in Next.js 14+
    domain: process.env.COOKIE_DOMAIN,
  });
  return response;
}

export async function removeAdminCookie(response: NextResponse) {
  response.cookies.set(TOKEN_NAME, "", {
    maxAge: 0,
    path: "/",
    domain: process.env.COOKIE_DOMAIN,
  });
  return response;
}
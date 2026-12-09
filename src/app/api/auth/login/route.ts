import { NextRequest, NextResponse } from "next/server";
import { validateAdminPassword, setAdminCookie } from "@/lib/auth";

// Pembatas percobaan login per IP. bcrypt saja tidak cukup: bcrypt membuat
// setiap tebakan lambat BAGI PENYERANG, tapi tidak membatasi berapa banyak
// tebakan yang boleh ia kirim, dan tiap tebakan memakan CPU server.
//
// ponytail: in-memory, per proses. Cukup untuk satu container (deployment ini
// satu instance — lihat docker-compose.prod.yml). Kalau nanti di-scale ke
// beberapa replika, pindahkan ke Redis atau batasi di reverse proxy.
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;
const attempts = new Map<string, { count: number; resetAt: number }>();

function clientIp(req: NextRequest): string {
  // Di belakang Cloudflare/proxy, koneksi datang dari proxy — tanpa header ini
  // semua orang berbagi satu kuota dan penyerang bisa mengunci admin keluar.
  return (
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    "unknown"
  );
}

function limited(ip: string): boolean {
  const now = Date.now();
  const entry = attempts.get(ip);
  if (!entry || now > entry.resetAt) {
    attempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > MAX_ATTEMPTS;
}

// POST /api/auth/login
export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  if (limited(ip)) {
    return NextResponse.json(
      { error: "Terlalu banyak percobaan. Coba lagi nanti." },
      { status: 429 }
    );
  }

  try {
    const { password } = await req.json();
    const valid = await validateAdminPassword(String(password ?? ""));
    if (!valid) {
      return NextResponse.json({ error: "Invalid password" }, { status: 401 });
    }
    const response = NextResponse.json({ success: true });
    await setAdminCookie(response);
    return response;
  } catch (e) {
    // Tanpa ini penyebabnya hilang: ADMIN_SECRET tidak sah membuat
    // setAdminCookie melempar, dan UI melaporkannya sebagai "Password salah".
    console.error("[auth/login]", e);
    return NextResponse.json({ error: "Login failed" }, { status: 500 });
  }
}
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Gambar disajikan dari route sendiri (/api/images/[id]), jadi tidak ada
    // domain eksternal yang perlu didaftarkan di sini.
    remotePatterns: [],
    // Optimizer Next (/api/_next/image) DIMATIKAN.
    //
    // Semua <Image> di halaman publik sudah `unoptimized`, jadi endpoint ini
    // tidak dipakai siapa pun — tapi tetap terdaftar dan bisa dipanggil
    // langsung. Beberapa CVE RCE/DoS Next menyerang justru endpoint itu
    // (GHSA-2464-fhr4-w9xw, GHSA-2xp9-vwfh-vxw4, GHSA-q8wf-6r8g-63ch).
    // Mematikannya menghapus seluruh permukaan serangnya, bukan cuma
    // menambal satu per satu.
    unoptimized: true,
  },
  // pg memakai require dinamis dan native binding opsional; kalau ikut di-bundle
  // bundler, hasilnya sering gagal saat runtime. Dibiarkan sebagai package
  // eksternal supaya di-resolve Node seperti biasa.
  serverExternalPackages: ["pg"],
  // ISR: daripada full static export, kita pakai Node.js runtime
  // agar API routes + revalidation berfungsi
  output: "standalone",
  // Header keamanan. Tanpa ini tidak ada satu pun dari ini yang dikirim, dan
  // halaman admin berbagi origin dengan seluruh isi yang bisa diedit admin.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // CSP: script hanya dari origin sendiri. `unsafe-inline` masih perlu
          // karena Next menyuntikkan bootstrap inline; nonce akan lebih ketat
          // tapi menuntut middleware + setiap script diberi nonce. Untuk
          // sekarang, memblokir script EKSTERNAL sudah memutus jalur eksfiltrasi
          // yang paling umum. `frame-ancestors 'none'` menutup clickjacking.
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
          },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
          // Matikan seluruh API browser yang tidak dipakai aplikasi ini.
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;

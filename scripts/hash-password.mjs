#!/usr/bin/env node
// Membuat hash bcrypt untuk ADMIN_PASSWORD_HASH.
//
// Lewat argumen (riwayat shell tidak menyimpan password):
//   npm run admin:hash -- 'passwordAnda'
//
// Atau lewat stdin, supaya password tidak muncul di daftar proses (ps):
//   read -rs PW && printf '%s' "$PW" | npm run admin:hash --silent
//
// ponytail: tidak ada file .env yang ditulis — hash dicetak saja. Menulis ke
// file butuh tahu env mana yang dituju, dan salah tulis di server produksi
// lebih buruk daripada satu kali salin-tempel.
import bcrypt from "bcryptjs";

const fromArg = process.argv[2];
const pw = fromArg?.trim()
  ? fromArg.trim()
  : (await new Promise((res) => {
      let d = "";
      process.stdin.on("data", (c) => (d += c)).on("end", () => res(d));
    })).trim();

if (!pw) {
  console.error("Usage: npm run admin:hash -- 'passwordAnda'");
  console.error("   atau: read -rs PW && printf '%s' \"$PW\" | npm run admin:hash --silent");
  process.exit(1);
}

// Cost 12 (~250ms/percobaan). Kode lama memakai 10; 12 masih wajar untuk login
// admin yang jarang, dan memperlambat brute-force bila hash bocor.
console.log(await bcrypt.hash(pw, 12));

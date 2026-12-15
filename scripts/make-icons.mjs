// Menghasilkan src/app/icon.svg dan src/app/apple-icon.png dari satu sumber.
//
// Mark: satu huruf "D" di kotak aksen, bukan "DP".
//
// Alasannya ukuran, bukan selera. Tab browser menampilkan favicon 16x16. Dua
// huruf di 16px berarti tiap huruf ~7px lebar — di bawah itu bentuknya melebur,
// dan "DP" terbaca sebagai satu blok. Satu huruf dengan counter besar tetap
// terbaca sebagai huruf, bahkan di 16px. Monogram lengkap tetap ada di tempat
// yang muat: nama di hero, dan apple-icon 180px.
//
// Grid (viewBox 1000): cap 200..800, stroke 150.
//   stem x250..400, mangkuk luar mencapai x780, counter ⌀300 (≈5px di 16px).
//
// Warna dari tokens.css (--color-accent, --color-accent-hover). Ikon memakai
// warna yang sudah ada di halaman, bukan memperkenalkan warna keempat.
//
// Jalankan: node scripts/make-icons.mjs
//
// ponytail: bukan langkah build. Ikon jarang berubah, hasilnya di-commit
// seperti aset lain. Kalau nanti ikon harus mengikuti tema gelap/terang,
// pindahkan ke src/app/icon.tsx (ImageResponse) dan hapus skrip ini.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const ACCENT = "#2b5cd9"; // --color-accent, oklch(52% 0.20 256)
const ACCENT_DEEP = "#1f47b0"; // --color-accent-hover

// Bounding box 250..780 x 200..800 — dipakai untuk menghitung offset pemusatan.
const BOX = { left: 250, right: 780, top: 200, bottom: 800 };
const dx = (1000 - (BOX.right - BOX.left)) / 2 - BOX.left;
const dy = (1000 - (BOX.bottom - BOX.top)) / 2 - BOX.top;

// fill-rule evenodd: subpath kedua adalah LUBANG.
const D =
  "M250 200H480A300 300 0 0 1 480 800H250Z" +
  "M400 350A150 150 0 0 1 400 650Z";

function svg(size = 64, radius = 220) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="${size}" height="${size}" role="img" aria-label="Diwan Purnama">
<defs>
  <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="${ACCENT}"/>
    <stop offset="1" stop-color="${ACCENT_DEEP}"/>
  </linearGradient>
</defs>
<rect width="1000" height="1000" rx="${radius}" fill="url(#g)"/>
<path fill="#fff" fill-rule="evenodd" transform="translate(${dx} ${dy})" d="${D}"/>
</svg>`;
}

fs.writeFileSync(path.join(ROOT, "src/app/icon.svg"), svg() + "\n");
console.log("✓ src/app/icon.svg");

// apple-icon.png wajib 180x180 dan tidak boleh transparan. Sudutnya SENGAJA
// kotak (radius 0): iOS memasang mask-nya sendiri, jadi ikon yang sudah
// dibulatkan akan tampak terpangkas dua kali.
await sharp(Buffer.from(svg(180, 0)), { density: 288 })
  .resize(180, 180)
  .flatten({ background: ACCENT })
  .png()
  .toFile(path.join(ROOT, "src/app/apple-icon.png"));
console.log("✓ src/app/apple-icon.png");

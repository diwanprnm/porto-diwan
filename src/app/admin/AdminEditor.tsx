"use client";

import { useState, useEffect } from "react";
// Tipe diambil dari sumbernya, bukan disalin ulang. Sebelumnya file ini punya
// salinan tipe sendiri, dan salinan itu sudah menyimpang dari content/profile.json:
// `contact` ditaruh di dalam `profile` (padahal ada di root) dan `skills` dianggap
// string[] (padahal array {name, category}). Dua penyimpangan itu yang membuat
// halaman ini crash dan berpotensi merusak data saat disimpan.
// `import type` penting di sini: lib/data membaca file lewat "fs", yang tidak boleh
// ikut ke bundle client. Import tipe dihapus saat build, jadi aman.
import type { ProfileDataStored, Skill } from "@/lib/data";
import { isLocale, type Locale } from "@/lib/i18n";
// Helper bersama dengan /admin/projects. Diekstrak ke modul sendiri supaya
// kedua editor memakai aturan pelokalan yang persis sama — lihat catatan di
// editor-shared.ts.
import {
  cleanTextArray,
  makeLocalizers,
} from "./editor-shared";
// ImageField juga dipakai /admin/projects; bentuknya tidak berubah.
import ImageField from "./ImageField";
import Link from "next/link";

// Harus sama dengan CAT_ORDER di src/app/[lang]/page.tsx: halaman depan hanya
// menggambar tile untuk kategori ini. Kategori lain (mis. sisa ketikan bebas
// dari editor lama) tetap ditampilkan di dropdown sebagai opsi tambahan supaya
// tidak hilang diam-diam saat disimpan.
const SKILL_CATEGORIES = ["language", "framework", "database", "devops", "concept"];

export default function AdminEditor() {
  const [data, setData] = useState<ProfileDataStored | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Bahasa yang sedang diedit. Ini BUKAN bahasa tampilan situs — ini pilihan
  // kolom mana yang sedang diisi. Situs selalu menampilkan keduanya sekaligus
  // (satu per URL), jadi editor harus bisa mengisi keduanya.
  const [lang, setLang] = useState<Locale>("en");

  // Bahasa tampilan situs: ke mana alamat utama "/" mengarah. Berbeda dari
  // `lang` di atas, yang hanya memilih kolom yang sedang diisi. Nilai ini
  // tersimpan di tabel `settings` dan dibaca middleware tiap request, jadi
  // menyimpannya langsung mengubah situs — tanpa Save dan tanpa deploy.
  //
  // `null` = belum diketahui. Dipakai untuk menahan tombolnya supaya tidak
  // bisa ditekan sebelum nilai yang berlaku benar-benar terbaca; menekan
  // tombol yang belum tahu keadaan sekarang akan menulis nilai yang salah.
  const [defaultLocale, setDefaultLocale] = useState<Locale | null>(null);
  const [savingLocale, setSavingLocale] = useState(false);
  const [localeMsg, setLocaleMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/profile")
      .then((r) => r.json())
      .then((d) => { setData(d); setLoading(false); })
      .catch(() => { setMsg({ type: "err", text: "Gagal memuat data" }); setLoading(false); });

    fetch("/api/settings/default-locale")
      .then((r) => r.json())
      .then((d) => { if (isLocale(d.locale)) setDefaultLocale(d.locale); })
      // Gagal membaca bukan alasan menutup editor. Panelnya menampilkan
      // "memuat…" dan tombolnya tetap nonaktif — lebih jujur daripada
      // menampilkan pilihan yang belum tentu sesuai isi database.
      .catch(() => {});
  }, []);

  /**
   * Simpan bahasa default situs.
   *
   * Dipisah dari `save()` dan TIDAK ikut dalam tombol Save: ini bukan isi CV,
   * dan menyimpan preferensi situs bersama konten akan mengikat dua hal yang
   * tidak berhubungan — menekan Save karena mengubah satu paragraf tidak boleh
   * ikut memindahkan bahasa halaman depan.
   */
  async function setSiteLocale(locale: Locale) {
    setSavingLocale(true);
    setLocaleMsg(null);
    try {
      const res = await fetch("/api/settings/default-locale", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale }),
      });
      if (res.ok) {
        setDefaultLocale(locale);
        // Perubahan berlaku paling lambat satu siklus cache (10 detik), dan
        // itu memang perlu disebut: tanpa keterangan ini, operator yang membuka
        // "/" lalu melihat bahasa lama akan mengira tombolnya tidak bekerja.
        setLocaleMsg(`✓ Bahasa default: ${locale === "id" ? "Indonesia" : "English"}. Berlaku dalam ~10 detik.`);
      } else {
        const r = await res.json();
        setLocaleMsg(r.error || "Gagal menyimpan bahasa default");
      }
    } catch {
      setLocaleMsg("Network error");
    }
    setSavingLocale(false);
  }

  async function save() {
    if (!data) return;
    setSaving(true);
    setMsg(null);
    // Rapikan dulu sebelum dikirim. onBlur sudah menjalankan ini untuk kolom
    // yang disentuh, tapi Save bisa ditekan tanpa pernah blur — misalnya diklik
    // langsung setelah mengetik. Tanpa ini, baris/spasi sisa ikut terkirim dan
    // ikut tersimpan ke database. Nilai bersihnya dipakai untuk body, bukan
    // cuma di-set ke state: setData belum tentu sudah berlaku saat fetch mulai.
    try {
      // `projects` dibuang dari body: halaman ini tidak mengeditnya, dan daftar
      // yang dibaca saat halaman dibuka bisa sudah basi (project baru dari
      // /admin/projects) — mengirimnya akan menghapus project tersebut.
      // saveProfileData hanya menyentuh tabel projects kalau field-nya ada.
      const body = { ...data, skills: cleanSkills(data.skills) } as Record<string, unknown>;
      delete body.projects;
      const res = await fetch("/api/profile/update", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        const r = await res.json();
        setMsg({ type: "ok", text: `✓ Saved (v${r.version}). Halaman CV sudah di-update.` });
      } else {
        const r = await res.json();
        setMsg({ type: "err", text: r.error || "Gagal menyimpan" });
      }
    } catch {
      setMsg({ type: "err", text: "Network error" });
    }
    setSaving(false);
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.reload();
  }

  if (loading) return <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white">Loading...</div>;
  if (!data) return <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white">Gagal memuat data.</div>;

  // ── Terjemahan: kunci kolom, baca, dan placeholder ──────────────────────
  //
  // Aturannya tinggal di editor-shared.ts, dipakai bersama /admin/projects
  // supaya kedua editor tidak bisa menyimpang satu sama lain. Lihat catatan di
  // sana untuk arti tiap fungsi.
  const { locKey, loc, ph, locArr, phArr } = makeLocalizers(lang);

  // ── Setters ──
  //
  // Dua bentuk, dan bedanya penting:
  //
  //   updateX(...)         → field PROSA. Ditulis ke `k` atau `k_id` sesuai
  //                          bahasa yang sedang diedit (locKey).
  //   updateXNeutral(...)  → field NETRAL BAHASA (nama orang, email, URL, nama
  //                          teknologi). Selalu ditulis ke `k` apa adanya.
  //
  // Dipisah jadi dua fungsi, bukan satu fungsi ber-flag, supaya kekeliruannya
  // punya arah yang AMAN. Kalau field netral keliru memakai versi localized,
  // yang tersimpan adalah kunci `foo_id` yang tidak dikenal dan penyuntingan
  // tampak tidak berefek — kelihatan saat dicoba. Kalau dibalik (default
  // netral), field prosa yang lupa ditandai akan MENIMPA teks Inggris tanpa
  // error apa pun, dan itu kerusakan data yang baru ketahuan setelah lama.
  const updateProfile = (k: string, v: string) =>
    setData({ ...data, profile: { ...data.profile, [locKey(k)]: v } });
  const updateProfileNeutral = (k: string, v: string) =>
    setData({ ...data, profile: { ...data.profile, [k]: v } });

  // contact ada di root ProfileData, bukan di dalam profile. Netral bahasa —
  // alamat email dan lokasi tidak diterjemahkan, jadi tidak ada versi localized.
  const updateContact = (k: string, v: string) =>
    setData({ ...data, contact: { ...data.contact, [k]: v } });

  const updateEducation = (i: number, k: string, v: string) => {
    const education = [...data.education];
    education[i] = { ...education[i], [locKey(k)]: v };
    setData({ ...data, education });
  };
  // Nama sekolah, periode, dan IPK netral bahasa.
  const updateEducationNeutral = (i: number, k: string, v: string) => {
    const education = [...data.education];
    education[i] = { ...education[i], [k]: v };
    setData({ ...data, education });
  };
  const addEducation = () =>
    setData({
      ...data,
      education: [...data.education, { school: "", degree: "", period: "", gpa: "" }],
    });
  const removeEducation = (i: number) =>
    setData({ ...data, education: data.education.filter((_, idx) => idx !== i) });

  // Skills: array {name, category}, satu baris per skill. Kategori dipilih dari
  // dropdown, bukan diketik: halaman depan hanya menggambar tile untuk kategori
  // yang dikenal CAT_ORDER, jadi kategori salah ketik membuat skill itu hilang
  // diam-diam. Daftar di sini harus sama dengan CAT_ORDER di [lang]/page.tsx.
  //
  // Nama teknologi netral bahasa, jadi daftar ini tidak punya versi Indonesia.
  const updateSkill = (i: number, k: "name" | "category", v: string) => {
    const skills = [...data.skills];
    skills[i] = { ...skills[i], [k]: v };
    setData({ ...data, skills });
  };
  const addSkill = () =>
    setData({ ...data, skills: [...data.skills, { name: "", category: "concept" }] });
  const removeSkill = (i: number) =>
    setData({ ...data, skills: data.skills.filter((_, idx) => idx !== i) });
  // Baris tanpa nama dibuang dan nama di-trim sebelum dikirim. Nilai hasil
  // pembersihan dikembalikan (bukan cuma di-set) supaya save() mengirim data
  // yang sudah bersih, bukan state lama — setData belum tentu sudah berlaku.
  const cleanSkills = (skills: Skill[]): Skill[] =>
    skills
      .map((s) => ({ ...s, name: s.name.trim(), category: s.category || "concept" }))
      .filter((s) => s.name);

  // Socials — netral bahasa.
  const updateSocial = (i: number, k: string, v: string) => {
    const socials = [...data.socials];
    socials[i] = { ...socials[i], [k]: v };
    setData({ ...data, socials });
  };

  // Experience
  const updateExp = (i: number, k: string, v: string) => {
    const exp = [...data.experience];
    exp[i] = { ...exp[i], [locKey(k)]: v };
    setData({ ...data, experience: exp });
  };
  // Nama perusahaan tidak diterjemahkan.
  const updateExpNeutral = (i: number, k: string, v: string) => {
    const exp = [...data.experience];
    exp[i] = { ...exp[i], [k]: v };
    setData({ ...data, experience: exp });
  };
  // Highlights dan skills experience.
  //
  // onChange cuma split("\n") / split(",") tanpa trim. Perhatikan pasangannya:
  // ExpHighlights split("\n") ↔ JSX join("\n"), ExpSkills split(",") ↔ JSX
  // join(", "). Pembersihan (trim + buang elemen kosong) ada di handler *Trim di
  // bawah, yang dipanggil dari onBlur. Lihat cleanTextArray untuk alasannya.
  //
  // Highlights diterjemahkan (satu baris per poin), skills tidak (nama
  // teknologi).
  const updateExpHighlights = (i: number, v: string) => {
    const exp = [...data.experience];
    exp[i] = { ...exp[i], [locKey("highlights")]: v.split("\n") };
    setData({ ...data, experience: exp });
  };
  const trimExpHighlights = (i: number) => {
    const exp = [...data.experience];
    exp[i] = {
      ...exp[i],
      [locKey("highlights")]: cleanTextArray(locArr(exp[i], "highlights")),
    };
    setData({ ...data, experience: exp });
  };
  const updateExpSkills = (i: number, v: string) => {
    const exp = [...data.experience];
    exp[i] = { ...exp[i], skills: v.split(",") };
    setData({ ...data, experience: exp });
  };
  const trimExpSkills = (i: number) => {
    const exp = [...data.experience];
    exp[i] = { ...exp[i], skills: cleanTextArray(exp[i].skills) };
    setData({ ...data, experience: exp });
  };
  const addExp = () =>
    setData({
      ...data,
      experience: [...data.experience, { period: "", title: "", company: "", highlights: [], skills: [] }],
    });
  const removeExp = (i: number) =>
    setData({ ...data, experience: data.experience.filter((_, idx) => idx !== i) });

  // Projects TIDAK lagi diedit di sini. Pengelolaannya pindah seluruhnya ke
  // /admin/projects supaya tidak ada dua form yang bisa saling menimpa.
  //
  // `data.projects` tetap dibaca untuk menampilkan jumlahnya, tapi TIDAK ikut
  // dikirim saat Save (lihat save()): daftar itu basi begitu ada project baru
  // dari /admin/projects, dan saveProfileData memperlakukan projects yang tidak
  // dikirim sebagai "jangan disentuh".

  const addSocial = () =>
    setData({ ...data, socials: [...data.socials, { platform: "", url: "", icon: "" }] });
  const removeSocial = (i: number) =>
    setData({ ...data, socials: data.socials.filter((_, idx) => idx !== i) });

  // Certifications.
  //
  // Semua akses array memakai `data.certifications ?? []`: dokumen lama di
  // profile_doc tidak punya kunci ini, jadi tanpa penjaga itu `.map`/spread akan
  // melempar error dan halaman admin gagal memuat.
  const updateCert = (i: number, k: string, v: string) => {
    const certifications = [...(data.certifications ?? [])];
    certifications[i] = { ...certifications[i], [locKey(k)]: v };
    setData({ ...data, certifications });
  };
  // URL sertifikat netral bahasa.
  const updateCertNeutral = (i: number, k: string, v: string) => {
    const certifications = [...(data.certifications ?? [])];
    certifications[i] = { ...certifications[i], [k]: v };
    setData({ ...data, certifications });
  };
  const addCert = () =>
    setData({
      ...data,
      certifications: [...(data.certifications ?? []), { name: "", issuer: "", date: "", url: "" }],
    });
  const removeCert = (i: number) =>
    setData({ ...data, certifications: (data.certifications ?? []).filter((_, idx) => idx !== i) });

  // Languages — diterjemahkan ("Indonesian"/"Native" punya padanan Indonesia).
  // Bagian ini sebelumnya tidak ada di editor, jadi nilainya hanya bisa diubah
  // lewat file JSON. Karena sekarang isinya per bahasa, harus bisa disunting.
  const updateLang = (i: number, k: string, v: string) => {
    const languages = [...(data.languages ?? [])];
    languages[i] = { ...languages[i], [locKey(k)]: v };
    setData({ ...data, languages });
  };
  const addLang = () =>
    setData({
      ...data,
      languages: [...(data.languages ?? []), { name: "", level: "" }],
    });
  const removeLang = (i: number) =>
    setData({ ...data, languages: (data.languages ?? []).filter((_, idx) => idx !== i) });

  // Styles
  const input = "w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-white text-sm focus:outline-none focus:ring-1 focus:ring-teal-500";
  const label = "block text-xs text-gray-400 mb-1 mt-3 font-medium";
  const card = "bg-slate-800/50 rounded-xl p-4 border border-slate-700";

  return (
    <div className="min-h-screen bg-slate-950 text-white p-4 md:p-8">
      <div className="max-w-4xl mx-auto">

        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-2xl font-bold text-teal-100">✏️ Admin Editor — CV</h1>
          <div className="flex gap-2">
            {/* Mengikuti bahasa tampilan situs, bukan tab isi yang sedang
                aktif: yang mau dilihat operator adalah halaman depan
                sebagaimana pengunjung melihatnya. */}
            <a href={`/${defaultLocale ?? lang}`} target="_blank" className="px-3 py-1.5 text-sm bg-slate-800 hover:bg-slate-700 rounded-lg">View Site →</a>
            <button onClick={logout} className="px-3 py-1.5 text-sm bg-red-900 hover:bg-red-800 rounded-lg">Logout</button>
          </div>
        </div>

        {/* Save bar */}
        <div className="sticky top-0 bg-slate-950/90 backdrop-blur py-3 z-10 flex items-center gap-3 mb-4">
          <button
            onClick={save}
            disabled={saving}
            className="px-5 py-2 bg-teal-700 hover:bg-teal-600 rounded-lg text-sm font-medium disabled:opacity-50"
          >
            {saving ? "Menyimpan..." : "Save"}
          </button>
          {msg && <span className={`text-sm ${msg.type === "ok" ? "text-teal-300" : "text-red-300"}`}>{msg.text}</span>}
          <span className="ml-auto text-xs text-gray-500">v{data.__meta?.version || "?"} · {data.__meta?.updated_at ? new Date(data.__meta.updated_at).toLocaleString() : ""}</span>
        </div>

        {/* Bahasa tampilan situs.
            Berbeda dari picker di bawahnya, yang memilih kolom isi yang sedang
            diisi. Yang ini menentukan ke mana alamat utama "/" mengarah, dan
            hanya ada SATU nilainya untuk seluruh situs — jadi tidak ada tombol
            "Save": menekan pilihannya langsung menyimpan. */}
        <div className="mb-4 rounded-xl border border-teal-800/60 bg-teal-950/30 p-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-medium text-teal-200">Bahasa tampilan situs:</span>
            <div className="flex gap-1">
              {(["en", "id"] as const).map((l) => (
                <button
                  key={l}
                  onClick={() => setSiteLocale(l)}
                  disabled={savingLocale || defaultLocale === null}
                  aria-pressed={defaultLocale === l}
                  className={`px-3 py-1 text-xs font-semibold uppercase tracking-wider rounded-md transition-colors disabled:opacity-40 ${
                    defaultLocale === l
                      ? "bg-teal-600/30 text-teal-100 ring-1 ring-inset ring-teal-400/60"
                      : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                  }`}
                >
                  {l === "en" ? "English" : "Indonesia"}
                </button>
              ))}
            </div>
            {defaultLocale === null && (
              <span className="text-xs text-gray-500">memuat…</span>
            )}
            {localeMsg && (
              <span className={`text-xs ${localeMsg.startsWith("✓") ? "text-teal-300" : "text-red-300"}`}>
                {localeMsg}
              </span>
            )}
          </div>
          <p className="mt-2 text-[11px] text-gray-500">
            Pengunjung yang membuka <code className="text-teal-300">/</code> diarahkan ke
            {" "}<code className="text-teal-300">/{defaultLocale ?? "…"}</code>. Kedua versi
            tetap bisa dibuka langsung lewat <code className="text-teal-300">/en</code> dan
            {" "}<code className="text-teal-300">/id</code>.
          </p>
        </div>

        {/* Language picker.
            Kedua bahasa disimpan bersamaan di satu dokumen, jadi ini memilih
            kolom mana yang sedang diisi — bukan bahasa tampilan situs. Kolom
            yang netral bahasa (nama, email, URL, nama teknologi) tidak berubah
            saat pilihan ini diganti; itu memang disengaja. */}
        <div className="sticky top-[60px] z-10 mb-4 flex items-center gap-3 rounded-xl border border-slate-700 bg-slate-900/95 backdrop-blur p-3">
          <span className="text-xs font-medium text-gray-400">Bahasa isi:</span>
          <div className="flex gap-1">
            {(["en", "id"] as const).map((l) => (
              <button
                key={l}
                onClick={() => setLang(l)}
                aria-pressed={lang === l}
                className={`px-3 py-1 text-xs font-semibold uppercase tracking-wider rounded-md transition-colors ${
                  lang === l
                    ? "bg-teal-600/25 text-teal-200 ring-1 ring-inset ring-teal-500/50"
                    : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                }`}
              >
                {l === "en" ? "English" : "Indonesia"}
              </button>
            ))}
          </div>
          <span className="ml-auto text-[11px] text-gray-500">
            {lang === "id"
              ? "Kolom kosong memakai teks Inggris (terlihat abu-abu)."
              : "Mengisi versi Inggris. Versi Indonesia diisi di tab ID."}
          </span>
        </div>

        {/* Profile section */}
        <section className={card + " mb-4"}>
          <h2 className="text-lg font-semibold text-teal-200 mb-3">Profile</h2>
          <label className={label}>Name</label>
          <input className={input} value={data.profile.name} onChange={(e) => updateProfileNeutral("name", e.target.value)} />
          <label className={label}>Title</label>
          <input className={input} value={loc(data.profile, "title")} placeholder={ph(data.profile, "title")} onChange={(e) => updateProfile("title", e.target.value)} />
          <ImageField
            label="Foto profil"
            value={data.profile.image}
            onChange={(url) => updateProfileNeutral("image", url)}
          />
          <label className={label}>Bio (short tagline)</label>
          <textarea className={input} rows={2} value={loc(data.profile, "bio")} placeholder={ph(data.profile, "bio")} onChange={(e) => updateProfile("bio", e.target.value)} />
          <label className={label}>About (longer description)</label>
          <textarea className={input} rows={5} value={loc(data.profile, "about")} placeholder={ph(data.profile, "about")} onChange={(e) => updateProfile("about", e.target.value)} />
          <label className={label}>Location</label>
          <input className={input} value={data.contact.location} onChange={(e) => updateContact("location", e.target.value)} />
          <label className={label}>Email</label>
          <input className={input} value={data.contact.email} onChange={(e) => updateContact("email", e.target.value)} />
          <label className={label}>No. HP</label>
          <input
            className={input}
            value={data.contact.phone}
            placeholder="+62 812 3456 7890"
            onChange={(e) => updateContact("phone", e.target.value)}
          />
          {/* CV disimpan sebagai PDF di tabel `images` yang sama dengan foto,
              jadi yang disimpan di data tetap URL /api/images/<id>. `kind="file"`
              mematikan preview gambar (yang akan menampilkan kotak rusak untuk
              PDF) dan membatasi dialog file ke .pdf. */}
          <ImageField
            kind="file"
            label="File CV (PDF)"
            value={data.contact.cv ?? ""}
            onChange={(url) => updateContact("cv", url)}
            hint="Kosongkan kalau CV belum siap — tombol unduh di halaman publik ikut hilang."
          />
        </section>

        {/* Education */}
        <section className={card + " mt-4"}>
          <div className="flex justify-between items-center mb-3">
            <h2 className="text-base font-semibold text-teal-200">🎓 Education</h2>
            <button onClick={addEducation} className="text-sm bg-teal-800 hover:bg-teal-700 px-3 py-1 rounded">+ Add</button>
          </div>
          {data.education.map((edu, i) => (
            <div key={i} className="bg-slate-900 p-3 rounded-lg mb-3 border border-slate-700">
              <div className="flex justify-between items-center mb-2">
                <span className="text-xs text-gray-500">#{i + 1}</span>
                <button onClick={() => removeEducation(i)} className="text-xs text-red-400 hover:text-red-300">
                  Remove
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className={label}>School</label>
                  <input className={input} value={edu.school} onChange={(e) => updateEducationNeutral(i, "school", e.target.value)} />
                </div>
                <div>
                  <label className={label}>Period</label>
                  <input className={input} value={edu.period} onChange={(e) => updateEducationNeutral(i, "period", e.target.value)} />
                </div>
                <div>
                  <label className={label}>Degree</label>
                  <input className={input} value={loc(edu, "degree")} placeholder={ph(edu, "degree")} onChange={(e) => updateEducation(i, "degree", e.target.value)} />
                </div>
                <div>
                  <label className={label}>GPA (optional)</label>
                  <input className={input} value={edu.gpa} onChange={(e) => updateEducationNeutral(i, "gpa", e.target.value)} placeholder="e.g. 3.85/4.00" />
                </div>
              </div>
            </div>
          ))}
        </section>

        {/* Skills */}
        <section className={card + " mb-4"}>
          <h2 className="text-lg font-semibold text-teal-200 mb-3">Skills & Tools</h2>
          {data.skills.map((s, i) => (
            <div key={i} className="flex gap-2 mb-2 items-center">
              <input
                className={input}
                placeholder="Nama, mis. Docker"
                value={s.name}
                onChange={(e) => updateSkill(i, "name", e.target.value)}
                onBlur={(e) => updateSkill(i, "name", e.target.value.trim())}
              />
              <select
                className={input + " max-w-40"}
                value={s.category}
                onChange={(e) => updateSkill(i, "category", e.target.value)}
              >
                {[...new Set([...SKILL_CATEGORIES, s.category])].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <button onClick={() => removeSkill(i)} className="text-xs text-red-400 hover:text-red-300 shrink-0">
                Remove
              </button>
            </div>
          ))}
          <button onClick={addSkill} className="text-sm bg-teal-800 hover:bg-teal-700 px-3 py-1 rounded mt-1">
            + Add skill
          </button>
          <p className="text-xs text-gray-500 mt-2">
            {data.skills.length} skills. Kategori menentukan tile mana yang dipakai di halaman
            depan. Nama teknologi tidak diterjemahkan, jadi daftar ini sama di kedua bahasa.
          </p>
        </section>

        {/* Socials */}
        <section className={card + " mt-4"}>
          <div className="flex justify-between items-center mb-3">
            <h2 className="text-base font-semibold text-teal-200">🔗 Socials</h2>
            <button onClick={addSocial} className="text-sm bg-teal-800 hover:bg-teal-700 px-3 py-1 rounded">+ Add</button>
          </div>
          {data.socials.map((s, i) => (
            <div key={i} className="bg-slate-900 p-3 rounded-lg mb-3 border border-slate-700">
              <div className="flex justify-between items-center mb-2">
                <span className="text-xs text-gray-500">#{i + 1}</span>
                <button onClick={() => removeSocial(i)} className="text-xs text-red-400 hover:text-red-300">
                  Remove
                </button>
              </div>
              <div className="flex gap-2">
                <input className={input} placeholder="platform" value={s.platform} onChange={(e) => updateSocial(i, "platform", e.target.value)} />
                <input className={input} placeholder="url" value={s.url} onChange={(e) => updateSocial(i, "url", e.target.value)} />
              </div>
              <ImageField
                label="Ikon"
                value={s.icon}
                onChange={(url) => updateSocial(i, "icon", url)}
                hint="Ikon kecil, sebaiknya persegi."
              />
            </div>
          ))}
        </section>

        {/* Experience */}
        <section className={card + " mt-4"}>
          <div className="flex justify-between items-center mb-3">
            <h2 className="text-base font-semibold text-teal-200">💼 Experience</h2>
            <button onClick={addExp} className="text-sm bg-teal-800 hover:bg-teal-700 px-3 py-1 rounded">+ Add</button>
          </div>
          {data.experience.map((exp, i) => (
            <div key={i} className="bg-slate-900 p-3 rounded-lg mb-3 border border-slate-700">
              <div className="flex justify-between mb-2">
                <span className="text-xs text-gray-500 font-mono">#{i + 1}</span>
                <button onClick={() => removeExp(i)} className="text-xs text-red-400 hover:text-red-300">Remove</button>
              </div>
              <label className={label}>Period</label>
              <input className={input} value={loc(exp, "period")} placeholder={ph(exp, "period")} onChange={(e) => updateExp(i, "period", e.target.value)} />
              <label className={label}>Title</label>
              <input className={input} value={loc(exp, "title")} placeholder={ph(exp, "title")} onChange={(e) => updateExp(i, "title", e.target.value)} />
              <label className={label}>Company</label>
              <input className={input} value={exp.company} onChange={(e) => updateExpNeutral(i, "company", e.target.value)} />
              <label className={label}>Highlights (satu per baris)</label>
              <textarea
                className={input}
                rows={6}
                value={locArr(exp, "highlights").join("\n")}
                placeholder={phArr(exp, "highlights")}
                onChange={(e) => updateExpHighlights(i, e.target.value)}
                onBlur={() => trimExpHighlights(i)}
              />
              <label className={label}>Skills (comma-separated)</label>
              <input
                className={input}
                value={exp.skills.join(", ")}
                onChange={(e) => updateExpSkills(i, e.target.value)}
                onBlur={() => trimExpSkills(i)}
              />
            </div>
          ))}
        </section>

        {/* Projects — hanya tautan. Form-nya pindah seluruhnya ke
            /admin/projects supaya tidak ada dua tempat yang bisa menyimpan
            versi berbeda dari daftar project yang sama. */}
        <section className={card + " mt-4"}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-teal-200">🚀 Projects</h2>
              <p className="text-xs text-gray-500 mt-1">
                {data.projects.length} project. Deskripsi ringkas, detail lengkap,
                gambar, dan tech stack dikelola di halaman terpisah.
              </p>
            </div>
            <Link
              href="/admin/projects"
              className="shrink-0 px-4 py-2 text-sm bg-teal-800 hover:bg-teal-700 rounded-lg font-medium"
            >
              Kelola Proyek →
            </Link>
          </div>
        </section>

        {/* Certifications */}
        <section className={card + " mt-4"}>
          <div className="flex justify-between items-center mb-3">
            <h2 className="text-base font-semibold text-teal-200">📜 Certifications</h2>
            <button onClick={addCert} className="text-sm bg-teal-800 hover:bg-teal-700 px-3 py-1 rounded">+ Add</button>
          </div>
          {(data.certifications ?? []).map((cert, i) => (
            <div key={i} className="bg-slate-900 p-3 rounded-lg mb-3 border border-slate-700">
              <div className="flex justify-between mb-2">
                <span className="text-xs text-gray-500 font-mono">#{i + 1}</span>
                <button onClick={() => removeCert(i)} className="text-xs text-red-400 hover:text-red-300">Remove</button>
              </div>
              <label className={label}>Name</label>
              <input className={input} value={loc(cert, "name")} placeholder={ph(cert, "name")} onChange={(e) => updateCert(i, "name", e.target.value)} />
              <label className={label}>Issuer</label>
              <input className={input} value={loc(cert, "issuer")} placeholder={ph(cert, "issuer")} onChange={(e) => updateCert(i, "issuer", e.target.value)} />
              <label className={label}>Date</label>
              <input className={input} value={loc(cert, "date")} placeholder={ph(cert, "date") || "e.g. March 2024"} onChange={(e) => updateCert(i, "date", e.target.value)} />
              <label className={label}>Credential URL (kosongkan kalau tidak ada)</label>
              <input className={input} value={cert.url ?? ""} onChange={(e) => updateCertNeutral(i, "url", e.target.value)} />
            </div>
          ))}
        </section>

        {/* Languages */}
        <section className={card + " mt-4"}>
          <div className="flex justify-between items-center mb-3">
            <h2 className="text-base font-semibold text-teal-200">🗣️ Languages</h2>
            <button onClick={addLang} className="text-sm bg-teal-800 hover:bg-teal-700 px-3 py-1 rounded">+ Add</button>
          </div>
          {(data.languages ?? []).map((l, i) => (
            <div key={i} className="bg-slate-900 p-3 rounded-lg mb-3 border border-slate-700">
              <div className="flex justify-between mb-2">
                <span className="text-xs text-gray-500 font-mono">#{i + 1}</span>
                <button onClick={() => removeLang(i)} className="text-xs text-red-400 hover:text-red-300">Remove</button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={label}>Language</label>
                  <input className={input} value={loc(l, "name")} placeholder={ph(l, "name")} onChange={(e) => updateLang(i, "name", e.target.value)} />
                </div>
                <div>
                  <label className={label}>Level</label>
                  <input className={input} value={loc(l, "level")} placeholder={ph(l, "level")} onChange={(e) => updateLang(i, "level", e.target.value)} />
                </div>
              </div>
            </div>
          ))}
        </section>

        {/* Footer save */}
        <div className="mt-6 pb-10 flex gap-3">
          <button onClick={save} disabled={saving} className="px-5 py-2 bg-teal-700 hover:bg-teal-600 rounded-lg text-sm font-medium disabled:opacity-50">
            {saving ? "Menyimpan..." : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

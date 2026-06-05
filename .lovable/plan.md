# Fix: halaman berantakan karena stylesheet gagal di-load

## Akar masalah

Pada perbaikan sebelumnya saya memindahkan baris

```css
@import url("https://fonts.googleapis.com/css2?family=Orbitron:...&family=JetBrains+Mono:...");
```

ke baris pertama `src/styles.css`. Pada stack Tailwind v4 + Lightning CSS, `@import` URL **tidak** boleh — Lightning CSS me-resolve `@import` dari filesystem, lalu gagal dengan:

```
ENOENT: no such file or directory, open 'https://fonts.googleapis.com/...'
```

Akibatnya `/src/styles.css` mengembalikan 500, seluruh utility Tailwind + design tokens tidak ter-load, dan semua elemen JARVIS (orb, header, HUD) terlihat tanpa posisi/ukuran → "berantakan, tidak sesuai posisi semula".

## Perbaikan

1. **`src/styles.css`** — hapus baris `@import url("https://fonts.googleapis.com/...")` dari atas file. Sisakan hanya:
   ```css
   @import "tailwindcss" source(none);
   @source "../src";
   @import "tw-animate-css";
   ```

2. **`src/routes/__root.tsx`** — muat font via `<link>` tag di `head()`:
   ```ts
   links: [
     { rel: "stylesheet", href: appCss },
     { rel: "preconnect", href: "https://fonts.googleapis.com" },
     { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
     { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Orbitron:wght@400;500;700;900&family=JetBrains+Mono:wght@300;400;500&display=swap" },
   ],
   ```

Setelah itu Tailwind kembali aktif, design tokens kembali, dan layout JARVIS (orb di tengah, HUD decor, header clock/weather/Vision) kembali ke posisi semula.

## Tidak diubah
- Struktur JSX orb, HUD decor split, map mode, atau logika vision/wake-word — semuanya tetap; ini murni perbaikan loader font.

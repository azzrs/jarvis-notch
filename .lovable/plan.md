# Perbaikan: JARVIS listening terus tanpa respon & tidak bicara

## Akar masalah

Dari pembacaan `src/routes/index.tsx`:

1. **Dua `getUserMedia({audio:true})` stream paralel** — `beginRecognition()` membuka SpeechRecognition (yang internal sudah memegang mikrofon), lalu efek "Mic visualizer" di baris 801–849 membuka stream mic kedua untuk analyser setiap kali `status === "listening"`. Di Chrome, dua konsumer mic yang dibuka berurutan sering membuat SpeechRecognition gagal menerima audio → `onresult` tidak pernah dipanggil → `onend` fire → auto-restart loop → "listening terus tanpa respon". Inilah penyebab utama JARVIS tidak pernah mencerna perintah.
2. **TTS gagal silently** — di `speak()` (baris 375–405) `await tts(...)` lalu `new Audio(url).play()`. Bila `play()` ditolak (autoplay policy saat dipicu wake-word tanpa gesture, atau saat fetch TTS error / rate-limit), `catch` hanya `resumeListening()` tanpa pesan apa pun. User melihat orb idle/listening tapi tidak mendengar apa-apa, dan tidak tahu kenapa.
3. **Restart recognition agresif** — saat `onend` cepat (mis. autoplay block atau mic dipakai konsumer lain), `setTimeout(..., 300)` di `rec.onend` membuat loop ratusan recognizer/menit, makin memperburuk konflik mic.
4. **Wake-word memicu `startSession` tanpa user-gesture** — greeting `speak()` dipanggil tanpa activation, `Audio.play()` ditolak browser. Tidak ada unlock audio dari klik sebelumnya yang dipertahankan.

## Perbaikan

### 1. `src/routes/index.tsx` — hentikan konflik mic visualizer ↔ SpeechRecognition

- Hapus efek `getUserMedia` di blok "Mic visualizer" (baris 800–849).
- Ganti dengan pulse sintetis ringan: `setMicPulse(0.4 + 0.3*Math.sin(t/250))` di `requestAnimationFrame` selama `status === "listening" && sessionActive && !muted`. Pulse tetap menghidupkan orb tapi tidak mengambil mic. Hapus ref `micStreamRef`/`micCtxRef`/`micAnalyserRef` yang tidak lagi dipakai (atau biarkan deklarasinya, cukup tidak diisi).

### 2. `speak()` lebih tahan kegagalan & memberi sinyal

- Tampilkan pesan error singkat lewat `setError` saat TTS fetch gagal atau `a.play()` reject, supaya tahu kenapa JARVIS bisu (mis. "Suara diblokir browser — klik orb sekali").
- Sebelum `a.play()`, panggil `a.muted = false; a.volume = 1;` lalu bungkus `play()` dengan try/catch sendiri. Jika reject dengan `NotAllowedError`, set `errorMsg = "Tap orb untuk mengaktifkan suara"` dan jangan auto-loop balik ke listening (biar tidak kelihatan "listening tanpa respon"); set `status = "paused"`.

### 3. Audio-unlock saat user pertama interaksi

- Pada `handleOrbClick` (dan saat `startSession` dipicu oleh klik), play sekali `new Audio()` dengan blob silence (`"data:audio/mp3;base64,SUQzBA..."` ~50ms) untuk "unlock" autoplay. Simpan flag `audioUnlockedRef`. Wake-word selanjutnya bisa `speak()` tanpa diblokir.
- Saat greeting pertama di `startSession` (dari klik orb), prosedur unlock dijalankan sebelum `await tts(...)`.

### 4. Backoff restart recognition

- Tambah `recRestartCountRef` di `beginRecognition`. Reset jadi 0 ketika `onresult` sukses. Di `onend`, jika count > 5 dalam 10 detik, hentikan restart, set `status = "paused"`, dan `setErrorMsg("Mikrofon sibuk — coba klik orb lagi")`. Mencegah loop tak terbatas dan memberi feedback.
- Naikkan delay restart `300ms → 600ms`, dan pastikan `rec.abort()` dipanggil sebelum membuat instance baru.

### 5. Pastikan wake-recognition tidak overlap dengan command-recognition

- Di `beginRecognition`, panggil `stopWakeRecognition()` di awal (sekarang hanya dipanggil di `startSession`, tapi `resumeListening` setelah TTS tidak menjamin wake mati bila watchdog sudah menghidupkannya kembali).
- Di `pauseConversation`/`endSession` flow, biarkan apa adanya (sudah benar pasca-perbaikan sebelumnya).

## Tidak diubah

- Logika vision (`runVisionTurn`, mode `count_fingers` / `read_number`), routing transcript, map mode, dan layout HUD tidak disentuh.
- `src/lib/ai.functions.ts`, `src/styles.css`, dan font loader yang sudah benar.
- Pertahankan tampilan display sebelumnya

## Detail teknis

- Pulse sintetis pakai `performance.now()` agar mulus, dan dimatikan saat status berubah.
- Audio unlock blob: 1 frame MP3 silence (base64 ~120 char) di-inline sebagai konstanta `SILENT_MP3_DATA_URL`.
- Pesan error muncul lewat mekanisme `setError` existing (sudah punya auto-hide timer).
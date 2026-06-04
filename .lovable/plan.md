# Fixes: Orb Centering, Always-On Wake Word, Reliable Vision

## 1. Orb stays dead-center in every state

**Root cause:** The `.ai-core` button is a `motion.button` with `animate={{ scale: ... }}` and `whileTap={{ scale: 0.92 }}`. Framer Motion writes an inline `transform: translateX/Y(...) scale(...)` style that **overrides** the CSS `transform: translate(-50%, -50%)` used to center the button inside `.ai-orb-wrap`. The same happens in the `coreTalk` keyframe (animation transform also wins over CSS transform). Result: when status changes to `speaking`/`thinking`, the orb visibly shifts off-center / "falls".

**Fix in `src/routes/index.tsx`:**

- Add a `transformTemplate` to the `.ai-core` `motion.button` that always prepends `translate(-50%, -50%)`:
  ```tsx
  transformTemplate={(_, t) => `translate(-50%, -50%) ${t}`}
  ```
- Remove the conflicting `coreTalk` CSS animation from `.ai-core--speaking` (scale is already driven by Framer Motion via `orbPulse`).

**Fix in `src/styles.css`:**

- Drop `.ai-core--speaking { animation: coreTalk ... }` (lines 434, 437–440) so no keyframe rewrites `transform`.
- Keep `.ai-core--btn:active` translate rule but ensure it stays consistent: `transform: translate(-50%, -50%) scale(0.92)` (already correct).
- Also make `.ai-mic-ring` use the same centering origin (already correct, no change).

## 2. Always-on wake word ("JARVIS" / "Hey JARVIS")

Wake recognizer already auto-restarts on `onend`, but only when no session is active. The user wants JARVIS to **always** be listening for the wake word — including after a reply finishes, after the conversation pauses, or after `endSession`.

**Changes in `src/routes/index.tsx`:**

- Broaden wake regex to also match "hey jarvis" / "hai jarvis" / "halo jarvis": `/\b(hey |hai |halo |hi )?jarvis\b/i`.
- After every `speak()` finishes inside a session, if user doesn't continue within the silence window, re-arm wake recognition silently (no greeting — `greetedRef` already gates this).
- In `endSession`, always call `startWakeRecognition()` at the end (currently only conditional).
- Ensure `wakePausedRef` only blocks when the user explicitly toggled the Privacy panel.
- Add a watchdog `setInterval` (every 8s) that checks: if no active session AND wake recognizer is not running AND not paused → restart it. Covers cases where Chrome silently kills recognition.
- If the user transcript contains the phrases 'end call', 'that's all', or 'end session', immediately trigger the endSession logic to close the current active session.

## 3. Reliable Vision Mode (camera Q&A)

`captureFrame` and `analyzeVision` already work end-to-end, but the Indonesian phrases the user wants ("angka berapa ini?", "benda apa ini?", "ini apa?", "berapa jari", etc.) aren't matched by `VISION_INTENT`, so the request falls through to plain chat (no image sent).

**Changes in `src/routes/index.tsx`:**

- Expand `VISION_INTENT` to cover:
  - `angka berapa`, `berapa (jari|ini)`, `benda apa`, `ini apa`, `apa ini`, `lihat ini`, `coba lihat`
  - English: `how many fingers`, `what number`, `what is this`, `identify this`, `count`
- When `visionOn` is **false** but a vision intent fires, auto-enable the camera (`toggleVision()`), wait ~600ms for the first frame, then capture and analyze — instead of replying "Vision mode is offline".
- Guard `captureFrame` against zero-dimension video: if `v.videoWidth === 0`, wait one `requestAnimationFrame` and retry up to 5 times before failing.
- Pass a stronger system hint to `analyzeVision` via the user prompt when the question is in Indonesian (e.g. prepend `"Jawab dalam Bahasa Indonesia singkat dan tepat. "`) so JARVIS answers in the same language.

## Technical Details

**Files touched**

- `src/routes/index.tsx` — orb `transformTemplate`, wake regex + watchdog, expanded `VISION_INTENT`, auto-enable camera on vision intent, robust `captureFrame`.
- `src/styles.css` — remove `coreTalk` animation from `.ai-core--speaking`, delete `@keyframes coreTalk` block.

**No changes to:**

- `src/lib/ai.functions.ts` (Gemini multimodal call already correct).
- ElevenLabs, weather, map, privacy, or chat history logic.

## Out of scope

- Object tracking across frames or sending multiple frames.
- Changing the wake word to a custom phrase.
- Continuous (multi-turn) listening without ending the turn — current single-utterance flow stays.
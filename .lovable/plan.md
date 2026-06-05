# Fixes & Enhancements

## 1. Auto-standby: orb locked dead-center, always listening

**`src/routes/index.tsx`**
- After every `speak()` resolves outside a session, ensure `startWakeRecognition()` runs (already true via `endSession`, but also re-arm after error states and after `pauseConversation`).
- In `pauseConversation`, keep wake recognizer **alive** silently so JARVIS still hears "JARVIS" but does not greet again (status stays `paused`).
- Bug: `startWakeRecognition` line 306 unconditionally sets status to `"armed"`, which **overwrites `"paused"`** a few seconds after the user clicks Pause, making it look like the session auto-ended. Fix: skip the status write when current status is `"paused"` (and when in session).

**`src/styles.css`**
- Add `will-change: transform; contain: layout;` on `.ai-orb-wrap` so reflows from sibling HUD/map elements cannot shift the orb.
- Confirm no other rule sets `transform` on `.ai-core` outside the `translate(-50%, -50%) …` template already used by Framer Motion.

## 2. Map mode — split the shrink animation

Currently `.ai-orb-wrap` contains the HUD `<svg class="ai-hud-lines">` (lines + status text), the three rings, and the core button. In map mode the whole wrap scales 0.7 and moves to the bottom-right, so the HUD text/lines shrink with it.

**`src/routes/index.tsx`**
- Move the `<svg class="ai-hud-lines">` block (lines 1128–1147) **out** of `.ai-orb-wrap` into a sibling `<div class="ai-hud-decor">` rendered at the page root (fixed, full viewport, pointer-events: none).
- Split the HUD into two groups inside that SVG: left group (lines + JARVIS label + dots near the left edge) and right group (lines + SYS_STATUS text + dots near the right edge). Wrap each in `<g class="ai-hud-decor__left">` / `right` so CSS can translate them.
- Keep the three `.ai-ring` SVGs and the `.ai-core` button inside `.ai-orb-wrap` — these are what shrinks to the corner.

**`src/styles.css`**
- New `.ai-hud-decor` overlay; `.ai-hud-decor__left/right` get `transition: transform 0.6s cubic-bezier(0.22,1,0.36,1)`.
- When map mode is on (toggle a `body.map-on` class or pass a prop), translate left group to `translateX(-30%)` and right group to `translateX(30%)` so they slide out toward the screen edges; opacity reduced to ~0.5.
- Keep existing `.ai-orb-wrap--map` shrink + corner move for the orb+rings.

## 3. Greeting only on first activation; pause stays paused

- `greetedRef` is already gated to fire only once per page load. Verify the greeting actually reaches the speaker:
  - If `speak()` throws (TTS error), still call `resumeListening()` (already done in catch) so JARVIS doesn't appear dead.
  - Add a one-off console warn when greeting is skipped because `greetedRef.current === true` to make debugging easier.
- Pause fix from §1 prevents the visible "auto-end" after a few seconds (status was being flipped to `armed`).

## 4. Vision: finger counting + simple OCR

**`src/lib/ai.functions.ts`** — extend `analyzeVision` so the caller can pass a `mode` hint:

```ts
visionSchema = z.object({
  prompt, imageBase64, mimeType,
  mode: z.enum(["general","count_fingers","read_number"]).optional()
})
```

Server prepends a stricter system instruction per mode:
- `count_fingers`: "Count the number of clearly extended human fingers visible. Reply with ONLY the integer (e.g. '2'). If none visible say '0'."
- `read_number`: "Read the digits/number visible in the image. Reply with ONLY the number, no words. If unreadable say 'tidak terbaca'."

**`src/routes/index.tsx`** — in `runVisionTurn`:
- Detect intent with two new regexes:
  - `FINGER_INTENT = /(berapa jari|how many fingers|jumlah jari)/i`
  - `NUMBER_INTENT = /(angka berapa|what number|baca angka|read (the )?number)/i`
- Pass `mode: "count_fingers" | "read_number" | undefined` to `vision({ data: { … } })`.
- Capture two frames 150 ms apart and send the sharper one (higher Laplacian variance via a tiny canvas pass) to reduce blur-induced errors. Optional — keep single frame if simpler.
- For Indonesian queries, prepend the existing `ID_LANG_HINT` instruction so the answer stays in Indonesian (e.g. "2 jari, Sir.").

## 5. Out of scope
- ElevenLabs, weather, privacy panel, chat history UI — unchanged.
- No new dependencies; counting/OCR is handled by Gemini multimodal.

## Files touched
- `src/routes/index.tsx` — pause/status fix, HUD split, finger/number intents, vision mode hints.
- `src/styles.css` — orb stability rules, `.ai-hud-decor` overlay + slide animation.
- `src/lib/ai.functions.ts` — optional `mode` field with stricter system prompt.

# Optional generated images — nano banana 3 prompts

The site is complete without these. Each one is an optional photographic / painted
layer that sits **behind** the existing illustrated elements, so the prompts below
are written around how the code actually crops, tints and layers them.

| File (save in `public/assets/images/`) | Where it appears | Aspect | Suggested size | Background |
| --- | --- | --- | --- | --- |
| `sky-photo.png` | Hero (full viewport) + "look up." section | 16:10 (3:2 ok) | 2400 × 1500 | opaque, photo |
| `meadow-photo.png` | Top strip of the footer | 3:1 or 21:9 | 2400 × 800 | opaque, photo |
| `cloud-wash.png` | Top of the About section | 2:1 | 1600 × 800 | transparent PNG **or** plain white |

**How they are treated by the site (already wired):**
- `sky-photo.png` — `background-size: cover`, hero anchored at 32 % from the top, look-up section at 42 %, opacity 0.88 / 0.85. The CSS clouds and sun are hidden, and a blue gradient overlay is laid on top (≈46 % blue at the top → transparent → pale haze at the bottom), so the photo can be natural and does not need to be pre-darkened.
- `meadow-photo.png` — `cover`, anchored at 64 % from the top, opacity 0.9, placed **behind** the illustrated hills, grass, dandelions and the site's own sun glow (which sits at 71 % across / 34 % down). The lower ~55–60 % of the strip is covered by the hills, so what actually shows is a horizontal band of sky/haze.
- `cloud-wash.png` — full width at the top of About, `background-size: 100% auto`, opacity 0.55, `mix-blend-mode: multiply`. A wash painted on white paper sinks into the page paper automatically; a transparent PNG works too. Edges must fade out completely (no visible rectangle).
- **Dark mode:** all three are handled automatically — photos get a navy night wash, the wash is inverted to a subtle night cloud layer. No separate dark versions are needed.

**Compression:** export as PNG, then compress (TinyPNG, Squoosh, `pngquant`) to roughly ≤ 1.2 MB each. Keep the sky ≤ 2560 px wide, meadow ≤ 2400 px, wash ≤ 2000 px.

---

## 1. `sky-photo.png`

**Why the prompt is shaped this way:** the white headline sits on the left ~45 % of the hero, the white 3D scribble / origami bird sits centre-right, and the bottom edge blends into an illustrated meadow. So the left third must stay calm mid-blue, the clouds should live in the right two-thirds and the middle band, and the bottom quarter should turn pale and hazy.

### Prompt (copy-paste)

> Photorealistic wide photograph of a vast open daytime sky, no ground, no horizon, no sun disc. Clear cerulean blue at the top easing into soft powder blue and pale hazy blue toward the bottom edge. A loose drift of soft, cottony cumulus clouds with gently blurred edges, clustered mostly in the right two-thirds and along the lower middle band, while the left third stays clean, calm, mid-tone blue sky. A few thin, wispy cirrus streaks high in the frame. Natural sunlight from the upper right gives the top-right clouds a soft warm-white glow. Pastel analog film look, Fujifilm Portra 400, soft contrast, slightly desaturated, airy, calm and optimistic — an album-cover sky in the spirit of Porter Robinson's *Nurture*. Subtle fine film grain, even exposure, no vignette, no lens flare, no HDR, no sun rays.

**Negative prompt**

> text, watermark, logo, birds, airplane, contrail, power lines, buildings, trees, hills, horizon, land, sea, beach, sun disc, lens flare, heavy HDR, oversaturated, harsh contrast, dark storm clouds, rain, lightning, people, hands, cartoon, illustration, painting, anime, frame, border, vignette

**Settings / tips**
- Aspect ratio 3:2 or 16:10, 2K+. On phones the hero crops to the central ~45 % width, so keep the clouds spread across the middle — nothing important only at the far edges.
- Check the result by imagining a white headline over the left third: if that area is near-white cloud, ask for "left third clean mid-blue sky" again or pick another seed.
- No sun in the photo is fine — the layout already has a soft glow at the top right, and the CSS sun is hidden when the photo is on.

---

## 2. `meadow-photo.png`

**Why the prompt is shaped this way:** the strip is about 6:1 on desktop and 2.5:1 on phones; the bottom ~55–60 % is covered by illustrated green hills and grass, and the site's own sun glow + crayon sun sit at 71 % across. The visible part is the sky / horizon band, so put the horizon around 60–65 % of the image height and keep the very top calm.

### Prompt (copy-paste)

> Photorealistic panoramic photograph of a wide golden-hour meadow at the edge of a summer field, ultra-wide composition. Warm buttery cream sky filling the upper half, with a few thin sunlit clouds and soft peach and pale gold haze gathering near the horizon; a gentle low sun glow right of centre, about 70 % across the frame. Along the horizon at roughly 60–65 % of the frame height: a soft-focus distant meadow ridge with gentle treeline and tall grass silhouettes. Below it, a sunlit yellow-green field of soft blurred grass, warm bokeh. Dreamy golden-hour backlight, pastel analog film look, Fujifilm Portra 400, soft contrast, warm cream (#f8eed2), gold (#f2d35b) and soft yellow-green (#cfe3b4), subtle fine film grain, no vignette, no HDR.

**Negative prompt**

> text, watermark, logo, people, animals, cows, sheep, birds, houses, barn, fence, road, car, power lines, mountains, dark foreground, night, storm, rain, harsh contrast, oversaturated, neon colors, cartoon, illustration, painting, frame, border

**Settings / tips**
- Aspect ratio 3:1 (or 21:9), ~2400 × 800.
- The lower part of the frame will be hidden behind the illustrated hills — it is fine if the meadow there is soft and simple; avoid putting any focal point in the bottom third.
- Keep the top 25 % of the image simple sky (it sits right under the previous section).

---

## 3. `cloud-wash.png`

**Why the prompt is shaped this way:** it sits on the paper-coloured About section, behind the heading and body text on the left and the photo print on the right. It should read as a faint watercolour breath of sky — pale, airy, never darker than the text, with generous empty space and edges that vanish.

### Prompt (copy-paste)

> Soft watercolour cloud wash painted on white paper, flat scan of a delicate painting. Very pale sky blue (#cfe1f2, #dcebf8) with a whisper of warm cream, large translucent overlapping brush washes forming loose, drifting cloud shapes across the upper-left and upper-middle of the page. Edges feathered and bleeding softly into the white paper, gradually fading to nothing toward the bottom third and toward all four edges. Generous empty white space on the right side and in the lower half. Airy, minimal, low contrast, gentle paper texture, no outlines, no ink lines, no hard edges, no dark tones, no saturated colours.

**Negative prompt**

> text, letters, watermark, signature, outlines, ink lines, black lines, dark tones, saturated colors, heavy paint, opaque shapes, hard edges, visible rectangle border, geometric shapes, sun, birds, faces, landscape, horizon, frame, paper creases

**Settings / tips**
- Aspect ratio 2:1, ~1600 × 800, PNG.
- If the model gives you a transparent-background PNG, great. If it only gives opaque images, keep the background pure white (#ffffff) — the site multiplies the image onto the paper, so white disappears. Just make sure the wash fades fully to white/transparent before every edge.
- Keep the middle-left area (where the body text sits) nearly empty — the washes belong top-left, top-centre and far right.

---

## Enabling the images

1. Save the three files into `D:/Portfolio/public/assets/images/` with the exact names above.
2. Open `D:/Portfolio/src/main.js` and set the matching flags in `OPTIONAL_PHOTOS` to `true`:
   ```js
   const OPTIONAL_PHOTOS = {
     skyPhoto: true,
     meadowPhoto: true,
     cloudWash: true,
   };
   ```
3. Run `npm run dev` (or rebuild for production). Each flag is independent — enable only the images you like. Missing files are ignored safely, and the layers are only added after the image actually loads.
4. Check both themes with the toggle in the header: light uses the daylight photos, dark adds the night wash automatically.

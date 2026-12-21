# Qiyas (قياس) — try it on before you buy, from the shop you already buy from

Arabic-first virtual try-on and fit widget for small clothing sellers in Egypt who sell through
Instagram and Facebook DMs. A shopper opens the seller's link, uploads one photo, taps a garment, and
sees the garment on herself with a size recommendation. The seller gets a dashboard with the numbers
that change what they do: which pieces get tried on, and why photos get rejected.

Entry for **HackTheFashion Global'26** (Devpost). Built with the Clothsy AI try-on API.

## What is actually here

- `server.js` — one Node process serving the static front end and the API. The Clothsy key never
  leaves the server.
- `/api/gate` — the photo gate. It measures the real pixels before a credit is spent: format, byte
  size, pixel dimensions, aspect ratio, mean luminance, and focus (mean absolute gradient). It rejects
  with a specific reason in Arabic, and it returns the numbers it measured so the shopper can see why.
  What it does **not** do: it does not detect faces or count people. It says so instead of pretending.
- `/api/tryon` — gate first, then upload the photo to Clothsy, then a sync try-on with the garment's
  public URL, then cache by (photo hash + garment). A repeated request serves the cached image and
  spends no credit. Each success gets a shareable token.
- `/api/fit` — deterministic size recommendation from the seller's own size chart. No model, no
  guessing: it compares the shopper's chest/waist/hips to each size, reports a confidence from the
  margin between the best two sizes, and writes one plain Arabic sentence.
- `/api/stats` and `/seller` — the seller dashboard.
- `public/` — the Arabic RTL shopper page, the dashboard, the garment images.
- `data/catalogue.json` — the demo catalogue: four garments with Arabic names, EGP prices and size
  charts in cm.

## Run it

```bash
npm install
CLOTHSY_API_KEY=clothsy_live_... node server.js
# http://localhost:10000
```

Node 20+. `sharp` is the only dependency, used for the photo gate and for normalising the shopper's
photo to PNG before upload (Clothsy accepts JPEG or PNG only).

## Honest notes for judges

- **What was new in this submission period.** The repository, a placeholder page and a `/api/health`
  route existed before the build started (17 December). Everything above — the photo gate, the try-on
  route with caching, the fit engine, the Arabic shopper page, the result page, the seller dashboard —
  was written on 20 December for this event, and the commit history shows it.
- **Sample-only for now.** The public demo accepts only the built-in sample photos (`SAMPLE_ONLY`,
  on by default). A visitor's own photo is refused by the server before it reaches Clothsy. This
  stays until a reviewed consent flow is live: the photo goes to Clothsy as a processor, their API
  docs say uploads are deleted at the latest 35 days after upload and the result link works for 24
  hours, and the page says so above the button in Arabic and English.
- **Test images.** The demo garments and the sample shopper photo are Clothsy's own sample images,
  converted from webp to PNG because the API accepts JPEG or PNG only. They are used with credit and
  are not real customers. The app itself requires the shopper's consent checkbox before it sends
  anything, and sends `consent: true` to Clothsy only after that.
- **The try-on image is made by Clothsy.** What is ours is everything that decides whether the image is
  usable: the gate that protects the credit, the normalisation, the cache, the fit note and the
  seller's view.
- **Every generated image is labelled** in the interface as AI-generated.
- **What does not work yet:** the one-line embed script for a seller's own store page, per-garment
  analytics beyond the totals, and any face or person counting in the gate. None of them are claimed
  as working.

## Licence

MIT for our code. Clothsy's API and sample images remain theirs.

## Demo video

The video is assembled from screenshots captured from the live site (not a screen recording) with
synthetic text-to-speech narration, because this build has no camera or microphone in the loop. The
footage is genuine: every number on screen comes from the run being shown. The video description says
the same thing.

# Incursion Cam

Installable PWA camera. Two copies of the world collide from opposite sides, like the "incursion" fan edits.

## Run it
The camera only works on **HTTPS** (or `localhost`).

- Quick test on your computer: `npx serve .` then open http://localhost:3000
- Put it on your phone: drag this folder onto https://app.netlify.com/drop (free, gives an https link), or use GitHub Pages / Vercel / Cloudflare Pages.
- Install: open the link in Chrome (Android) and tap "Install app" in Camera tab or browser menu. On iPhone use Safari > Share > Add to Home Screen.

## Using it
- **Incursion** button: turns the effect on/off.
- **Gap**: quick slider above the shutter, or touch and drag on the viewfinder. The two amber lines show the edges of the gap.
- **Photo**: pick a gap, press the shutter. Saved to the in-app gallery (Save / Share from there).
- **Video**: set a gap, then Video tab > Motion. Collapse closes the gap from your starting value to zero, with flash, shake and an impact sound. Duration, start delay and speed curve are adjustable. "Preview motion" plays it without recording.
- **Look**: 8 built-in looks. "Import .cube LUT" adds your own 3D LUT (.cube). Large LUTs are resampled to 33 points.
- Pro controls: zoom, horizon shift, rift glow, mirror or rotate-180 symmetry, exposure, contrast, saturation, temperature, tint, vignette, grain, camera/video/photo resolution, timer, grid.
- Playback speed (0.25x to 2x) is available in the gallery video viewer.

## Notes
- Hold the phone in the orientation you want before you start recording. Output size is locked while recording.
- Recording uses MediaRecorder: MP4 where the browser supports it, otherwise WebM.
- Front camera preview and output are mirrored.

## Files
index.html, css/style.css, js/app.js (app), js/renderer.js (WebGL shader), js/luts.js (looks + .cube), js/store.js (storage), sw.js, manifest.webmanifest, icons/

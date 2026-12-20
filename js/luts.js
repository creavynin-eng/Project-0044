// Built-in looks (generated as 3D LUTs) + .cube importer.
// Texture layout: width = N*N, height = N. texel(x = b*N + r, y = g).

const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const sm = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

function grade({ contrast = 1, sat = 1, lift = [0, 0, 0], shadow = [0, 0, 0], high = [0, 0, 0], gamma = 1, mono = 0, fade = 0 }) {
  return (r, g, b) => {
    let c = [r, g, b].map(v => Math.pow(v, 1 / gamma));
    c = c.map(v => clamp01((v - 0.5) * contrast + 0.5));
    const l = lum(c[0], c[1], c[2]);
    c = c.map(v => l + (v - l) * sat);
    if (mono) c = c.map(v => l * mono + v * (1 - mono));
    const sh = 1 - sm(0, 0.6, l);
    const hi = sm(0.4, 1, l);
    c = c.map((v, i) => v + shadow[i] * sh + high[i] * hi + lift[i]);
    if (fade) c = c.map(v => fade + v * (1 - fade));
    return c.map(clamp01);
  };
}

export const PRESETS = {
  'Cinematic Teal & Orange': grade({ contrast: 1.12, sat: 1.12, shadow: [-0.05, 0.02, 0.07], high: [0.09, 0.035, -0.07] }),
  'Doomsday Amber': grade({ contrast: 1.18, sat: 1.2, gamma: 0.96, shadow: [-0.03, -0.01, 0.05], high: [0.12, 0.05, -0.09] }),
  'Blockbuster Warm': grade({ contrast: 1.1, sat: 1.05, shadow: [0.01, 0, -0.02], high: [0.08, 0.04, -0.05] }),
  'Cold Steel': grade({ contrast: 1.1, sat: 0.8, shadow: [-0.03, 0, 0.05], high: [-0.02, 0.01, 0.06] }),
  'Cyber Neon': grade({ contrast: 1.15, sat: 1.35, shadow: [0.05, -0.03, 0.08], high: [-0.04, 0.05, 0.08] }),
  'Faded Film': grade({ contrast: 0.92, sat: 0.85, fade: 0.06, shadow: [0.01, 0.02, 0.03], high: [0.04, 0.02, -0.02] }),
  'Noir B&W': grade({ contrast: 1.25, mono: 1 }),
  'Vivid Pop': grade({ contrast: 1.1, sat: 1.4 })
};

export function buildLut(fn, N = 32) {
  const data = new Uint8Array(N * N * N * 4);
  for (let b = 0; b < N; b++)
    for (let g = 0; g < N; g++)
      for (let r = 0; r < N; r++) {
        const v = fn(r / (N - 1), g / (N - 1), b / (N - 1));
        const i = (g * N * N + b * N + r) * 4;
        data[i] = Math.round(v[0] * 255);
        data[i + 1] = Math.round(v[1] * 255);
        data[i + 2] = Math.round(v[2] * 255);
        data[i + 3] = 255;
      }
  return data;
}

// Adobe/Resolve .cube (3D) -> {size, data}
export function parseCube(text) {
  let n = 0;
  let dmin = [0, 0, 0], dmax = [1, 1, 1];
  const vals = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    if (line.startsWith('TITLE')) continue;
    if (line.startsWith('LUT_1D_SIZE')) throw new Error('1D LUTs are not supported. Use a 3D .cube file.');
    if (line.startsWith('LUT_3D_SIZE')) { n = parseInt(line.split(/\s+/)[1], 10); continue; }
    if (line.startsWith('DOMAIN_MIN')) { dmin = line.split(/\s+/).slice(1, 4).map(Number); continue; }
    if (line.startsWith('DOMAIN_MAX')) { dmax = line.split(/\s+/).slice(1, 4).map(Number); continue; }
    if (/^[-+\d.eE\s]+$/.test(line)) {
      const p = line.split(/\s+/).map(Number);
      if (p.length >= 3) vals.push(p[0], p[1], p[2]);
    }
  }
  if (!n || vals.length < n * n * n * 3) throw new Error('Invalid or incomplete .cube file.');

  const T = n > 33 ? 33 : n;
  const data = new Uint8Array(T * T * T * 4);
  for (let b = 0; b < T; b++)
    for (let g = 0; g < T; g++)
      for (let r = 0; r < T; r++) {
        const sr = Math.round(r * (n - 1) / (T - 1));
        const sg = Math.round(g * (n - 1) / (T - 1));
        const sb = Math.round(b * (n - 1) / (T - 1));
        const si = (sr + sg * n + sb * n * n) * 3;
        const di = (g * T * T + b * T + r) * 4;
        for (let k = 0; k < 3; k++) {
          const v = (vals[si + k] - dmin[k]) / ((dmax[k] - dmin[k]) || 1);
          data[di + k] = Math.round(clamp01(v) * 255);
        }
        data[di + 3] = 255;
      }
  return { size: T, data };
}

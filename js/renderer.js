// WebGL renderer: camera frame -> incursion composition -> colour grade -> 3D LUT.

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main(){
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5); // (0,0) = top-left
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `
precision highp float;
varying vec2 vUv;

uniform sampler2D uVideo;
uniform sampler2D uLut;

uniform float uLutSize, uLutAmt, uHasLut;
uniform float uIncursion, uGap, uHoriz, uZoom, uOffset, uRot, uMirror, uGlow;
uniform float uExp, uContrast, uSat, uTemp, uTint, uVig, uGrain, uTime, uFlash;
uniform vec2 uShake;

vec3 src(vec2 uv){
  uv = clamp(uv, vec2(0.0005), vec2(0.9995));
  if (uMirror > 0.5) uv.x = 1.0 - uv.x;
  return texture2D(uVideo, uv).rgb;
}

// dist = distance from the OUTER edge of a half, c = cross-axis coordinate (0..1)
vec2 srcUv(float dist, float c, bool flipSide){
  float z = max(uZoom, 1.0);
  float cc = 0.5 + (c - 0.5) / z;
  if (flipSide && uRot > 0.5) cc = 1.0 - cc;
  float a = 1.0 - uOffset - dist / z;
  return uHoriz > 0.5 ? vec2(a, cc) : vec2(cc, a);
}

vec3 edgeCol(float h, float c){
  vec3 s = vec3(0.0);
  for (int i = -3; i <= 3; i++){
    s += src(srcUv(h, c + float(i) * 0.012, false));
  }
  return s / 7.0;
}

vec3 incursion(vec2 p){
  float t = uHoriz > 0.5 ? p.x : p.y;
  float c = uHoriz > 0.5 ? p.y : p.x;
  float h = (1.0 - uGap) * 0.5;
  vec3 col;
  float rift = 0.0;

  if (t < h){
    col = src(srcUv(t, c, true));
    rift = h - t;
  } else if (t > 1.0 - h){
    col = src(srcUv(1.0 - t, c, false));
    rift = t - (1.0 - h);
  } else {
    float k = (t - h) / max(1.0 - 2.0 * h, 0.0001);
    float mid = 1.0 - abs(k - 0.5) * 2.0;
    col = edgeCol(h, c);
    col *= 1.0 + uGlow * (0.30 + 0.9 * mid);
    col += vec3(1.0, 0.78, 0.5) * uGlow * 0.22 * mid;
    return col;
  }
  float g = smoothstep(0.0, 0.015, uGap);
  col += vec3(1.0, 0.72, 0.42) * exp(-rift * 38.0) * uGlow * 0.45 * g;
  return col;
}

vec3 applyLut(vec3 c){
  c = clamp(c, 0.0, 1.0);
  float N = uLutSize;
  float b = c.b * (N - 1.0);
  float b0 = floor(b);
  float b1 = min(b0 + 1.0, N - 1.0);
  float f = b - b0;
  float y = (c.g * (N - 1.0) + 0.5) / N;
  float xr = c.r * (N - 1.0) + 0.5;
  vec3 s0 = texture2D(uLut, vec2((b0 * N + xr) / (N * N), y)).rgb;
  vec3 s1 = texture2D(uLut, vec2((b1 * N + xr) / (N * N), y)).rgb;
  return mix(s0, s1, f);
}

void main(){
  vec3 col;
  if (uIncursion > 0.5){
    col = incursion(clamp(vUv + uShake, 0.0, 1.0));
    float t = uHoriz > 0.5 ? vUv.x : vUv.y;
    col += vec3(1.0, 0.92, 0.80) * uFlash * (0.22 + 1.2 * exp(-abs(t - 0.5) * 7.0));
  } else {
    col = src(vUv);
  }

  col *= exp2(uExp);
  col.r *= 1.0 + uTemp * 0.14 + uTint * 0.04;
  col.b *= 1.0 - uTemp * 0.14 + uTint * 0.04;
  col.g *= 1.0 - uTint * 0.08;
  col = clamp(col, 0.0, 1.0);
  col = (col - 0.5) * uContrast + 0.5;
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = clamp(mix(vec3(l), col, uSat), 0.0, 1.0);

  if (uHasLut > 0.5) col = mix(col, applyLut(col), uLutAmt);

  float v = 1.0 - smoothstep(0.25, 0.95, length((vUv - 0.5) * vec2(1.0, 1.1)));
  col *= mix(1.0, v, uVig);

  float n = fract(sin(dot(vUv * vec2(1021.0, 757.0) + uTime, vec2(12.9898, 78.233))) * 43758.5453);
  col += (n - 0.5) * uGrain * 0.12;

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

const UNIFORMS = [
  'uVideo','uLut','uLutSize','uLutAmt','uHasLut','uIncursion','uGap','uHoriz','uZoom','uOffset','uRot','uMirror','uGlow',
  'uExp','uContrast','uSat','uTemp','uTint','uVig','uGrain','uTime','uFlash','uShake'
];

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl', {
      preserveDrawingBuffer: true, antialias: false, alpha: false, powerPreference: 'high-performance'
    });
    if (!gl) throw new Error('WebGL is not available on this device.');
    this.gl = gl;
    this.canvas = canvas;

    const prog = this._program(VERT, FRAG);
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    this.u = {};
    UNIFORMS.forEach(n => (this.u[n] = gl.getUniformLocation(prog, n)));

    this.vtex = this._tex();
    this.ltex = this._tex();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.ltex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));

    gl.uniform1i(this.u.uVideo, 0);
    gl.uniform1i(this.u.uLut, 1);
    this.hasLut = 0;
    this.lutSize = 32;
  }

  _program(vs, fs) {
    const gl = this.gl;
    const mk = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  _tex() {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  }

  setLut(size, data) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.ltex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size * size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    this.lutSize = size;
    this.hasLut = 1;
  }

  clearLut() { this.hasLut = 0; }

  render(video, p) {
    const gl = this.gl, u = this.u;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.vtex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);

    gl.uniform1f(u.uLutSize, this.lutSize);
    gl.uniform1f(u.uHasLut, this.hasLut);
    gl.uniform1f(u.uLutAmt, p.lutAmt);
    gl.uniform1f(u.uIncursion, p.incursion ? 1 : 0);
    gl.uniform1f(u.uGap, p.gap);
    gl.uniform1f(u.uHoriz, p.horiz ? 1 : 0);
    gl.uniform1f(u.uZoom, p.zoom);
    gl.uniform1f(u.uOffset, p.offset);
    gl.uniform1f(u.uRot, p.rot180 ? 1 : 0);
    gl.uniform1f(u.uMirror, p.mirrorX ? 1 : 0);
    gl.uniform1f(u.uGlow, p.glow);
    gl.uniform1f(u.uExp, p.exposure);
    gl.uniform1f(u.uContrast, p.contrast);
    gl.uniform1f(u.uSat, p.sat);
    gl.uniform1f(u.uTemp, p.temp);
    gl.uniform1f(u.uTint, p.tint);
    gl.uniform1f(u.uVig, p.vignette);
    gl.uniform1f(u.uGrain, p.grain);
    gl.uniform1f(u.uTime, p.time);
    gl.uniform1f(u.uFlash, p.flash);
    gl.uniform2f(u.uShake, p.shakeX, p.shakeY);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}

// Small WebGL2 mesh viewer (orbit camera, Z up), ray picking and the top-down footprint image.
import type { Model } from './model';
import type { V3 } from './math';

export interface Camera { target: V3; yaw: number; pitch: number; dist: number }

const VS = `#version 300 es
in vec3 p; in vec3 n; in vec2 uv; uniform mat4 mvp; out vec3 vn; out vec2 vuv;
void main(){ vn=n; vuv=uv; gl_Position=mvp*vec4(p,1.0); }`;
const FS = `#version 300 es
precision highp float; in vec3 vn; in vec2 vuv; uniform vec3 color; uniform sampler2D tex; uniform bool useTex; out vec4 o;
void main(){ float l = 0.45 + 0.55*abs(dot(normalize(vn), normalize(vec3(0.4,-0.55,0.73))));
  vec4 c = useTex ? texture(tex, vuv) : vec4(color,1.0); if(c.a<0.1) discard; o=vec4(c.rgb*l,1.0); }`;

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export function basis(c: Camera) {
  const cp = Math.cos(c.pitch), back: V3 = [cp * Math.cos(c.yaw), cp * Math.sin(c.yaw), Math.sin(c.pitch)];
  const eye: V3 = [c.target[0] + back[0] * c.dist, c.target[1] + back[1] * c.dist, c.target[2] + back[2] * c.dist];
  const right = unit(cross([0, 0, 1], back)), up = cross(back, right);
  return { eye, back, right, up };
}
const F = 1 / Math.tan(25 * Math.PI / 180); // 50 degree vertical field of view

export function matrix(c: Camera, w: number, h: number): number[] {
  const { eye, back: z, right: x, up: y } = basis(c);
  const near = c.dist / 500, far = c.dist * 50, a = F * h / w, b = (far + near) / (near - far), d = 2 * far * near / (near - far);
  const tx = -dot(x, eye), ty = -dot(y, eye), tz = -dot(z, eye);
  return [ // column-major projection * view
    a * x[0], F * y[0], b * z[0], -z[0],
    a * x[1], F * y[1], b * z[1], -z[1],
    a * x[2], F * y[2], b * z[2], -z[2],
    a * tx, F * ty, b * tz + d, -tz];
}
/** Screen position (CSS pixels) of a model point, or null when behind the camera. */
export function screen(M: number[], p: V3, w: number, h: number): [number, number] | null {
  const q = M[3] * p[0] + M[7] * p[1] + M[11] * p[2] + M[15]; if (q <= 0) return null;
  return [((M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12]) / q + 1) / 2 * w, (1 - (M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13]) / q) / 2 * h];
}

/** First triangle hit under the cursor; snaps to a corner of that triangle when within 12 px. */
export function pick(model: Model, c: Camera, x: number, y: number, w: number, h: number): V3 | null {
  const { eye, back, right, up } = basis(c);
  const nx = (x / w * 2 - 1) * (w / h) / F, ny = (1 - y / h * 2) / F;
  const dir = unit([0, 1, 2].map(i => right[i] * nx + up[i] * ny - back[i]) as V3);
  let best = Infinity, tri: V3[] | null = null;
  for (const m of model.meshes) {
    const p = m.positions;
    for (let i = 0; i < p.length; i += 9) {
      const a: V3 = [p[i], p[i + 1], p[i + 2]], e1: V3 = [p[i + 3] - a[0], p[i + 4] - a[1], p[i + 5] - a[2]], e2: V3 = [p[i + 6] - a[0], p[i + 7] - a[1], p[i + 8] - a[2]];
      const pv = cross(dir, e2), det = dot(e1, pv); if (Math.abs(det) < 1e-12) continue;
      const tv = sub(eye, a), u = dot(tv, pv) / det; if (u < 0 || u > 1) continue;
      const qv = cross(tv, e1), v = dot(dir, qv) / det; if (v < 0 || u + v > 1) continue;
      const t = dot(e2, qv) / det;
      if (t > 0 && t < best) { best = t; tri = [a, [p[i + 3], p[i + 4], p[i + 5]], [p[i + 6], p[i + 7], p[i + 8]]]; }
    }
  }
  if (!tri) return null;
  const M = matrix(c, w, h);
  let snap: V3 | null = null, near = 12;
  for (const v of tri) { const s = screen(M, v, w, h); if (s) { const d = Math.hypot(s[0] - x, s[1] - y); if (d < near) { near = d; snap = v; } } }
  return snap ?? [0, 1, 2].map(i => eye[i] + dir[i] * best) as V3;
}

export class Renderer {
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private parts: { vao: WebGLVertexArrayObject; count: number; color: number[]; tex: WebGLTexture | null; buffers: WebGLBuffer[] }[] = [];
  private textures: WebGLTexture[] = [];
  onChange = () => {};
  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;
    const prog = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]] as const) {
      const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'Shader error');
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog); this.prog = prog;
  }
  setModel(model: Model) {
    const gl = this.gl;
    for (const p of this.parts) { gl.deleteVertexArray(p.vao); p.buffers.forEach(b => gl.deleteBuffer(b)); }
    this.textures.forEach(t => gl.deleteTexture(t)); this.textures = [];
    const tex = new Map<string, WebGLTexture>();
    for (const [key, data] of model.textures) {
      const t = gl.createTexture()!; this.textures.push(t);
      createImageBitmap(new Blob([data as BlobPart]), { imageOrientation: 'flipY' }).then(img => {
        gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.generateMipmap(gl.TEXTURE_2D); tex.set(key, t);
        this.parts.forEach((p, i) => { if (model.materials[model.meshes[i].material].texture === key) p.tex = t; });
        this.onChange();
      }).catch(() => { /* TGA/TIFF cannot be previewed; still exported */ });
    }
    this.parts = model.meshes.map(m => {
      const pos = Float32Array.from(m.positions), nrm = new Float32Array(pos.length);
      for (let i = 0; i < pos.length; i += 9) {
        const n = unit(cross([pos[i + 3] - pos[i], pos[i + 4] - pos[i + 1], pos[i + 5] - pos[i + 2]], [pos[i + 6] - pos[i], pos[i + 7] - pos[i + 1], pos[i + 8] - pos[i + 2]]));
        nrm.set(n, i); nrm.set(n, i + 3); nrm.set(n, i + 6);
      }
      const vao = gl.createVertexArray()!; gl.bindVertexArray(vao);
      const buffers: WebGLBuffer[] = [];
      const attr = (name: string, data: Float32Array, size: number) => {
        const loc = gl.getAttribLocation(this.prog, name), b = gl.createBuffer()!; buffers.push(b);
        gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      };
      attr('p', pos, 3); attr('n', nrm, 3); attr('uv', m.uvs ?? new Float32Array(pos.length / 3 * 2), 2);
      gl.bindVertexArray(null);
      return { vao, count: pos.length / 3, color: model.materials[m.material].color, tex: null, buffers };
    });
  }
  render(c: Camera) {
    const gl = this.gl, w = gl.canvas.width, h = gl.canvas.height;
    gl.viewport(0, 0, w, h); gl.clearColor(0.08, 0.09, 0.11, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    gl.useProgram(this.prog);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.prog, 'mvp'), false, matrix(c, w, h));
    for (const p of this.parts) {
      gl.uniform3fv(gl.getUniformLocation(this.prog, 'color'), p.color);
      gl.uniform1i(gl.getUniformLocation(this.prog, 'useTex'), p.tex ? 1 : 0);
      if (p.tex) gl.bindTexture(gl.TEXTURE_2D, p.tex);
      gl.bindVertexArray(p.vao); gl.drawArrays(gl.TRIANGLES, 0, p.count);
    }
    gl.bindVertexArray(null);
  }
}

/** Plan view of the model (highest surfaces drawn last) for the map overlay. */
export function planImage(model: Model): { img: HTMLCanvasElement; x0: number; y0: number; x1: number; y1: number } {
  const x1 = Math.max(model.size[0] / 2, 0.5), y1 = Math.max(model.size[1] / 2, 0.5), x0 = -x1, y0 = -y1;
  const k = 1024 / Math.max(x1 - x0, y1 - y0), img = document.createElement('canvas');
  img.width = Math.ceil((x1 - x0) * k); img.height = Math.ceil((y1 - y0) * k);
  const g = img.getContext('2d')!;
  const tris: [number, number, number][] = [];
  model.meshes.forEach((m, mi) => { for (let i = 0; i < m.positions.length; i += 9) tris.push([(m.positions[i + 2] + m.positions[i + 5] + m.positions[i + 8]) / 3, mi, i]); });
  tris.sort((a, b) => a[0] - b[0]);
  const top = model.size[2] || 1;
  for (const [z, mi, i] of tris) {
    const m = model.meshes[mi], p = m.positions, c = model.materials[m.material].color, l = 0.55 + 0.45 * z / top;
    g.fillStyle = g.strokeStyle = `rgb(${c.map(v => Math.round(Math.min(1, v * l) * 255)).join(',')})`;
    g.beginPath();
    for (let j = 0; j < 9; j += 3) { const x = (p[i + j] - x0) * k, y = (y1 - p[i + j + 1]) * k; j ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.closePath(); g.fill(); g.lineWidth = 0.7; g.stroke();
  }
  return { img, x0, y0, x1, y1 };
}

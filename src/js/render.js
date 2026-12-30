/* Draws one moment of the project with the graphics card. The preview and the export use this same code. */
import { P, view, end, clamp, scene } from './model.js';
import { media } from './media.js';

export const COLOR = [['exp', 'Exposure', -100], ['con', 'Contrast', -100], ['hi', 'Highlights', -100], ['lo', 'Shadows', -100], ['temp', 'Warmth', -100], ['tint', 'Tint', -100], ['sat', 'Saturation', -100], ['vib', 'Vibrance', -100]];
export const DETAIL = [['sharp', 'Sharpen', 0], ['den', 'Reduce grain', 0], ['soft', 'Blur', 0], ['vig', 'Vignette', 0], ['grain', 'Film grain', 0], ['fade', 'Faded blacks', 0]];
export const LOOKS = [
  ['', 'None', {}], ['pop', 'Pop', { con: 22, sat: 18, vib: 25, lo: 10, sharp: 20 }], ['cine', 'Cinematic', { con: 18, sat: -8, fade: 12, vig: 22, w0: [-.28, -.2, 0], w2: [.26, .14, 0] }],
  ['neon', 'Neon', { con: 24, sat: 30, vib: 20, exp: -6, w0: [-.1, -.42, 0], w2: [.32, -.22, 0] }], ['clear', 'Clear', { lo: 42, exp: 10, con: 6, vib: 18, sharp: 30 }], ['warm', 'Golden', { temp: 42, con: 8, sat: 8, hi: -14, lo: 10 }],
  ['cold', 'Frost', { temp: -42, con: 10, sat: -12, tint: -6 }], ['grit', 'Gritty', { con: 38, sat: -36, sharp: 45, vig: 30, grain: 22 }], ['retro', 'Retro', { fade: 34, sat: -18, temp: 24, tint: 10, grain: 26, vig: 18 }], ['mono', 'Mono', { sat: -100, con: 20 }], ['noir', 'Noir', { sat: -100, con: 52, vig: 44, grain: 24, exp: -6 }], ['dream', 'Dream', { fade: 18, exp: 10, con: -14, soft: 7, sat: 10, w1: [.16, -.12, 0] }],
];
export const TRANS = [['cross', 'Crossfade'], ['black', 'To black'], ['white', 'Flash'], ['wipe', 'Wipe'], ['push', 'Push left'], ['up', 'Push up'], ['zoom', 'Zoom'], ['circle', 'Circle'], ['glitch', 'Glitch'], ['pixel', 'Pixels']];

const FILL = `vec2 r(vec2 v,float a){float c=cos(a),s=sin(a);return vec2(v.x*c-v.y*s,v.x*s+v.y*c);}`;
const VS = `#version 300 es
in vec2 p;uniform vec2 F,C,S,O,X,Y;uniform float A;out vec2 uv,q;${FILL}
void main(){q=p;uv=O+X*p.x+Y*p.y;vec2 d=(C+r((p-.5)*S,A))/F*2.-1.;gl_Position=vec4(d.x,-d.y,0,1);}`;
const COLORFS = `#version 300 es
precision highp float;in vec2 uv,q;out vec4 o;uniform sampler2D T;uniform vec2 px;uniform float op,sharp,den,soft,exp_,con,hi,lo,temp,tint,sat,vib,vig,grain,fade,seed;uniform vec3 w0,w1,w2;uniform bool plain;uniform sampler2D U,V;uniform int yuv;uniform mat3 ym;uniform vec3 yo;
vec4 G(vec2 p){if(yuv==0)return texture(T,p);vec3 c=vec3(texture(T,p).r,yuv==1?vec2(texture(U,p).r,texture(V,p).r):texture(U,p).rg);return vec4(clamp(ym*(c-yo),0.,1.),1);}
float L(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}float h(vec2 v){return fract(sin(dot(v,vec2(12.9898,78.233))+seed)*43758.5453);}
void main(){vec4 t=G(uv);vec3 c=t.rgb;if(!plain){
if(den>0.){vec3 s=c;float w=1.;for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){if(x==0&&y==0)continue;vec3 n=G(uv+vec2(x,y)*px*1.3).rgb;vec3 d=n-c;float k=exp(-dot(d,d)/(.0006+.02*den*den))*exp(-float(x*x+y*y)/6.);s+=n*k;w+=k;}c=mix(c,s/w,min(1.,den*2.));}
if(soft>0.){vec3 s=c;float w=1.;for(int i=1;i<33;i++){float f=float(i),a=f*2.39996,R=sqrt(f/33.);s+=G(uv+vec2(cos(a),sin(a))*R*px*soft*60.).rgb;w+=1.;}c=s/w;}
if(sharp>0.){vec3 b=(G(uv+vec2(px.x,0)).rgb+G(uv-vec2(px.x,0)).rgb+G(uv+vec2(0,px.y)).rgb+G(uv-vec2(0,px.y)).rgb)*.25;c=clamp(c+(c-b)*sharp*1.6,0.,1.);}
c*=vec3(1.+temp*.22+tint*.06,1.-tint*.14,1.-temp*.24+tint*.06);
c=pow(pow(max(c,0.),vec3(2.2))*exp2(exp_*1.6),vec3(1./2.2));
float l=L(c);c+=c*lo*.9*(1.-smoothstep(0.,.55,l))+lo*.05*(1.-smoothstep(0.,.3,l));c+=hi*.38*smoothstep(.45,1.,l)*(hi>0.?(1.2-c):c);
c=con>=0.?mix(c,mix(2.*c*c,1.-2.*(1.-c)*(1.-c),step(.5,c)),con*.85):mix(c,vec3(.5),-con*.6);
l=clamp(L(c),0.,1.);c+=w0*(1.-l)*(1.-l)*.5;c+=w1*l*(1.-l)*1.7;c+=w2*l*l*.45;
l=L(c);c=mix(vec3(l),c,1.+sat*(sat>0.?1.1:1.));float mx=max(c.r,max(c.g,c.b)),mn=min(c.r,min(c.g,c.b));l=L(c);c=mix(vec3(l),c,1.+vib*(1.-clamp(mx-mn,0.,1.))*.9);
c=c*(1.-fade*.32)+fade*.17;
if(vig>0.){vec2 v=q-.5;c*=1.-vig*1.15*smoothstep(.12,.62,dot(v,v)*1.55);}
if(grain>0.)c+=(h(floor(q/px*.7))-.5)*grain*.28*(1.-.4*l);}
float a=t.a*op;o=vec4(clamp(c,0.,1.)*a,a);}`;
const BLURFS = `#version 300 es
precision highp float;in vec2 uv;out vec4 o;uniform sampler2D T;uniform vec2 d;uniform float g;void main(){vec4 s=vec4(0);float w=0.;for(int i=-6;i<=6;i++){float k=exp(-float(i*i)/14.);s+=texture(T,uv+d*float(i))*k;w+=k;}o=s/w*vec4(g,g,g,1.);}`;
const COPYFS = `#version 300 es
precision highp float;in vec2 uv;out vec4 o;uniform sampler2D T;uniform float op;void main(){o=texture(T,uv)*op;}`;
const TRANSFS = `#version 300 es
precision highp float;in vec2 uv;out vec4 o;uniform sampler2D T,B;uniform float k,asp;uniform int ty;
vec4 a(vec2 u){return any(lessThan(u,vec2(0)))||any(greaterThan(u,vec2(1)))?vec4(0):texture(T,u);}vec4 b(vec2 u){return any(lessThan(u,vec2(0)))||any(greaterThan(u,vec2(1)))?vec4(0):texture(B,u);}
float h(float x){return fract(sin(x*127.1)*43758.5453);}
void main(){vec2 u=uv;float e=k*k*(3.-2.*k);
if(ty==0)o=mix(a(u),b(u),e);
else if(ty==1){o=k<.5?a(u)*(1.-e*2.):b(u)*(e*2.-1.);o.a=max(o.a,1.);}
else if(ty==2){float w=1.-abs(k*2.-1.);w=w*w*(3.-2.*w);o=mix(k<.5?a(u):b(u),vec4(1),w);}
else if(ty==3){float s=smoothstep(-.02,.02,e*1.04-.02-u.x);o=mix(a(u),b(u),s);}
else if(ty==4)o=u.x<1.-e?a(u+vec2(e,0)):b(u-vec2(1.-e,0));
else if(ty==5)o=u.y>e?a(u-vec2(0,e)):b(u+vec2(0,1.-e));
else if(ty==6){vec4 s=vec4(0);for(int i=0;i<8;i++){float f=float(i)/7.*.12*sin(k*3.1416);vec2 p=(u-.5);s+=mix(a(p/(1.+e*1.3+f)+.5),b(p/(.55+.45*e+f)+.5),smoothstep(.3,.7,k));}o=s/8.;}
else if(ty==7){vec2 p=(u-.5)*vec2(asp,1);float R=length(vec2(asp,1))*.5;o=mix(a(u),b(u),smoothstep(.01,-.01,length(p)-e*R*1.02));}
else if(ty==8){float w=1.-abs(k*2.-1.),s=floor(k*18.),r=floor(u.y*(8.+h(s)*22.)),d=(h(r+s*7.)-.5)*w*.35*step(.45,h(r*3.+s));vec2 c=vec2(w*.018,0),v=u+vec2(d,0);v.x=fract(v.x);bool n=k+(h(r+s)-.5)*w*.6>.5;vec4 x=n?b(v+c):a(v+c),y=n?b(v):a(v),z=n?b(fract(v-c)):a(fract(v-c));o=vec4(x.r,y.g,z.b,y.a);}
else{float w=1.-abs(k*2.-1.),z=mix(240.,14.,w);vec2 g=vec2(z*asp,z),p=w<.02?u:(floor(u*g)+.5)/g;o=mix(a(p),b(p),smoothstep(.4,.6,k));}}`;

export class Renderer {
  constructor(cv) {
    this.cv = cv; const gl = this.gl = cv.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) throw new Error('blip needs a graphics card feature (WebGL 2) that is off or missing here.');
    const info = gl.getExtension('WEBGL_debug_renderer_info'); this.card = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : ''; this.soft = /basic render|swiftshader|llvmpipe|software|warp/i.test(this.card);
    this.prog = {}; for (const [n, f] of [['color', COLORFS], ['blur', BLURFS], ['copy', COPYFS], ['trans', TRANSFS]]) this.prog[n] = this.build(f);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); this.tex = new Map(); this.fbo = {};
  }
  build(fs) {
    const gl = this.gl, p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); }
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = [gl.getUniformLocation(p, a.name), a.type]; } return { p, u };
  }
  use(n, vals) {
    const gl = this.gl, { p, u } = this.prog[n]; gl.useProgram(p);
    for (const k in vals) { const e = u[k]; if (!e) continue; const v = vals[k]; if (e[1] === gl.FLOAT) gl.uniform1f(e[0], v); else if (e[1] === gl.FLOAT_VEC2) gl.uniform2fv(e[0], v); else if (e[1] === gl.FLOAT_VEC3) gl.uniform3fv(e[0], v); else if (e[1] === gl.FLOAT_MAT3) gl.uniformMatrix3fv(e[0], false, v); else gl.uniform1i(e[0], v); }
  }
  quad() { this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4); }
  slot(key) {
    let t = this.tex.get(key); if (t) { t.used = this.tick; return t; } const gl = this.gl; t = { tex: gl.createTexture(), v: null, used: this.tick, w: 1, h: 1 };
    gl.bindTexture(gl.TEXTURE_2D, t.tex); for (const [a, b] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, a, b); this.tex.set(key, t); return t;
  }
  load(key, src, v, pre) { const gl = this.gl, t = this.slot(key); if (t.v !== v) { gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !!pre); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); t.v = v; } return t; }
  target(name, w, h) {
    const gl = this.gl; let f = this.fbo[name]; if (!f) { f = this.fbo[name] = { f: gl.createFramebuffer(), t: this.slot('fbo' + name) }; } f.t.used = Infinity;
    if (f.w !== w || f.h !== h) { gl.bindTexture(gl.TEXTURE_2D, f.t.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.bindFramebuffer(gl.FRAMEBUFFER, f.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, f.t.tex, 0); f.w = w; f.h = h; }
    return f;
  }
  into(f, clear = true) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, f ? f.f : null); gl.viewport(0, 0, f ? f.w : this.cv.width, f ? f.h : this.cv.height); if (clear) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); } this.now = f; }
  full(flip) { return { F: [1, 1], C: [.5, .5], S: [1, 1], A: 0, O: flip ? [0, 1] : [0, 0], X: [1, 0], Y: flip ? [0, -1] : [0, 1] }; }

  /* the newest picture for a clip, as a texture */
  source(c, readers) {
    const m = media.get(c.media); if (!m) return null; if (m.img) return Object.assign(this.load('m' + m.id, m.img, m.id), { m });
    const r = readers.get(c.id), s = r?.cur; if (!s) { const t = this.tex.get('c' + c.id); return t?.v ? Object.assign(t, { m }) : null; }
    const v = r.key + ':' + r.n; let t = this.slot('c' + c.id); if (r.raw) { if (t.v !== v) { this.planes(t, r.raw); t.v = v; } return Object.assign(t, { m }); } t.yuv = 0; t.size = ''; if (t.v !== v) { const f = s.toVideoFrame(); try { this.load('c' + c.id, f, v); } finally { f.close(); } } return Object.assign(t, { m });
  }
  /* brightness and color as separate small textures; the shader turns them into a picture */
  planes(t, r) {
    const gl = this.gl, cw = (r.w + 1) >> 1, ch = (r.h + 1) >> 1, two = r.format === 'NV12', list = two ? [[t.tex, r.w, r.h, gl.R8, gl.RED, 1], [this.plane(t, 0), cw, ch, gl.RG8, gl.RG, 2]] : [[t.tex, r.w, r.h, gl.R8, gl.RED, 1], [this.plane(t, 0), cw, ch, gl.R8, gl.RED, 1], [this.plane(t, 1), cw, ch, gl.R8, gl.RED, 1]], size = r.format + r.w + 'x' + r.h;
    gl.activeTexture(gl.TEXTURE0); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    list.forEach(([tex, w, h, inner, fmt, bytes], i) => { gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_ROW_LENGTH, r.planes[i].stride / bytes); if (t.size === size) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, fmt, gl.UNSIGNED_BYTE, r.buf, r.planes[i].offset); else gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, fmt, gl.UNSIGNED_BYTE, r.buf, r.planes[i].offset); });
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); t.size = size; t.yuv = two ? 2 : 1; Object.assign(t, matrix(r));
  }
  plane(t, i) { const gl = this.gl; t.more ||= []; if (!t.more[i]) { t.more[i] = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t.more[i]); for (const [a, b] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, a, b); } return t.more[i]; }
  bind(s) { const gl = this.gl; if (s.yuv) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, s.more[0]); if (s.yuv === 1) { gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, s.more[1]); } } gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s.tex); return s.yuv ? { yuv: s.yuv, ym: s.ym, yo: s.yo } : { yuv: 0 }; }
  clip(c, t, W, H, readers, opts = {}) {
    const s = this.source(c, readers); if (!s) return; const gl = this.gl, m = s.m, k = clamp((t - c.start) / c.dur, 0, 1), g = view(c, c.end ? k * k * (3 - 2 * k) : 0), crop = opts.raw ? null : c.crop, cr = crop || { x: 0, y: 0, w: 1, h: 1 };
    const box = opts.raw ? fitBox({ ...c, crop: null, x: 0, y: 0, z: 100, rot: 0, fit: 'fit', end: null }, m, W, H, { x: 0, y: 0, z: 100 }) : fitBox(c, m, W, H, g);
    const map = (x, y) => { if (c.fh && !opts.raw) x = 1 - x; if (c.fv && !opts.raw) y = 1 - y; x = cr.x + x * cr.w; y = cr.y + y * cr.h; return m.rot === 90 ? [y, 1 - x] : m.rot === 180 ? [1 - x, 1 - y] : m.rot === 270 ? [1 - y, x] : [x, y]; };
    const O = map(0, 0), X = map(1, 0), Y = map(0, 1), uv = { O, X: [X[0] - O[0], X[1] - O[1]], Y: [Y[0] - O[0], Y[1] - O[1]] };
    let op = c.op / 100; if (c.vi && t < c.start + c.vi) op *= clamp((t - c.start) / c.vi, 0, 1); if (c.vo && t > end(c) - c.vo) op *= clamp((end(c) - t) / c.vo, 0, 1); if (opts.raw) op = 1;
    const col = grade(c), plain = !!opts.raw || Object.values(col).every(v => Array.isArray(v) ? !v.some(Boolean) : !v), sw = m.rot % 180 ? m.h : m.w, sh = m.rot % 180 ? m.w : m.h, back = this.now;
    gl.activeTexture(gl.TEXTURE0);
    if (c.fit === 'blur' && !opts.raw) {
      const bw = 192, bh = Math.max(2, Math.round(bw * H / W)), f1 = this.target('b1', bw, bh), f2 = this.target('b2', bw, bh), cov = fitBox({ ...c, rot: 0, fit: 'fill' }, m, bw, bh, { x: 0, y: 0, z: 108 });
      this.into(f1); const px = this.bind(s); this.use('color', { ...uv, ...px, U: 2, V: 3, F: [bw, bh], C: [cov.cx, cov.cy], S: [cov.w, cov.h], A: 0, px: [1 / sw, 1 / sh], op: 1, plain, ...col, sharp: 0, den: 0, soft: 0, grain: 0, vig: 0 }); this.quad();
      for (let i = 0; i < 2; i++) { this.into(f2); gl.bindTexture(gl.TEXTURE_2D, f1.t.tex); this.use('blur', { ...this.full(true), d: [1.4 / bw, 0], g: 1 }); this.quad(); this.into(f1); gl.bindTexture(gl.TEXTURE_2D, f2.t.tex); this.use('blur', { ...this.full(true), d: [0, 1.4 / bh], g: i ? .72 : 1 }); this.quad(); }
      this.into(back, false); gl.bindTexture(gl.TEXTURE_2D, f1.t.tex); this.use('copy', { ...this.full(true), op }); this.quad();
    }
    const px2 = this.bind(s); this.use('color', { ...uv, ...px2, U: 2, V: 3, F: [W, H], C: [box.cx, box.cy], S: [box.w, box.h], A: box.a, px: [1 / sw, 1 / sh], op, plain, seed: (Math.floor(t * 24) % 97) * .37, ...col }); this.quad();
  }
  /* readers: clip id → Reader. opts.crop: show this clip whole, for the crop tool. */
  draw(t, readers, opts = {}) {
    const gl = this.gl, W = this.cv.width, H = this.cv.height; this.tick = (this.tick || 0) + 1; this.into(null, false);
    const bg = opts.crop ? [.07, .07, .09] : hex(P.bg); gl.clearColor(...bg, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    if (opts.crop) this.clip(opts.crop, t, W, H, readers, { raw: true });
    else for (const s of scene(t)) {
      if (s.clip) this.clip(s.clip, t, W, H, readers);
      else if (s.text) this.text(s.text, s.lt, W, H);
      else {
        const A = this.target('A', W, H), B = this.target('B', W, H); this.into(A); if (s.a) this.clip(s.a, t, W, H, readers); this.into(B); this.clip(s.b, t, W, H, readers); this.into(null, false);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, B.t.tex); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, A.t.tex);
        this.trans(s.type, s.k, W / H);
      }
    }
    if (this.tick % 60 === 0) for (const [k, x] of this.tex) if (x.used < this.tick - 400) { gl.deleteTexture(x.tex); for (const y of x.more || []) if (y) gl.deleteTexture(y); this.tex.delete(k); }
  }
  trans(type, k, asp) { const f = this.full(true); this.use('trans', { ...f, T: 0, B: 1, k, asp, ty: Math.max(0, TRANS.findIndex(x => x[0] === type)) }); this.quad(); }
  text(c, lt, W, H) {
    const u = motion(c, lt), key = JSON.stringify([c.text, c.st, c.x, c.y, W, H, u.step, fontsReady]), id = 't' + c.id, had = this.tex.get(id);
    if (!had || had.v !== key) { const cv = this.pad ||= new OffscreenCanvas(W, H); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } const x = cv.getContext('2d'); x.clearRect(0, 0, W, H); paintText(x, c, W, H, u.step); this.load(id, cv, key, true); }
    const s = this.slot(id), gl = this.gl, cx = W * (.5 + c.x), cy = H * (.5 + c.y); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, s.tex);
    /* grow and turn around the middle of the text, not the middle of the frame */
    const a = c.rot * Math.PI / 180, dx = (W / 2 - cx) * u.scale, dy = (H / 2 - cy) * u.scale, C = [cx + dx * Math.cos(a) - dy * Math.sin(a) + u.dx * W, cy + dx * Math.sin(a) + dy * Math.cos(a) + u.dy * H];
    this.use('copy', { F: [W, H], C, S: [W * u.scale, H * u.scale], A: a, O: [0, 0], X: [1, 0], Y: [0, 1], op: u.op * c.op / 100 }); this.quad();
  }
  forget(id) { const t = this.tex.get('c' + id); if (t) t.v = null; }
  close() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
/* how to turn brightness and color back into red, green and blue; the numbers depend on the recording */
function matrix(r) {
  const m = r.space?.matrix, full = !!r.space?.fullRange, [kr, kb] = m === 'bt2020-ncl' ? [.2627, .0593] : m === 'bt709' || (!m && r.h >= 720) || m === 'rgb' ? [.2126, .0722] : [.299, .114], kg = 1 - kr - kb, y = full ? 1 : 255 / 219, c = full ? 1 : 255 / 224;
  return { ym: [y, y, y, 0, -2 * (1 - kb) * kb / kg * c, 2 * (1 - kb) * c, 2 * (1 - kr) * c, -2 * (1 - kr) * kr / kg * c, 0], yo: [full ? 0 : 16 / 255, 128 / 255, 128 / 255] };
}
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

/* where a clip lands in the frame: middle, size and turn */
export function fitBox(c, m, W, H, g) {
  const cr = c.crop || { w: 1, h: 1 }, turn = Math.abs(c.rot % 180) === 90, w = m.w * cr.w, h = m.h * cr.h, a = turn ? h / w : w / h, F = W / H;
  let bw = (c.fit === 'fill' ? a < F : a > F) ? W : H * a; const z = g.z / 100; let bh = bw / a; if (turn) [bw, bh] = [bh, bw];
  return { cx: W * (.5 + g.x), cy: H * (.5 + g.y), w: bw * z, h: bh * z, a: c.rot * Math.PI / 180 };
}
const wheel = w => { if (!w) return [0, 0, 0]; const m = Math.hypot(w[0], w[1]), a = Math.atan2(-w[1], w[0]), l = (w[2] || 0) * .8; return [0, 2.0944, 4.18879].map(o => Math.cos(a - o) * m + l); };
/* the color sliders plus the chosen look, as numbers for the graphics card */
export function grade(c) {
  const L = LOOKS.find(l => l[0] === c.look)?.[2] || {}, k = (c.la ?? 100) / 100, s = c.c || {}, v = n => clamp(((s[n] || 0) + (L[n] || 0) * k) / 100, -1.2, 1.2), w = n => { const a = wheel(s[n]), b = wheel(L[n]); return a.map((x, i) => x + b[i] * k); };
  return { exp_: v('exp'), con: Math.max(-1, v('con')), hi: v('hi'), lo: v('lo'), temp: v('temp'), tint: v('tint'), sat: Math.max(-1, v('sat')), vib: v('vib'), sharp: v('sharp'), den: v('den'), soft: v('soft'), vig: v('vig'), grain: v('grain'), fade: v('fade'), w0: w('w0'), w1: w('w1'), w2: w('w2') };
}

/* ---------- text ---------- */
export const FONTS = [['Figtree', 'Clean'], ['Anton', 'Big and loud'], ['Bangers', 'Comic'], ['Bebas Neue', 'Tall'], ['Fredoka', 'Round'], ['Luckiest Guy', 'Cartoon'], ['Montserrat', 'Modern'], ['Oswald', 'Narrow'], ['Orbitron', 'Sci-fi'], ['Permanent Marker', 'Marker'], ['Press Start 2P', 'Arcade'], ['Russo One', 'Esports'], ['Caveat', 'Handwritten'], ['Playfair Display', 'Classic'], ['Special Elite', 'Typewriter'], ['VT323', 'Terminal']];
export let fontsReady = 0;
const asked = new Set();
export async function needFont(f, then) { if (asked.has(f)) return; asked.add(f); try { await Promise.all([document.fonts.load(`400 40px "${f}"`), document.fonts.load(`700 40px "${f}"`)]); } catch { /* the fallback stays */ } fontsReady++; then?.(); }
export const allFonts = () => Promise.all([...new Set(P.clips.filter(c => c.type === 'text').map(c => c.st.font))].flatMap(f => [document.fonts.load(`400 40px "${f}"`), document.fonts.load(`700 40px "${f}"`)])).catch(() => {});

export function motion(c, lt) {
  const o = { op: 1, scale: 1, dx: 0, dy: 0, step: -1 }, left = c.dur - lt, a = c.anim, ease = x => 1 - (1 - clamp(x, 0, 1)) ** 3;
  if (['fade', 'pop', 'up'].includes(a)) o.op = Math.min(1, clamp(lt / .2, 0, 1), clamp(left / .2, 0, 1));
  if (a === 'pop') { const x = clamp(lt / .32, 0, 1); o.scale = x < 1 ? 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2 : 1; o.scale = Math.max(.01, o.scale); }
  if (a === 'up') o.dy = (1 - ease(lt / .35)) * .08;
  if (a === 'type') { const n = [...c.text].length; o.step = Math.min(n, Math.floor(lt / Math.min(.06, c.dur * .7 / n)) + 1); }
  if (a === 'words') { const n = c.text.trim().split(/\s+/).length; o.step = Math.min(n - 1, Math.floor(lt / c.dur * n)); }
  return o;
}
let probe;
export function layout(x, c, W, H) {
  x ||= (probe ||= new OffscreenCanvas(4, 4).getContext('2d')); const s = c.st, k = Math.min(W, H) / 1080, z = s.size * k, max = W * s.wide / 100;
  x.font = `${s.italic ? 'italic ' : ''}${s.bold ? 700 : 400} ${z}px "${s.font}", Figtree, sans-serif`; const txt = s.caps ? c.text.toUpperCase() : c.text, lines = [];
  for (const para of txt.split('\n')) { let line = ''; for (const w of para.split(' ')) { const t = line ? line + ' ' + w : w; if (line && x.measureText(t).width > max) { lines.push(line); line = w; } else line = t; } lines.push(line); }
  const lh = z * s.gap / 100, ws = lines.map(l => x.measureText(l).width), w = Math.max(z * .5, ...ws), h = lh * lines.length, pad = s.box ? z * .28 : 0;
  return { z, k, lines, ws, lh, w, h, pad, cx: W * (.5 + c.x), cy: H * (.5 + c.y) };
}
function paintText(x, c, W, H, step) {
  const L = layout(x, c, W, H), s = c.st, { z, lines, ws, lh, w, h, cx, cy, pad } = L, left = i => s.align === 'left' ? cx - w / 2 : s.align === 'right' ? cx + w / 2 - ws[i] : cx - ws[i] / 2, base = i => cy - h / 2 + lh * (i + .5) + z * .35;
  x.textBaseline = 'alphabetic'; x.lineJoin = 'round';
  if (s.box) { x.globalAlpha = s.box / 100; x.fillStyle = s.boxc; x.beginPath(); lines.forEach((l, i) => { if (!l) return; const t = cy - h / 2 + lh * i; x.roundRect(left(i) - pad, t - pad * .25, ws[i] + pad * 2, lh + pad * .5, z * .16); }); x.fill(); x.globalAlpha = 1; }
  const run = (l, i, n0) => {
    if (c.anim === 'type') { const ch = [...l]; l = ch.slice(0, Math.max(0, step - n0)).join(''); }
    const pen = (t, px, col) => { if (s.sh) { x.shadowColor = `rgba(0,0,0,${s.sh / 100})`; x.shadowBlur = z * .14; x.shadowOffsetY = z * .05; } if (s.out) { x.lineWidth = z * s.out / 100; x.strokeStyle = s.outc; x.strokeText(t, px, base(i)); x.shadowColor = 'transparent'; } x.fillStyle = col; x.fillText(t, px, base(i)); x.shadowColor = 'transparent'; };
    if (c.anim !== 'words') return pen(l, left(i), s.color); let px = left(i), k = n0; for (const wd of l.split(' ')) { if (wd) { pen(wd, px, k === step ? s.hi : s.color); k++; } px += x.measureText(wd + ' ').width; }
  };
  let n = 0; lines.forEach((l, i) => { run(l, i, n); n += c.anim === 'words' ? l.split(' ').filter(Boolean).length : [...l].length + 1; });
}

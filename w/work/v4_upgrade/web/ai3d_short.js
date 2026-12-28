// AI3D pilot (copy of ocean.js engine + AI-still -> procedural part model). The Drowned Ages - underwater 3D shot engine (three.js r187, WebGL2 on SwiftShader, seek-per-frame).
// Look stack (research/3d_render_keywords.md): IBL-ish water dome + ACES tone mapping, god-ray shafts, animated
// caustics on every up-facing surface, exponential depth fog, marine-snow soft particles drifting on a flow field,
// displacement + triplanar-noise seabed and rocks, PCF soft shadows, emissive + bloom bioluminescence, swaying
// fronds, half-strength lens distortion, light grain, gentle diver camera bob. Caustic line function adapted from
// glsl-studies fn-209 causticLace (MIT, (c) 2026 gokayfem).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const P = Object.assign({ id: 'test', dur: 4, scale: 0.6667, fps: 24 }, JSON.parse(decodeURIComponent(location.hash.slice(1) || '{}')));
const W = 1080, H = 1920, FPS = P.fps;   // VERTICAL Shorts copy (2026-12-28): only W/H, camAt segments and S.short_ambush differ from ai3d.js
let seed = [...P.id].reduce((a, c) => a * 31 + c.charCodeAt(0) >>> 0, 7);
const rnd = () => { seed = seed + 0x6D2B79F5 >>> 0; let t = seed; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const R = (a, b) => a + (b - a) * rnd();
const cl = x => Math.max(0, Math.min(1, x)); const ease = x => { x = cl(x); return x * x * (3 - 2 * x); };
const eio = x => { x = cl(x); return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };

// ---------------- renderer ----------------
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(P.scale); renderer.setSize(W, H, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = P.exposure || 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(P.fov || 38, W / H, 0.1, 400);
const U = { uTime: { value: 0 } };

// ---------------- palette / water ----------------
const WATER = P.water || { deep: 0x03111f, mid: 0x0b3a4f, top: 0x3f9fb0, fog: 0x072636, density: 0.042 };
scene.fog = new THREE.FogExp2(WATER.fog, WATER.density);
scene.background = new THREE.Color(WATER.fog);
const SUN = new THREE.Vector3(0.25, 1, 0.15).normalize();

const GL_NOISE = `
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);
 return mix(mix(h21(i),h21(i+vec2(1,0)),u.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),u.x),u.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=p*2.03+17.1;a*=.5;}return s;}
float cLace(vec2 p,float t){vec2 q=p+0.22*vec2(sin(1.7*p.y+t),cos(1.3*p.x-0.7*t));
 float f=sin(2.9*q.x+q.y)+0.80*sin(2.6*q.y-1.2*q.x);return 1.0-smoothstep(0.0,0.38,abs(f));}
float caust(vec2 p,float t){vec2 w=p+1.3*vec2(fbm(p*.35+t*.07),fbm(p*.35-t*.05+9.));
 float c=cLace(w,t*1.1)*.55+cLace(mat2(.8,-.6,.6,.8)*w*1.63+4.1,t*1.37)*.45+cLace(mat2(.6,.8,-.8,.6)*w*.71-2.,t*.83)*.35;
 return c*c*1.6;}
`;

// water dome: vertical gradient, sun glow, angular shafts seen from inside
const dome = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false, uniforms: Object.assign({
    cDeep: { value: new THREE.Color(WATER.deep) }, cMid: { value: new THREE.Color(WATER.mid) }, cTop: { value: new THREE.Color(WATER.top) },
    sun: { value: SUN }, shaft: { value: P.shaftI ?? 1 } }, U),
  vertexShader: `varying vec3 vD;void main(){vD=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position.z=gl_Position.w;}`,
  fragmentShader: GL_NOISE + `uniform vec3 cDeep,cMid,cTop,sun;uniform float uTime,shaft;varying vec3 vD;
  void main(){float y=vD.y;vec3 c=mix(cDeep,cMid,smoothstep(-.55,.15,y));c=mix(c,cTop,smoothstep(.05,.95,y));
   float s=max(dot(vD,sun),0.);c+=cTop*(pow(s,8.)*.9+pow(s,60.)*1.6);
   float a=atan(vD.x,vD.z);float r=fbm(vec2(a*7.,uTime*.12))*fbm(vec2(a*19.+3.,uTime*.2));
   c+=cTop*shaft*.55*r*smoothstep(-.1,.7,y)*(.4+.6*s);
   gl_FragColor=vec4(c,1.);}`
}));
scene.add(dome);

// lights: sun (shadow caster) + cool ambient fill (cheap IBL stand-in: hemisphere sky/floor)
const sunL = new THREE.DirectionalLight(0xbfeff0, P.sunI ?? 2.4);
sunL.position.copy(SUN).multiplyScalar(40); sunL.castShadow = true;
sunL.shadow.mapSize.set(1024, 1024); sunL.shadow.radius = 6; sunL.shadow.blurSamples = 12;
Object.assign(sunL.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 90 }); sunL.shadow.bias = -0.0008;
scene.add(sunL, sunL.target);
scene.add(new THREE.HemisphereLight(WATER.top, 0x0a1a1f, P.hemiI ?? 0.9));

// ---------------- material patch: caustics + rim + swim ----------------
function patch(mat, o = {}) {
  const u = { uCI: { value: o.caust ?? 1.0 }, uRim: { value: o.rim ?? 0.35 }, uRimC: { value: new THREE.Color(o.rimC ?? 0x5fd8d0) },
    uAmp: { value: o.amp ?? 0 }, uFreq: { value: o.freq ?? 1.1 }, uSpd: { value: o.spd ?? 5 }, uPh: { value: o.ph ?? 0 },
    uBend: { value: 0 }, uCS: { value: o.cs ?? 0.55 } };
  mat.userData.u = u;
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute float aU; uniform float uTime,uAmp,uFreq,uSpd,uPh,uBend; varying vec3 vWP;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef SWIM
      { float tw=pow(clamp(1.0-aU,0.,1.),1.5); float ph=uFreq*aU*6.2831-uTime*uSpd+uPh;
        #ifdef SWIMY
        transformed.y+=uAmp*tw*sin(ph); transformed.z+=uBend*(1.0-aU)*(1.0-aU);
        #else
        transformed.z+=uAmp*tw*sin(ph)+uBend*(1.0-aU)*(1.0-aU);
        #endif
      }
      #endif`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      vWP=(modelMatrix*vec4(transformed,1.0)).xyz;
      #ifdef USE_INSTANCING
      vWP=(modelMatrix*instanceMatrix*vec4(transformed,1.0)).xyz;
      #endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uTime,uCI,uRim,uCS; uniform vec3 uRimC; varying vec3 vWP;` + GL_NOISE)
      .replace('#include <tonemapping_fragment>', `
      { vec3 nW=normalize((vec4(normal,0.)*viewMatrix).xyz);
        float up=smoothstep(-.1,.9,nW.y);
        float ca=caust(vWP.xz*uCS+vWP.y*.15,uTime);
        gl_FragColor.rgb+=vec3(.55,.95,.95)*ca*up*uCI*diffuseColor.rgb*1.4;
        float fr=pow(1.0-abs(dot(normalize(vViewPosition),normal)),3.0);
        gl_FragColor.rgb+=uRimC*fr*uRim; }
      #include <tonemapping_fragment>`);
  };
  if (o.swim) mat.defines = o.vert ? { SWIM: '', SWIMY: '' } : { SWIM: '' };
  return mat;
}

// ---------------- seabed (displacement + triplanar-ish noise) ----------------
function vnoise2() { const p = new Float32Array(512); for (let i = 0; i < 512; i++) p[i] = rnd(); return (x, y) => {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi; const h = (a, b) => p[((a * 73 + b * 151) & 511 + 512) % 512];
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return (h(xi, yi) * (1 - u) + h(xi + 1, yi) * u) * (1 - v) + (h(xi, yi + 1) * (1 - u) + h(xi + 1, yi + 1) * u) * v; }; }
const vn2 = vnoise2();
const fbm2 = (x, y, o = 5) => { let a = .5, s = 0; for (let i = 0; i < o; i++) { s += a * vn2(x, y); x = x * 2.03 + 11.7; y = y * 2.03 + 3.1; a *= .5; } return s; };
function seabed(o = {}) {
  const S = o.size ?? 160, N = o.seg ?? 220;
  const g = new THREE.PlaneGeometry(S, S, N, N); g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position; const col = new Float32Array(pos.count * 3);
  const cs = new THREE.Color(o.sand ?? 0x8a8a76), cr = new THREE.Color(o.rock ?? 0x3d4440);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const dunes = Math.sin(x * .55 + fbm2(x * .05, z * .05) * 6) * .18 * (o.ripple ?? 1);
    const rock = Math.pow(fbm2(x * .045 + 30, z * .045), 3) * (o.rockH ?? 9);
    const y = (o.y ?? -6) + fbm2(x * .03, z * .03) * (o.hill ?? 5) + dunes + rock;
    pos.setY(i, y);
    const m = cl((rock - .8) / 2.2); const c = cs.clone().lerp(cr, m).multiplyScalar(.85 + .3 * vn2(x * .7, z * .7));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
  const mat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, metalness: 0 }), { caust: o.caust ?? .75, rim: 0, cs: .3 });
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = sh => { prev(sh); sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
     { vec3 q=vWP*.9; float t=fbm(q.xz)*.5+fbm(q.xy+5.)*.25+fbm(q.zy-3.)*.25; diffuseColor.rgb*=.72+.55*t;
       diffuseColor.rgb*=.85+.3*smoothstep(.45,.75,fbm(vWP.xz*3.1)); }`); };
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; scene.add(m);
  // displaced rocks
  for (let k = 0; k < (o.rocks ?? 10); k++) {
    let rg = new THREE.IcosahedronGeometry(R(.6, 2.4), 5); rg.deleteAttribute('uv'); rg.deleteAttribute('normal'); rg = mergeVertices(rg); const rp = rg.attributes.position;
    const sx = R(.8, 1.6), sy = R(.45, .9), oz = R(0, 99);
    for (let i = 0; i < rp.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(rp, i); const n = fbm2(v.x * 1.3 + oz, v.y * 1.3 + v.z * .7) ;
      v.multiplyScalar(.75 + .55 * n); v.x *= sx; v.y *= sy; rp.setXYZ(i, v.x, v.y, v.z); }
    rg.computeVertexNormals();
    const rm = new THREE.Mesh(rg, mat.clone()); rm.material.vertexColors = false; rm.material.color = new THREE.Color(o.rockC ?? 0x4a514b);
    rm.material.onBeforeCompile = mat.onBeforeCompile;
    const x = R(-30, 30), z = R(-40, 6); rm.position.set(x, heightAt(x, z, o) - .2, z); rm.rotation.y = R(0, 6);
    rm.castShadow = rm.receiveShadow = true; scene.add(rm);
  }
  return m;
}
function heightAt(x, z, o = {}) {
  const dunes = Math.sin(x * .55 + fbm2(x * .05, z * .05) * 6) * .18 * (o.ripple ?? 1);
  return (o.y ?? -6) + fbm2(x * .03, z * .03) * (o.hill ?? 5) + dunes + Math.pow(fbm2(x * .045 + 30, z * .045), 3) * (o.rockH ?? 9);
}

// ---------------- fronds (instanced, swaying in the current = flow-map stand-in) ----------------
function fronds(o = {}) {
  const g = new THREE.PlaneGeometry(o.w ?? .22, o.h ?? 3.2, 1, 14); g.translate(0, (o.h ?? 3.2) / 2, 0);
  const mat = new THREE.MeshStandardMaterial({ color: o.c ?? 0x4f5a2a, roughness: .7, side: THREE.DoubleSide, transparent: false });
  mat.onBeforeCompile = sh => { Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      { vec4 ip=instanceMatrix*vec4(0,0,0,1); float hh=position.y/${(o.h ?? 3.2).toFixed(2)};
        float ph=ip.x*.35+ip.z*.21; float k=hh*hh;
        transformed.x+=k*(.55*sin(uTime*1.3+ph)+.25*sin(uTime*2.7+ph*1.7));
        transformed.z+=k*(.35*cos(uTime*1.1+ph*1.3)); }`); };
  const n = o.n ?? 260; const im = new THREE.InstancedMesh(g, mat, n); const M = new THREE.Matrix4();
  for (let i = 0; i < n; i++) { const x = (o.cx ?? 0) + R(-(o.rx ?? 25), o.rx ?? 25), z = (o.cz ?? -12) + R(-(o.rz ?? 15), o.rz ?? 15);
    const s = R(.5, 1.4); M.compose(new THREE.Vector3(x, heightAt(x, z, o.bed) - .05, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(R(-.15, .15), R(0, 6.3), R(-.15, .15))), new THREE.Vector3(s, s * R(.6, 1.3), s));
    im.setMatrixAt(i, M); im.setColorAt(i, new THREE.Color(o.c ?? 0x4f5a2a).multiplyScalar(R(.6, 1.3))); }
  im.castShadow = true; scene.add(im); return im;
}

// ---------------- god rays (additive shafts) ----------------
function godRays(o = {}) {
  const grp = new THREE.Group();
  for (let i = 0; i < (o.n ?? 9); i++) {
    const g = new THREE.CylinderGeometry(R(.4, 1.4), R(3, 7), 70, 24, 1, true); g.translate(0, -35, 0);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      uniforms: Object.assign({ c: { value: new THREE.Color(o.c ?? 0x7fe6df) }, I: { value: (o.I ?? .2) * R(.5, 1.2) }, ph: { value: R(0, 50) } }, U),
      vertexShader: `varying vec2 vUv;varying vec3 vN,vV;void main(){vUv=uv;vec4 mv=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}`,
      fragmentShader: GL_NOISE + `uniform vec3 c;uniform float I,ph,uTime;varying vec2 vUv;varying vec3 vN,vV;
        void main(){float edge=pow(abs(dot(vN,vV)),1.5);float y=vUv.y;float a=smoothstep(0.,.55,y)*smoothstep(1.,.85,y);
         float st=fbm(vec2(vUv.x*14.+ph,uTime*.25+ph))*.8+.2; float fl=.75+.25*sin(uTime*1.7+ph);
         gl_FragColor=vec4(c*I*a*edge*st*fl,1.);}` }));
    m.position.set((o.cx ?? 0) + R(-(o.spread ?? 16), o.spread ?? 16), o.top ?? 22, (o.cz ?? -10) + R(-12, 8));
    m.rotation.set(R(-.12, .12) - SUN.z * .3, 0, R(-.12, .12) + SUN.x * .35); grp.add(m);
  }
  scene.add(grp); return grp;
}

// ---------------- marine snow / plankton (soft particles on a flow field) ----------------
function snow(o = {}) {
  const n = o.n ?? 2600, p = new Float32Array(n * 3), s = new Float32Array(n), ph = new Float32Array(n);
  for (let i = 0; i < n; i++) { p.set([R(-1, 1), R(-1, 1), R(-1, 1)], i * 3); s[i] = Math.pow(rnd(), 3) * (o.big ?? 1); ph[i] = R(0, 100); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aS', new THREE.BufferAttribute(s, 1)); g.setAttribute('aP', new THREE.BufferAttribute(ph, 1));
  const box = new THREE.Vector3(...(o.box ?? [26, 14, 30]));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: Object.assign({ box: { value: box }, cen: { value: new THREE.Vector3() }, col: { value: new THREE.Color(o.c ?? 0xcfe8e0) }, I: { value: o.I ?? .55 },
      flow: { value: new THREE.Vector3(...(o.flow ?? [.25, -.12, .08])) }, px: { value: H * P.scale }, glow: { value: o.glow ?? 0 } }, U),
    vertexShader: `attribute float aS,aP;uniform vec3 box,cen,flow;uniform float uTime,px;varying float vA,vS;
      void main(){vec3 q=position*box*.5;vec3 d=flow*uTime+vec3(sin(uTime*.4+aP)*.25,sin(uTime*.31+aP*1.3)*.2,cos(uTime*.37+aP)*.25);
       q+=d+vec3(sin(q.y*.3+uTime*.2)*.4,0.,cos(q.x*.25+uTime*.15)*.4);
       vec3 r=mod(q-cen+box*.5,box)-box*.5+cen;
       vec4 mv=modelViewMatrix*vec4(r,1.);float z=-mv.z;
       vS=aS;float sz=(.03+.16*aS)*px/z*1.3;gl_PointSize=clamp(sz,1.2,64.);
       vA=exp(-z*.055)*smoothstep(.3,2.5,z)*(.35+.65*fract(aP*7.3));gl_Position=projectionMatrix*mv;}`,
    fragmentShader: `uniform vec3 col;uniform float I,glow;varying float vA,vS;void main(){vec2 c=gl_PointCoord-.5;float r=length(c);
      float a=smoothstep(.5,.0,r);a*=a; gl_FragColor=vec4(col*I*vA*a*(1.+glow*vS*6.),1.);}` }));
  m.frustumCulled = false; scene.add(m); return m;
}

// ---------------- creatures ----------------
// body of revolution along +x (head at +x); prof: [[u, halfHeight, halfWidth], ...] u: 0 tail .. 1 snout
function lerpProf(prof, u) { for (let i = 1; i < prof.length; i++) if (u <= prof[i][0]) { const a = prof[i - 1], b = prof[i], t = (u - a[0]) / (b[0] - a[0] || 1);
  return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, (a[3] ?? 0) + ((b[3] ?? 0) - (a[3] ?? 0)) * t]; } return prof[prof.length - 1].slice(1); }
function bodyGeo(L, prof, nu = 90, nv = 28) {
  const pos = [], idx = [];
  for (let i = 0; i <= nu; i++) { const u = i / nu; const [hh, hw, dy] = lerpProf(prof, u);
    for (let j = 0; j <= nv; j++) { const a = j / nv * Math.PI * 2; const ca = Math.cos(a), sa = Math.sin(a);
      const e = 2.4; const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 2 / e), sy = Math.sign(sa) * Math.pow(Math.abs(sa), 2 / e);
      pos.push(u * L - L / 2, dy + sy * hh, sx * hw); } }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + nv + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function finGeo(pts, thick = .03, at = [0, 0, 0], rot = [0, 0, 0]) {
  const sh = new THREE.Shape(); sh.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
  const g = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: true, bevelThickness: thick * .6, bevelSize: thick * .6, bevelSegments: 1, curveSegments: 6 });
  g.translate(0, 0, -thick / 2); g.rotateX(rot[0]); g.rotateY(rot[1]); g.rotateZ(rot[2]); g.translate(...at); return g;
}
function withU(g, L) { g = g.index ? g.toNonIndexed() : g; const p = g.attributes.position; const u = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) u[i] = cl((p.getX(i) + L / 2) / L); g.setAttribute('aU', new THREE.BufferAttribute(u, 1)); g.deleteAttribute('uv'); return g; }
function creature(parts, L, o = {}) {
  const geos = parts.map(g => { g = g.index ? g.toNonIndexed() : g; if (g.attributes.uv) g.deleteAttribute('uv'); return g; });
  const g = withU(mergeGeometries(geos), L);
  const mat = patch(new THREE.MeshStandardMaterial({ color: o.c ?? 0x3e4a4c, roughness: o.rough ?? .38, metalness: 0 }), Object.assign({ swim: true, rim: .55 }, o));
  if (o.mottle !== false) { const prev = mat.onBeforeCompile; mat.onBeforeCompile = sh => { prev(sh); sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
     { float m=fbm(vWP.xz*2.2+vWP.y*1.7); float cs=smoothstep(-.2,.6,(vec4(normalize(vNormal),0.)*viewMatrix).y);
       diffuseColor.rgb*=mix(1.35,.72,cs)*(.9+.2*m); }`); }; }
  const m = new THREE.Mesh(g, mat); m.castShadow = true; return m;
}
const FISH = {
  // Dunkleosteus (recent reconstructions: short deep body behind a heavy armoured head; no teeth - bony blades)
  dunk(Lb = 4) {
    const prof = [[0, .02, .02], [.06, .1, .06], [.18, .28, .2], [.38, .55, .42], [.56, .66, .55], [.7, .7, .62], [.86, .62, .58, .02], [.96, .4, .42, -.05], [1, .15, .2, -.12]];
    const parts = [bodyGeo(Lb, prof),
      finGeo([[0, 0], [.35, .05], [-.05, .8], [-.3, .7]], .04, [-Lb * .5 + .12, .05, 0], [0, 0, 0]),                  // upper caudal lobe
      finGeo([[0, 0], [.3, -.05], [-.05, -.5], [-.25, -.42]], .04, [-Lb * .5 + .12, -.03, 0], [0, 0, 0]),              // lower lobe
      finGeo([[0, 0], [.55, 0], [-.05, .5]], .035, [Lb * .02, .6, 0], [0, 0, 0]),                                          // dorsal
      finGeo([[0, 0], [.6, 0], [-.2, -.55]], .03, [Lb * .2, -.45, .45], [.5, 0, -.2]),                                    // pectoral
      finGeo([[0, 0], [.6, 0], [-.2, -.55]], .03, [Lb * .2, -.45, -.45], [-.5, 0, -.2])];
    const body = creature(parts, Lb, { c: 0x2e3b3f, amp: .18, freq: .9, spd: 4.2 });
    // armour: head shield (plates), separate so it stays rigid; lower jaw hinged = gnathal blades
    const hg = bodyGeo(Lb * .36, [[0, .7, .62, .02], [.25, .74, .64, .02], [.5, .66, .58, -.02], [.75, .52, .48, -.08], [.9, .38, .38, -.14], [1, .14, .2, -.2]], 48, 32); hg.translate(Lb * .34, .08, 0);
    const plateMat = patch(new THREE.MeshStandardMaterial({ color: 0x9a927e, roughness: .62 }), { rim: .4, caust: 1.3 });
    const pm = plateMat.onBeforeCompile; plateMat.onBeforeCompile = sh => { pm(sh); sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      { vec2 q=vWP.xz*1.6+vWP.y; float ln=smoothstep(.04,.0,abs(fract(q.x*.9+fbm(q*1.5)*.6)-.5)-.44);
        float pit=fbm(vWP.xy*14.+vWP.z*9.); diffuseColor.rgb*=(.7+.45*pit)*(1.-.55*ln); }`); };
    const head = new THREE.Mesh(hg, plateMat); head.castShadow = true; head.scale.set(1.0, 1.12, 1.14);
    const jg = bodyGeo(Lb * .3, [[0, .18, .5], [.5, .22, .48], [.85, .16, .35], [1, .05, .12]], 30, 20);
    jg.translate(Lb * .15, -.2, 0);
    const jaw = new THREE.Mesh(jg, plateMat); jaw.castShadow = true;
    const pivot = new THREE.Group(); pivot.position.set(Lb * .22, -.22, 0); jaw.position.set(-Lb * .22 + Lb * .02, 0, 0); pivot.add(jaw);
    // bony blade edges (amber-able accent when emissive)
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0x8c836c, roughness: .5, emissive: 0xE0A84E, emissiveIntensity: 0 });
    const bl = new THREE.Mesh(new THREE.BoxGeometry(Lb * .15, .05, .42), bladeMat); bl.position.set(Lb * .15, .04, 0); jaw.add(bl);
    const ub = new THREE.Mesh(new THREE.BoxGeometry(Lb * .07, .05, .36), bladeMat); ub.position.set(Lb * .42, -.33, 0); head.add(ub);
    const grp = new THREE.Group(); grp.add(body, head, pivot);
    // eye (orbit in the armour): dark, small
    for (const s of [1, -1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(.07, 12, 8), new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: .2 })); e.position.set(Lb * .43, .26, s * .44); grp.add(e); }
    grp.userData = { body, jaw: pivot, blade: bladeMat, L: Lb }; return grp;
  },
  ichthy(L = 5) {
    const prof = [[0, .04, .03], [.1, .08, .06], [.25, .32, .26], [.45, .55, .45], [.6, .56, .45], [.74, .4, .34], [.8, .2, .18], [.9, .1, .1, -.02], [1, .03, .04, -.02]];
    const parts = [bodyGeo(L, prof),
      finGeo([[0, 0], [.3, .1], [-.25, 1.1], [-.5, 1.0]], .04, [-L * .5 + .1, 0, 0], [0, 0, -.25]),               // crescent tail: upper lobe
      finGeo([[0, 0], [.3, -.1], [-.4, -1.2], [-.6, -1.05]], .04, [-L * .5 + .1, -.02, 0], [0, 0, .25]),           // lower lobe (tail bend)
      finGeo([[0, 0], [.8, 0], [.1, .55]], .04, [-L * .02, .5, 0]),
      finGeo([[0, 0], [.35, 0], [-.6, -.5], [-.7, -.4]], .03, [L * .12, -.35, .4], [.6, 0, 0]),
      finGeo([[0, 0], [.35, 0], [-.6, -.5], [-.7, -.4]], .03, [L * .12, -.35, -.4], [-.6, 0, 0]),
      finGeo([[0, 0], [.25, 0], [-.35, -.3]], .03, [-L * .12, -.3, .3], [.6, 0, 0]),
      finGeo([[0, 0], [.25, 0], [-.35, -.3]], .03, [-L * .12, -.3, -.3], [-.6, 0, 0])];
    const body = creature(parts, L, { c: 0x37474c, amp: .22, freq: .8, spd: 4.5 });
    const grp = new THREE.Group(); grp.add(body);
    for (const s of [1, -1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(.12, 14, 10), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: .15 })); e.position.set(L * .28, .14, s * .27); grp.add(e); }
    grp.userData = { body, L }; return grp;
  },
  thalatto(L = 4) {  // long-bodied marine reptile, small head, long flattened tail, four limbs
    const prof = [[0, .02, .01], [.3, .14, .05], [.5, .2, .14], [.62, .26, .24], [.8, .24, .22], [.88, .13, .12], [.96, .11, .1], [1, .03, .04]];
    const parts = [bodyGeo(L, prof),
      finGeo([[0, 0], [.25, 0], [-.1, -.35]], .03, [L * .25, -.2, .22], [.7, 0, 0]), finGeo([[0, 0], [.25, 0], [-.1, -.35]], .03, [L * .25, -.2, -.22], [-.7, 0, 0]),
      finGeo([[0, 0], [.25, 0], [-.1, -.35]], .03, [L * .02, -.2, .2], [.7, 0, 0]), finGeo([[0, 0], [.25, 0], [-.1, -.35]], .03, [L * .02, -.2, -.2], [-.7, 0, 0])];
    const body = creature(parts, L, { c: 0x4a5348, amp: .45, freq: 1.4, spd: 7 });
    const grp = new THREE.Group(); grp.add(body); grp.userData = { body, L }; return grp;
  },
  basilo(L = 14) {  // serpentine early whale: long body, small flippers, tiny hind limbs, small flukes
    const prof = [[0, .06, .1], [.05, .12, .14], [.2, .38, .36], [.45, .55, .52], [.7, .55, .52], [.82, .45, .42], [.9, .3, .3], [.97, .16, .18, -.02], [1, .06, .08, -.02]];
    const parts = [bodyGeo(L, prof, 140, 28),
      finGeo([[0, 0], [.5, 0], [-.1, .02], [-.4, .7], [-.6, .6]], .05, [-L * .5 + .25, 0, 0], [Math.PI / 2, 0, 0]),
      finGeo([[0, 0], [.5, 0], [-.1, -.02], [-.4, -.7], [-.6, -.6]], .05, [-L * .5 + .25, 0, 0], [Math.PI / 2, 0, 0]),
      finGeo([[0, 0], [.55, 0], [-.3, -.6], [-.45, -.5]], .04, [L * .3, -.35, .45], [.6, 0, 0]), finGeo([[0, 0], [.55, 0], [-.3, -.6], [-.45, -.5]], .04, [L * .3, -.35, -.45], [-.6, 0, 0])];
    const body = creature(parts, L, { c: 0x3b4648, amp: .5, freq: 1.25, spd: 3.6, vert: true });
    const grp = new THREE.Group(); grp.add(body); grp.userData = { body, L }; return grp;
  },
  dorudon(L = 2.6) {  // calf: compact whale body, flippers, flukes (no dorsal fin shown)
    const prof = [[0, .04, .05], [.08, .1, .1], [.3, .32, .3], [.55, .42, .38], [.75, .38, .34], [.88, .22, .2], [.96, .1, .1, -.02], [1, .04, .05, -.02]];
    const parts = [bodyGeo(L, prof),
      finGeo([[0, 0], [.25, 0], [-.05, .02], [-.25, .4], [-.35, .32]], .03, [-L * .5 + .12, 0, 0], [Math.PI / 2, 0, 0]),
      finGeo([[0, 0], [.25, 0], [-.05, -.02], [-.25, -.4], [-.35, -.32]], .03, [-L * .5 + .12, 0, 0], [Math.PI / 2, 0, 0]),
      finGeo([[0, 0], [.35, 0], [-.2, -.35]], .03, [L * .2, -.22, .28], [.6, 0, 0]), finGeo([[0, 0], [.35, 0], [-.2, -.35]], .03, [L * .2, -.22, -.28], [-.6, 0, 0])];
    const body = creature(parts, L, { c: 0x56625f, amp: .14, freq: .8, spd: 5.5, vert: true });
    const grp = new THREE.Group(); grp.add(body); grp.userData = { body, L }; return grp;
  },
  diver() {  // faceless backlit diver silhouette for scale (~1.8 m with fins)
    const m = new THREE.MeshStandardMaterial({ color: 0x15191c, roughness: .6 }); patch(m, { rim: .5, caust: .6 });
    const g = new THREE.Group();
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(.2, .62, 6, 12), m); torso.rotation.z = Math.PI / 2; g.add(torso);
    const tank = new THREE.Mesh(new THREE.CapsuleGeometry(.09, .5, 6, 10), m); tank.rotation.z = Math.PI / 2; tank.position.set(0, .22, 0); g.add(tank);
    const head = new THREE.Mesh(new THREE.SphereGeometry(.13, 14, 10), m); head.position.set(.55, .06, 0); g.add(head);
    const legs = []; for (const s of [-1, 1]) { const lg = new THREE.Group(); const leg = new THREE.Mesh(new THREE.CapsuleGeometry(.08, .62, 4, 8), m); leg.rotation.z = Math.PI / 2; leg.position.x = -.38; lg.add(leg);
      const fin = new THREE.Mesh(new THREE.BoxGeometry(.42, .02, .2), m); fin.position.x = -.85; lg.add(fin); lg.position.set(-.4, -.02, s * .1); g.add(lg); legs.push(lg); }
    for (const s of [-1, 1]) { const arm = new THREE.Mesh(new THREE.CapsuleGeometry(.06, .5, 4, 8), m); arm.position.set(.35, -.12, s * .26); arm.rotation.set(0, 0, 1.3); g.add(arm); }
    g.traverse(o => { if (o.isMesh) o.castShadow = true; }); g.userData.legs = legs; return g;
  }
};
function swimUpdate(c, t, o = {}) { const u = c.userData.body.material.userData.u; if (o.amp != null) u.uAmp.value = o.amp; if (o.bend != null) u.uBend.value = o.bend; }

// ---------------- post: bloom + lens (half-strength barrel) + CA + grain + vignette ----------------
const composer = new EffectComposer(renderer);
composer.setPixelRatio(P.scale); composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(W * P.scale / 2, H * P.scale / 2), P.bloom ?? .55, .55, .82); composer.addPass(bloom);
composer.addPass(new OutputPass());
const lens = new ShaderPass({ uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, k: { value: P.lensK ?? .035 }, ca: { value: .012 }, gr: { value: P.grain ?? .045 },
  vig: { value: .42 }, res: { value: new THREE.Vector2(W, H) }, lift: { value: new THREE.Color(0x061624) } },
  vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform sampler2D tDiffuse;uniform float uTime,k,ca,gr,vig;uniform vec2 res;uniform vec3 lift;varying vec2 vUv;
   vec2 D(vec2 uv,float kk){vec2 c=uv-.5;float r2=dot(c,c);return .5+c*(1.+kk*r2)/(1.+kk*.3);}
   float h(vec2 p){p=fract(p*vec2(443.897,441.423));p+=dot(p,p.yx+19.19);return fract((p.x+p.y)*p.x);}
   void main(){vec3 c;c.r=texture2D(tDiffuse,D(vUv,k*(1.+ca*8.))).r;c.g=texture2D(tDiffuse,D(vUv,k)).g;c.b=texture2D(tDiffuse,D(vUv,k*(1.-ca*8.))).b;
    vec2 q=vUv-.5;c*=1.-vig*smoothstep(.25,.85,length(q*vec2(1.,.8))*1.25);
    c=c*(1.-lift*.9)+lift*.9*(1.-c)*.25; c=mix(vec3(dot(c,vec3(.299,.587,.114))),c,.92);
    c+=(h(vUv*res+fract(uTime*7.13)*91.)-.5)*gr; gl_FragColor=vec4(c,1.);}` });
composer.addPass(lens);

// ---------------- camera rig: path + diver bob ----------------
const rig = { from: new THREE.Vector3(0, 0, 12), to: new THREE.Vector3(0, 0, 10), look: new THREE.Vector3(), lookTo: null, bob: 1, shake: 0 };
function camAt(t) {
  if (rig.segs) { const g = rig.segs.find(g => t < g.t1) || rig.segs[rig.segs.length - 1];   // hard-cut camera segments (Shorts)
    const k = (g.ease || eio)(cl((t - g.t0) / (g.t1 - g.t0))); const p = g.from.clone().lerp(g.to, k); const b = g.bob ?? rig.bob;
    p.x += b * (.05 * Math.sin(t * .9) + .02 * Math.sin(t * 2.3)); p.y += b * (.07 * Math.sin(t * 1.25 + 1) + .025 * Math.sin(t * 3.1));
    if (rig.shake) { p.x += rig.shake * Math.sin(t * 41) * .5; p.y += rig.shake * Math.cos(t * 37); }
    camera.position.copy(p); const L = g.lookTo ? g.look.clone().lerp(g.lookTo, k) : g.look; camera.lookAt(L); camera.rotateZ(b * .012 * Math.sin(t * .7)); return; }
  const k = eio(t / P.dur); const p = rig.from.clone().lerp(rig.to, k);
  const b = rig.bob; p.x += b * (.05 * Math.sin(t * .9) + .02 * Math.sin(t * 2.3)); p.y += b * (.07 * Math.sin(t * 1.25 + 1) + .025 * Math.sin(t * 3.1));
  if (rig.shake) { p.x += rig.shake * Math.sin(t * 41) * .5; p.y += rig.shake * Math.cos(t * 37); }
  camera.position.copy(p);
  const L = rig.lookTo ? rig.look.clone().lerp(rig.lookTo, k) : rig.look; camera.lookAt(L);
  camera.rotateZ(b * .012 * Math.sin(t * .7));
}

// ---------------- UI (GSAP, seekable) ----------------
const ui = document.getElementById('ui');
const tl = gsap.timeline({ paused: true });
function el(cls, html, css = {}) { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; Object.assign(d.style, css); ui.appendChild(d); return d; }
function kicker(txt, t0 = .3) { const d = el('kick', txt); tl.fromTo(d, { opacity: 0, x: -30, clipPath: 'inset(0 100% 0 0 round 40px)' }, { opacity: 1, x: 0, clipPath: 'inset(0 0% 0 0 round 40px)', duration: .7, ease: 'power3.out' }, t0); return d; }
function label(txt, x, y, t0, o = {}) { const d = el('lab', txt, { left: x + 'px', top: y + 'px' });
  tl.fromTo(d, { opacity: 0, y: 12, filter: 'blur(6px)', letterSpacing: '.3em' }, { opacity: 1, y: 0, filter: 'blur(0px)', letterSpacing: '.08em', duration: .6, ease: 'power3.out' }, t0);
  if (o.out) tl.to(d, { opacity: 0, duration: .35 }, o.out); return d; }

// ---------------- shots ----------------
const S = {};
const upd = [];   // per-frame callbacks (t)
S.base = (o = {}) => { seabed(o.bed || {}); godRays(o.rays || {}); snow(o.snow || {}); if (o.fronds) fronds(Object.assign({ bed: o.bed || {} }, o.fronds)); };

// =====================================================================================================
// AI still -> procedural part model, GENERALISED roll-out (2026-12-24). Models from /workspace/work/ai3d/build_creature.py
// (side view: loft + fins/limbs, side projection texture; top view: height-field shell). Looks: real by default;
// x-ray via a global crossfade (setLook) or a spatial mask (plane wipe / torch cone / sphere lens) shared by all parts.
// Look-dev (3d_render_keywords.md): god rays, caustics, haze (exp fog), marine snow, silt clouds, seabed bounce light,
// fish-school world dressing, DOF (BokehPass), bloom, split-tone grade, grain, half-strength lens distortion.
// =====================================================================================================
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
const TXL = new THREE.TextureLoader();
const MODELS = '/w/work/ai3d/models/';

// ---------- look-dev additions ----------
const bounce = new THREE.DirectionalLight(0xb8a77e, P.bounceI ?? .38); bounce.position.set(-.2, -1, .3); scene.add(bounce);   // seabed bounce
let bokeh = null;
if (P.dof !== 0) { bokeh = new BokehPass(scene, camera, { focus: 6, aperture: P.dofA ?? .0006, maxblur: P.dofMax ?? .005 }); composer.insertPass(bokeh, 1);
  const r0 = bokeh.render.bind(bokeh);   // depth pass: skip particles and additive shafts/x-ray shells so they never fake a near depth
  bokeh.render = (...a) => { const hid = []; scene.traverse(o => { if (o.visible && (o.isPoints || o.isLine || (o.material && o.material.blending === THREE.AdditiveBlending))) { hid.push(o); o.visible = false; } });
    const vis = hid.map(o => o); r0(...a); vis.forEach(o => o.visible = true); }; }
const focusOn = v => { if (bokeh) bokeh.uniforms.focus.value = camera.position.distanceTo(v); };
// split-tone grade: teal shadows, faint warm highlights (applied in the existing lens pass)
lens.material.fragmentShader = lens.material.fragmentShader.replace('c+=(h(vUv*res', `{ float l=dot(c,vec3(.299,.587,.114)); c+=vec3(-.012,.01,.018)*(1.-smoothstep(.0,.35,l))+vec3(.018,.008,-.012)*smoothstep(.45,1.,l); }
    c+=(h(vUv*res`);
function silt(o = {}) {   // drifting silt clouds = soft volumetric murk billboards near the bed
  const n = o.n ?? 26, g = new THREE.BufferGeometry(), p = new Float32Array(n * 3), s = new Float32Array(n);
  for (let i = 0; i < n; i++) { p.set([(o.cx ?? 0) + R(-(o.rx ?? 14), o.rx ?? 14), (o.y ?? -4) + R(0, o.ry ?? 2.5), (o.cz ?? -4) + R(-(o.rz ?? 10), o.rz ?? 4)], i * 3); s[i] = R(0, 9); }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aS', new THREE.BufferAttribute(s, 1));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false,
    uniforms: Object.assign({ px: { value: H * P.scale }, col: { value: new THREE.Color(o.c ?? 0x5d7a74) }, A: { value: o.a ?? .2 }, sz: { value: o.size ?? 7 } }, U),
    vertexShader: `attribute float aS;uniform float px,uTime,sz;varying float vS,vA;void main(){vec3 q=position+vec3(sin(uTime*.11+aS)*.9+uTime*.18,sin(uTime*.07+aS*2.)*.25,cos(uTime*.09+aS)*.6);
      vec4 mv=modelViewMatrix*vec4(q,1.);vS=aS;vA=smoothstep(1.,6.,-mv.z)*exp(-(-mv.z)*.03);gl_PointSize=clamp(sz*px/-mv.z,4.,900.);gl_Position=projectionMatrix*mv;}`,
    fragmentShader: GL_NOISE + `uniform vec3 col;uniform float A,uTime;varying float vS,vA;void main(){vec2 c=gl_PointCoord-.5;float r=length(c);
      float n=fbm(c*3.+vS+uTime*.05);float a=smoothstep(.5,.05,r)*smoothstep(.25,.75,n);gl_FragColor=vec4(col,a*A*vA);}` }));
  m.frustumCulled = false; scene.add(m); return m;
}
function school(o = {}) {  // distant fish school (world dressing), fogged silhouettes milling on a torus path
  const N = o.n ?? 160; const fg = new THREE.ConeGeometry(.05, .26, 5); fg.rotateZ(-Math.PI / 2);
  const im = new THREE.InstancedMesh(fg, patch(new THREE.MeshStandardMaterial({ color: o.c ?? 0x8fa6a4, roughness: .35, metalness: .35 }), { rim: .5, caust: .4 }), N);
  const sd = []; for (let i = 0; i < N; i++) sd.push([R(0, 6.28), R(-1, 1), R(-1, 1), R(.8, 1.2)]); scene.add(im);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Vector3(...(o.at ?? [-8, 2, -16]));
  upd.push(t => { const sc = o.scatter ? cl((t - o.scatter) / 1.2) : 0;
    for (let i = 0; i < N; i++) { const s = sd[i]; const a = s[0] + t * .25 * s[3]; const r = (o.r ?? 2.2) + s[1] * .7;
      const p = new THREE.Vector3(c.x + Math.cos(a) * r, c.y + s[2] * .8 + Math.sin(a * 2) * .2, c.z + Math.sin(a) * r * .5);
      if (sc) p.add(new THREE.Vector3(s[1], s[2] + .3, Math.cos(s[0])).normalize().multiplyScalar(5 * Math.pow(sc, 1.3)));
      q.setFromEuler(new THREE.Euler(0, -a + (sc ? s[0] : 0), 0)); M.compose(p, q, new THREE.Vector3(1, 1, 1).multiplyScalar(o.s ?? 1)); im.setMatrixAt(i, M); }
    im.instanceMatrix.needsUpdate = true; });
  return im;
}
S.world = (o = {}) => { S.base(o); if (o.silt !== false) silt(o.silt || {}); if (o.school) school(o.school); };

// ---------- x-ray masks (shared uniforms per creature) ----------
const MASK_GL = `uniform int uMode; uniform vec3 uMA,uMB; uniform vec4 uMP; uniform float uG;
 float h12(vec2 p){p=fract(p*vec2(443.897,441.423));p+=dot(p,p.yx+19.19);return fract((p.x+p.y)*p.x);}
 float maskK(vec3 p){ if(uMode==1){ float s=dot(p,uMB)-uMP.x; return smoothstep(uMP.y,-uMP.y,s); }
   if(uMode==2){ float c=dot(normalize(p-uMA),normalize(uMB)); return smoothstep(uMP.x,uMP.y,c); }
   if(uMode==3){ float d=length(p-uMA); return smoothstep(uMP.x+uMP.y,uMP.x-uMP.y,d); } return 0.; }
 float maskEdge(vec3 p){ if(uMode==1){ float s=dot(p,uMB)-uMP.x; return exp(-pow(s/(uMP.y*.6+1e-4),2.)); }
   if(uMode==3){ float d=length(p-uMA)-uMP.x; return exp(-pow(d/(uMP.y*.6+1e-4),2.)); } return 0.; }`;
function maskUniforms() { return { uMode: { value: 0 }, uMA: { value: new THREE.Vector3() }, uMB: { value: new THREE.Vector3(1, 0, 0) }, uMP: { value: new THREE.Vector4(0, .1, 0, 0) }, uG: { value: 0 } }; }
const XRAY_VS2 = `attribute float aU; uniform float uTime,uAmp,uFreq,uSpd,uPh,uBend; varying vec3 vN,vV; varying vec3 vWP;
 void main(){ vec3 transformed=position; float tw=pow(clamp(1.0-aU,0.,1.),1.5); float ph=uFreq*aU*6.2831-uTime*uSpd+uPh;
  #ifdef SWIMY
  transformed.y+=uAmp*tw*sin(ph); transformed.z+=uBend*(1.0-aU)*(1.0-aU);
  #else
  transformed.z+=uAmp*tw*sin(ph)+uBend*(1.0-aU)*(1.0-aU);
  #endif
  vec4 mv=modelViewMatrix*vec4(transformed,1.); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz);
  vWP=(modelMatrix*vec4(transformed,1.)).xyz; gl_Position=projectionMatrix*mv; }`;
function xrayMat2(col, MU, o = {}) {
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: Object.assign({ c: { value: new THREE.Color(col) }, I: { value: o.I ?? .7 }, fill: { value: o.fill ?? .12 }, pw: { value: o.pw ?? 2.2 }, stripe: { value: o.stripe ?? 0 },
      uAmp: { value: 0 }, uFreq: { value: .9 }, uSpd: { value: 4.2 }, uPh: { value: 0 }, uBend: { value: 0 } }, U,
      { uMode: MU.uMode, uMA: MU.uMA, uMB: MU.uMB, uMP: MU.uMP, uG: { value: 0 } }),   // mask shared per creature, global k per material
    vertexShader: XRAY_VS2,
    fragmentShader: GL_NOISE + MASK_GL + `uniform vec3 c;uniform float I,fill,pw,uTime,stripe;varying vec3 vN,vV,vWP;
     void main(){ float k=max(uG,maskK(vWP)); if(k<.002) discard; float f=pow(1.-abs(dot(normalize(vN),normalize(vV))),pw); float s=.85+.15*sin(vWP.x*60.-uTime*3.);
      if(stripe>0.) s=.55+.45*smoothstep(.55,.95,sin((vWP.x+abs(vWP.y)*.6)*stripe));
      gl_FragColor=vec4(c*I*k*(f*1.6+fill)*s,1.); }` });
  if (o.vert) m.defines = { SWIMY: '' };
  return m;
}
const LABELS = { skin: 'Skin', skull_roof: 'Head shield', cheek_L: 'Cheek plate', cheek_R: 'Cheek plate', rostral: 'Snout plate', jaw_lower: 'Blade jaw',
  thor_dorsal: 'Thoracic armour', thor_lat_L: 'Thoracic plate', thor_lat_R: 'Thoracic plate', thor_ventral: 'Belly plates', skull: 'Skull',
  hind_leg_L: 'Tiny hind legs', hind_leg_R: 'Tiny hind legs', cephalon: 'Head shield', thorax: 'Thorax', pygidium: 'Tail shield' };
const DUNK_KINDS = { skin: 'skin', skull_roof: 'armour', cheek_L: 'armour', cheek_R: 'armour', rostral: 'armour', jaw_lower: 'armour', thor_dorsal: 'armour',
  thor_lat_L: 'armour', thor_lat_R: 'armour', thor_ventral: 'armour' };
const JCACHE = {};
async function loadAI3D(name, L, o = {}) {
  const url = name === 'dunk' ? '/w/work/ai3d/dunk_parts.json' : MODELS + name + '_parts.json';
  const J = JCACHE[url] || (JCACHE[url] = await (await fetch(url)).json());
  const base = url.replace(/[^/]+$/, '');
  const tex = await TXL.loadAsync(base + J.img); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const bump = await TXL.loadAsync(base + J.img.replace('_tex', '_bump'));
  const [SC, XC, YC, W0, H0] = J.aff; const top = J.view === 'top'; const vert = J.bend === 'vert';
  const uvOf = (x, y) => [(x / SC + XC) / W0, 1 - (YC - y / SC) / H0];
  const MU = maskUniforms(); const KINDS = J.kinds || DUNK_KINDS;
  const grp = new THREE.Group(); grp.scale.setScalar(L);
  const parts = {}; const xrs = [];
  const realMat = (kind) => { const m = new THREE.MeshStandardMaterial({ map: tex, bumpMap: bump, bumpScale: kind === 'armour' ? 1.4 : .8,
      roughness: kind === 'armour' ? .86 : .58, metalness: 0, side: THREE.DoubleSide }); m.color.setScalar(o.bright ?? 1.75);
    patch(m, { swim: !top, vert, amp: 0, freq: o.freq ?? .9, spd: o.spd ?? 4.2, rim: kind === 'armour' ? .22 : .32, caust: kind === 'armour' ? .55 : .7, cs: .55 });
    const prev = m.onBeforeCompile; m.onBeforeCompile = sh => { prev(sh); Object.assign(sh.uniforms, MU);
      sh.fragmentShader = sh.fragmentShader.replace('uniform float uTime,uCI', MASK_GL + '\n uniform float uTime,uCI')
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          { float mk=maskK(vWP); if(mk>0.002 && h12(gl_FragCoord.xy+fract(uTime*13.1)*vec2(31.7,17.3))<mk) discard; }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          if(!gl_FrontFacing) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80,.74,.64),.7);   // lighter inner faces (exploded view)`)
        .replace('#include <tonemapping_fragment>', `gl_FragColor.rgb+=vec3(.25,1.,.88)*maskEdge(vWP)*1.4;
          #include <tonemapping_fragment>`); };
    m.customProgramCacheKey = () => 'ai3d_' + kind + (vert ? 'v' : '') + (top ? 't' : '');
    return m; };
  const mats = { skin: realMat('skin'), armour: realMat('armour'), head: realMat('skin'), fin: realMat('skin') }; mats.fin.bumpScale = .6;
  const XCOL = { armour: [0xE8D9B0, .75, 1.5, .42], skin: [0x2EE6C5, .05, 2.2, .7], head: [0xE8D9B0, .35, 1.6, .55], fin: [0x2EE6C5, .05, 2.2, .7] };
  const setAU = (g, fixed) => { const p = g.attributes.position; const a = new Float32Array(p.count); for (let i = 0; i < p.count; i++) a[i] = fixed ?? cl(p.getX(i) + .5); g.setAttribute('aU', new THREE.BufferAttribute(a, 1)); };
  const hinge = J.hinge ? new THREE.Vector3(J.hinge[0], J.hinge[1], 0) : null;
  const boneM = xrayMat2(0xF2EDE4, MU, { fill: .3, pw: 1.4, I: 1, vert });
  const finBones = [];
  for (const p of J.parts) {
    let g, kind;
    if (p.type === 'mesh') {
      g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(p.nrm, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(p.uv, 2)); g.setIndex(p.idx); kind = KINDS[p.name] || 'skin';
    } else {
      const sh = new THREE.Shape(p.poly.map(q => new THREE.Vector2(q[0], q[1])));
      g = new THREE.ExtrudeGeometry(sh, { depth: p.th, bevelEnabled: true, bevelThickness: p.th * .5, bevelSize: p.th * .4, bevelSegments: 2, curveSegments: 4 });
      g.translate(0, 0, -p.th / 2);
      const pa = g.attributes.position, uv = new Float32Array(pa.count * 2);
      for (let i = 0; i < pa.count; i++) { const [u, v] = uvOf(pa.getX(i), pa.getY(i)); uv[i * 2] = u; uv[i * 2 + 1] = v; }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      // limb bones (x-ray): root = top band of the outline (below-body limbs), tip = farthest outline point
      let bones = null;
      const ys = p.poly.map(q => q[1]); const yTop = Math.max(...ys); const root = p.poly.filter(q => q[1] > yTop - (yTop - Math.min(...ys)) * .3);
      const rx = root.reduce((s, q) => s + q[0], 0) / root.length, ry = root.reduce((s, q) => s + q[1], 0) / root.length;
      if (p.limb) { const tip = p.poly.reduce((b, q) => ((q[0] - rx) ** 2 + (q[1] - ry) ** 2 > (b[0] - rx) ** 2 + (b[1] - ry) ** 2 ? q : b), p.poly[0]);
        const A = new THREE.Vector3(rx, ry - (yTop - ry) * .2, 0), B = new THREE.Vector3(tip[0], tip[1], 0), segs = [];
        const len = A.distanceTo(B), r = Math.max(.0015, len * .045);
        const nb = name === 'ichthy' ? 7 : 3;   // ichthyosaur flippers: many short phalanges (hyperphalangy)
        for (let k = 0; k < nb; k++) { const a0 = k / nb, a1 = (k + .82) / nb; const P0 = A.clone().lerp(B, .06 + a0 * .88), P1 = A.clone().lerp(B, .06 + a1 * .88);
          const cg = new THREE.CylinderGeometry(r * (1 - k * .06), r * (1 - k * .06), P0.distanceTo(P1), 6); cg.translate(0, P0.distanceTo(P1) / 2, 0);
          const dir = P1.clone().sub(P0).normalize(); cg.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)); cg.translate(P0.x, P0.y, 0); segs.push(cg); }
        bones = mergeGeometries(segs); }
      const tf = gg => { if (p.rotx) { gg.translate(-rx, -ry, 0); gg.rotateX(p.rotx); gg.translate(rx, ry, 0); } gg.translate(0, 0, p.z || 0); };
      tf(g); if (bones) { tf(bones); setAU(bones); }
      kind = 'fin'; p._bones = bones;
    }
    setAU(g, top ? 1 : undefined); g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mats[kind]); mesh.castShadow = true; mesh.receiveShadow = true;
    const holder = new THREE.Group(); holder.name = p.name;
    if (p.name === 'jaw_lower' && hinge) { holder.position.copy(hinge); mesh.position.copy(hinge).negate(); }
    holder.add(mesh); grp.add(holder);
    const xc = XCOL[kind]; const xr = new THREE.Mesh(g, xrayMat2(p.name === 'jaw_lower' && o.amberJaw ? 0xE0A84E : xc[0], MU, { fill: xc[1], pw: xc[2], I: xc[3], vert }));
    xr.renderOrder = 5; xr.position.copy(mesh.position); holder.add(xr); xrs.push(xr);
    if (p._bones) { const b = new THREE.Mesh(p._bones, boneM); b.renderOrder = 6; holder.add(b); finBones.push(b); }
    parts[p.name] = { holder, mesh, xr, kind, c: g.boundingSphere.center.clone() };
  }
  // procedural horizontal tail flukes (whales: the side still only shows them edge-on)
  if (J.fluke) { const F = J.fluke, s = F.span, ch = F.chord; const sh = new THREE.Shape();
    sh.moveTo(ch * .35, 0); sh.quadraticCurveTo(-ch * .2, s * .55, -ch * .55, s); sh.quadraticCurveTo(-ch * .25, s * .45, -ch * .6, .0);
    sh.quadraticCurveTo(-ch * .25, -s * .45, -ch * .55, -s); sh.quadraticCurveTo(-ch * .2, -s * .55, ch * .35, 0);
    const g = new THREE.ExtrudeGeometry(sh, { depth: .004, bevelEnabled: true, bevelThickness: .002, bevelSize: .002, bevelSegments: 1, curveSegments: 8 });
    g.translate(0, 0, -.002); g.rotateX(Math.PI / 2); g.translate(F.at[0], F.at[1], 0);
    const pa = g.attributes.position, uv = new Float32Array(pa.count * 2); for (let i = 0; i < pa.count; i++) { const [u, v] = uvOf(F.at[0] + .02, F.at[1]); uv[i * 2] = u; uv[i * 2 + 1] = v; }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); setAU(g); g.computeBoundingSphere();
    const holder = new THREE.Group(); holder.name = 'flukes'; const mesh = new THREE.Mesh(g, mats.fin); mesh.castShadow = true; holder.add(mesh);
    const xr = new THREE.Mesh(g, xrayMat2(0x2EE6C5, MU, { fill: .05, pw: 2.2, I: .7, vert })); holder.add(xr); xrs.push(xr); grp.add(holder);
    parts.flukes = { holder, mesh, xr, kind: 'fin', c: g.boundingSphere.center.clone() }; }
  // eyes (side models): bony/soft orbit ring + glossy eye
  if (J.eye && !top) for (const s of [1, -1]) {
    const h = new THREE.Group(); h.name = 'eye_' + (s > 0 ? 'L' : 'R'); h.position.set(J.eye[0], J.eye[1], s * J.eye[2]);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(J.eye[3] * 1.15, J.eye[3] * .3, 10, 32), patch(new THREE.MeshStandardMaterial({ color: name === 'dunk' || name === 'cocco' ? 0x8f8775 : 0x55605c, roughness: .6 }), { rim: .3 }));
    const ball = new THREE.Mesh(new THREE.SphereGeometry(J.eye[3] * .95, 20, 14), new THREE.MeshStandardMaterial({ color: 0x0a0b0b, roughness: .08 }));
    ball.scale.z = .55; h.add(ring, ball); grp.add(h); setAU(ring.geometry, cl(J.eye[0] + .5)); setAU(ball.geometry, cl(J.eye[0] + .5));
    parts[h.name] = { holder: h, mesh: ring, extra: [ball], xr: null, kind: 'armour', c: new THREE.Vector3() };
  }
  // internal anatomy (x-ray / exploded): spine + arches (fish) or vertebrae + ribs (reptiles, whales); organs where given (inferred)
  const sk = new THREE.Group(); sk.name = 'skeleton';
  if (J.spine) {
    const sp = new THREE.CatmullRomCurve3(J.spine.map(q => new THREE.Vector3(q[0], q[1], 0)).sort((a, b) => a.x - b.x));
    const hh = J.hh ?? .12;
    if ((J.skel ?? 'fish') === 'fish') {
      sk.add(new THREE.Mesh(new THREE.TubeGeometry(sp, 120, .0075, 8), boneM));
      for (let i = 0; i < 46; i++) { const t = .04 + i / 46 * .9; const p = sp.getPoint(t); const tg = sp.getTangent(t);
        for (const dir of [1, -1]) { if (dir < 0 && t > .62) continue; const len = (dir > 0 ? .045 : .035) * (1 - Math.abs(t - .55) * .8) * (hh / .12);
          const a = new THREE.Mesh(new THREE.CylinderGeometry(.0018, .0028, len, 5), boneM);
          a.position.copy(p).add(new THREE.Vector3(-.012, dir * len / 2, 0)); a.rotation.z = Math.atan2(tg.y, tg.x) + (dir > 0 ? .5 : -.5); sk.add(a); } }
    } else {
      const nV = J.skel === 'whale' ? 64 : 72; const vg = []; const rg = [];
      for (let i = 0; i < nV; i++) { const t = .01 + i / nV * .97; const p = sp.getPoint(t); const r = .0055 * (hh / .1) * (.55 + .45 * Math.sin(Math.PI * Math.min(1, t * 1.25)));
        const g = new THREE.CylinderGeometry(r, r, r * 1.5, 8); g.rotateZ(Math.PI / 2); const tg = sp.getTangent(t); g.rotateZ(Math.atan2(tg.y, tg.x)); g.translate(p.x, p.y, 0); vg.push(g);
        const ns = new THREE.CylinderGeometry(r * .25, r * .35, r * 2.6, 4); ns.translate(p.x - r * .4, p.y + r * 1.8, 0); vg.push(ns);
        if (J.ribs && p.x > J.ribs[0] && p.x < J.ribs[1]) { const f = Math.sin(Math.PI * (p.x - J.ribs[0]) / (J.ribs[1] - J.ribs[0]));
          for (const s of [1, -1]) { const ry = hh * .5 * (.6 + .4 * f), rz = hh * .62 * (.6 + .4 * f);
            const pts = []; for (let a = 0; a <= 16; a++) { const u = a / 16 * .85; pts.push(new THREE.Vector3(p.x - .012 * u, p.y - ry * (1 - Math.cos(Math.PI * u)), s * rz * Math.sin(Math.PI * u))); }
            rg.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, r * .28, 4)); } } }
      const vm = new THREE.Mesh(mergeGeometries(vg), boneM); sk.add(vm); if (rg.length) sk.add(new THREE.Mesh(mergeGeometries(rg), boneM));
    }
    sk.traverse(m => { if (m.geometry) setAU(m.geometry); });
    grp.add(sk); parts.skeleton = { holder: sk, xr: null, kind: 'inner', c: new THREE.Vector3(0, J.spine[20][1], 0), xrs: sk.children.concat(finBones) };
    if (name === 'dunk' || name === 'cocco') {   // myomere muscle shell (inferred) - exploded/x-ray layer
      const sg = parts.skin.mesh.geometry.clone(); { const pa = sg.attributes.position; for (let i = 0; i < pa.count; i++) { const x = pa.getX(i);
          const cy = sp.getPoint(cl((x - sp.points[0].x) / (sp.points[sp.points.length - 1].x - sp.points[0].x))).y; pa.setY(i, cy + (pa.getY(i) - cy) * .86); pa.setZ(i, pa.getZ(i) * .84); } sg.computeVertexNormals(); }
      const mus = new THREE.Mesh(sg, xrayMat2(0xff7a5c, MU, { fill: .16, pw: 1.8, I: 1, stripe: 90 })); const mh = new THREE.Group(); mh.name = 'muscle'; mh.add(mus); grp.add(mh);
      parts.muscle = { holder: mh, xr: mus, kind: 'inner', c: new THREE.Vector3(-.05, J.spine[15][1], 0) };
    }
  } else if (finBones.length) parts.skeleton = { holder: new THREE.Group(), kind: 'inner', xrs: finBones };
  if (J.organs && Object.keys(J.organs).length) { const org = new THREE.Group(); org.name = 'organs';
    const ocol = { liver: 0xc0583e, stomach: 0xd9a36a, heart: 0xff4d5e, gills: 0x2b7f92 };
    for (const [k, v] of Object.entries(J.organs)) { const e = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), xrayMat2(ocol[k] ?? 0xd9a36a, MU, { fill: { liver: .35, stomach: .3, heart: .3, gills: .04 }[k] ?? .3, pw: k === 'gills' ? 3.5 : 1.3, I: 1 }));
      e.position.set(v[0], v[1], v[2]); e.scale.set(v[3], v[4], v[5]); e.name = k; setAU(e.geometry, cl(v[0] + .5)); org.add(e); }
    grp.add(org); const k0 = Object.keys(J.organs)[0]; parts.organs = { holder: org, kind: 'inner', c: new THREE.Vector3(J.organs[k0][0], J.organs[k0][1], 0), xrs: org.children }; }
  grp.userData = { parts, J, L, mats, MU, xrs, jaw: grp.getObjectByName('jaw_lower'), name, top };
  setLook(grp, 0); return grp;
}
// look: k 0 = realistic, 1 = x-ray (global crossfade); inner = internals glow; keepArmour = plates stay real (exploded view)
function setLook(c, k, inner = k, keepArmour = false) {
  const D = c.userData, P_ = D.parts; D.MU.uG.value = 0;
  for (const [n, p] of Object.entries(P_)) {
    if (p.kind === 'inner') { (p.xrs || [p.xr]).forEach(m => { if (!m) return; m.material.uniforms.uG.value = inner; m.visible = inner > .01 || D.MU.uMode.value > 0; }); continue; }
    const kk = keepArmour && p.kind === 'armour' ? 0 : k; const real = 1 - kk;
    [p.mesh, ...(p.extra || [])].forEach(m => { m.material.opacity = real; m.material.transparent = real < .999; m.visible = real > .01; m.material.depthWrite = real > .6; });
    if (p.xr) { p.xr.material.uniforms.uG.value = kk; p.xr.visible = kk > .01 || D.MU.uMode.value > 0; }
  }
  // shared materials: opacity is per material, so armour/skin share state per kind (fine: whole-kind crossfades)
}
// spatial mask: mode 'plane' (A unused, B = normal, off, soft), 'cone' (A apex, B dir, cosOuter, cosInner), 'sphere' (A centre, r, soft)
function setMask(c, mode, a = {}) { const MU = c.userData.MU; MU.uMode.value = { none: 0, plane: 1, cone: 2, sphere: 3 }[mode];
  if (a.A) MU.uMA.value.copy(a.A); if (a.B) MU.uMB.value.copy(a.B).normalize(); MU.uMP.value.set(a.p0 ?? 0, a.p1 ?? .1, 0, 0);
  for (const p of Object.values(c.userData.parts)) { if (p.xr) p.xr.visible = true; (p.xrs || []).forEach(m => m && (m.visible = true)); } }
function swimAI(c, t, o = {}) { const amp = (o.amp ?? .18) / c.userData.L, bend = (o.bend ?? 0) / c.userData.L;
  c.traverse(m => { const u = m.material?.userData?.u; if (u) { u.uAmp.value = amp; u.uBend.value = bend; if (o.spd) u.uSpd.value = o.spd; }
    if (m.material?.uniforms?.uAmp) { m.material.uniforms.uAmp.value = amp; m.material.uniforms.uBend.value = bend; if (o.spd) m.material.uniforms.uSpd.value = o.spd; } }); }
const wpos = (c, lx, ly, lz = 0) => c.localToWorld(new THREE.Vector3(lx, ly, lz));
const mouthTip = c => { const m = c.userData.J.mouth; const q = m[m.length - 1]; return [q[0] - .01, q[1]]; };

// ---------- labels: SVG leader line + pill text, projected AFTER camera.updateMatrixWorld() (fixes the ocean.js label bug) ----------
let svg = null;
function tag(txt, getW, t0, t1, at, o = {}) {
  if (!svg) { svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('width', W); svg.setAttribute('height', H); Object.assign(svg.style, { position: 'absolute', left: 0, top: 0 }); ui.appendChild(svg); }
  const d = el('lab', txt, { fontSize: (o.fs ?? 38) + 'px', opacity: 0, padding: '8px 18px', borderRadius: '30px', background: 'rgba(8,20,36,.62)' });
  const ln = document.createElementNS('http://www.w3.org/2000/svg', 'line'); ln.setAttribute('stroke', '#F2EDE4'); ln.setAttribute('stroke-width', '2.5'); svg.appendChild(ln);
  const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); dot.setAttribute('r', 6); dot.setAttribute('fill', o.dotC ?? '#2EE6C5'); svg.appendChild(dot);
  const g = { d, ln, dot };
  upd.push(t => { const a = cl((t - t0) / .4) * (1 - cl((t - t1) / .35)); camera.updateMatrixWorld(); const s = getW(t).project(camera);
    const sx = (s.x * .5 + .5) * W, sy = (-s.y * .5 + .5) * H; const [lx, ly] = typeof at === 'function' ? at(t) : at;
    d.style.left = lx + 'px'; d.style.top = ly + 'px'; d.style.opacity = a; d.style.transform = `translateY(${(1 - ease((t - t0) / .4)) * 10}px)`;
    const wdt = d.offsetWidth || 300; const right = lx + wdt / 2 < sx; const ax = right ? lx + wdt + 8 : lx - 8, ay = ly + 32; const k2 = ease((t - t0 - .1) / .4);
    ln.setAttribute('x1', sx); ln.setAttribute('y1', sy); ln.setAttribute('x2', sx + (ax - sx) * k2); ln.setAttribute('y2', sy + (ay - sy) * k2); ln.setAttribute('opacity', a * .9);
    dot.setAttribute('cx', sx); dot.setAttribute('cy', sy); dot.setAttribute('opacity', a); });
  return g;
}
// angle guard (dbg): how far the camera is from the view the model was built from (side: +-z axis, top: +y)
const GUARD = [];
function guard(c, label) { GUARD.push({ c, label, max: 0 }); }
function guardCheck() { camera.updateMatrixWorld(); for (const g of GUARD) { g.c.updateMatrixWorld(true);
  const to = camera.position.clone().sub(g.c.getWorldPosition(new THREE.Vector3())).normalize();
  const ax = new THREE.Vector3(...(g.c.userData.top ? [0, 1, 0] : [0, 0, 1])).transformDirection(g.c.matrixWorld);
  const ang = Math.acos(Math.min(1, Math.abs(to.dot(ax)))) * 180 / Math.PI; g.max = Math.max(g.max, ang); } }

// ========================= SHOTS =========================
// ---- HOOK v4s001: Dunkleosteus emerges in the diver's torch beam; real -> x-ray INSIDE the beam (cone mask), blade jaws glow amber
S.v4s001 = async () => {
  const D_ = P.dur, f = x => x * D_ / 4.592;   // choreography authored at 4.592 s, scaled to the hook timing
  scene.fog.density = .085; scene.fog.color.set(0x020a12); scene.background.set(0x020a12); sunL.intensity = .25; bounce.intensity = .08;
  scene.children.filter(o => o.isHemisphereLight).forEach(h => h.intensity = .18);
  S.base({ bed: { y: -6.5, rocks: 4, hill: 1.5, rockH: 2, caust: .15 }, rays: { I: .05, n: 5 }, snow: { n: 3400, I: .75 } });
  silt({ a: .12, y: -6, c: 0x2f4a48 });
  const d = await loadAI3D('dunk', 4.8, { amberJaw: true, bright: 1.9 }); scene.add(d); guard(d, 'dunk');
  const torchP = new THREE.Vector3(-1.6, .9, 6.2);
  const spot = new THREE.SpotLight(0xdff6ff, 0, 40, .26, .55, 1.2); spot.position.copy(torchP); scene.add(spot, spot.target);
  // visible beam: additive cone with drifting particulate
  const bg = new THREE.ConeGeometry(Math.tan(.26) * 18, 18, 48, 1, true); bg.translate(0, -9, 0); bg.rotateX(-Math.PI / 2);
  const beam = new THREE.Mesh(bg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: Object.assign({ I: { value: 0 }, col: { value: new THREE.Color(0xcfeff0) } }, U),
    vertexShader: `varying vec3 vP,vN,vV;void main(){vP=position;vec4 mv=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}`,
    fragmentShader: GL_NOISE + `uniform float I,uTime;uniform vec3 col;varying vec3 vP,vN,vV;void main(){float z=vP.z/18.;float e=pow(abs(dot(vN,vV)),1.2);
      float n=.6+.4*fbm(vec2(vP.x*1.3+uTime*.3,vP.z*.4-uTime*.2));gl_FragColor=vec4(col*I*e*n*exp(-z*2.6)*smoothstep(0.,.04,z),1.);}` }));
  beam.position.copy(torchP); scene.add(beam);
  rig.from.set(-2.6, .5, 8.2); rig.to.set(-1.2, .35, 7.0); rig.look.set(.6, -.1, -1.5); rig.lookTo = new THREE.Vector3(1.0, -.2, -1.2); rig.bob = .9;
  const aim = new THREE.Vector3();
  upd.push(t => {
    // fish: emerges from the dark (right, far) swimming left across and toward the beam, ~25 deg off side
    const k = eio(t / f(3.2)); d.position.set(4.2 - 3.6 * k, -.2 + .1 * Math.sin(t * .9), -4.2 + 2.6 * k); d.rotation.y = Math.PI + .38 - .12 * k; d.rotation.z = .03 * Math.sin(t * .7);
    swimAI(d, t, { amp: .22, bend: .1 * Math.sin(t * .8) });
    const jo = ease((t - f(1.9)) / f(.35)) * (1 - ease((t - f(3.3)) / f(.5))); d.userData.jaw.rotation.z = -.03 - .42 * jo;
    // torch sweeps onto the head
    const head = wpos(d, .32, .02); aim.copy(head).add(new THREE.Vector3(.6 * (1 - ease(t / f(1.2))), .3 * (1 - ease(t / f(1.2))), 0));
    spot.target.position.copy(aim); spot.intensity = 55 * ease(t / f(.5)) * (1 + .05 * Math.sin(t * 23));
    beam.lookAt(aim); beam.material.uniforms.I.value = .23 * ease(t / f(.5));
    // x-ray inside the beam from ~1.2 s: cone mask follows the torch
    const xk = ease((t - f(1.15)) / f(.45));
    setMask(d, 'cone', { A: torchP, B: aim.clone().sub(torchP), p0: Math.cos(.26 * (.15 + .85 * xk)), p1: Math.cos(.26 * (.15 + .85 * xk) * .55) });
    if (xk < .01) d.userData.MU.uMode.value = 0;
    beam.material.uniforms.col.value.setRGB(.81 - .5 * xk, .94, .94 - .1 * xk);
    focusOn(head);
  });
  if (P.lab) tag('Blade jaws · <span class="amb">no teeth</span>', t => wpos(d, ...mouthTip(d), 0), f(1.9), 99, [1180, 760]);
};

// ---- v4s092: Silurian trilobite (TOP-view model) on the bed; four bite dents on the tail shield light amber 1-2-3-4; spacing lines
S.v4s092 = async () => {
  S.world({ bed: { y: -1.2, rocks: 2, hill: .5, rockH: .6, ripple: .5, caust: .65 }, rays: { I: .16, cz: -2, spread: 7 }, snow: { n: 2000, box: [10, 6, 12] }, silt: { y: -1.2, ry: .8, rx: 6, rz: 5, cz: -3, a: .14, size: 4 } });
  const tr = await loadAI3D('trilo', 3.4, { bright: 1.7 }); scene.add(tr); guard(tr, 'trilo');
  tr.position.set(0, heightAt(0, 0, { y: -1.2, hill: .5, rockH: .6, ripple: .5 }) - .02, 0); tr.rotation.y = .25;
  const J = tr.userData.J; const dents = [], dm = [];
  for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(.012, 16, 10), new THREE.MeshStandardMaterial({ color: 0x2a2418, emissive: 0xE0A84E, emissiveIntensity: 0, toneMapped: false }));
    const p = J.dents[i]; m.position.set(p[0], p[1] - .002, p[2]); m.scale.set(1, .45, 1); tr.add(m); dents.push(m); dm.push(m.material); }
  const lines = []; for (let i = 0; i < 3; i++) { const g = new THREE.BufferGeometry().setFromPoints([dents[i].position.clone().add(new THREE.Vector3(0, .01, 0)), dents[i + 1].position.clone().add(new THREE.Vector3(0, .01, 0))]);
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xE0A84E, transparent: true, opacity: 0, toneMapped: false })); tr.add(l); lines.push(l); }
  // camera stays within ~35 deg of straight down (model built from the top view)
  rig.from.set(1.3, 3.5, 2.1); rig.to.set(-.5, 3.1, 1.8); rig.look.set(-.25, tr.position.y, .05); rig.lookTo = new THREE.Vector3(-.75, tr.position.y, .1); rig.bob = .35;
  upd.push(t => { tr.rotation.y = .25 + t * .05;
    dm.forEach((m, i) => { const k = cl((t - 1.4 - i * .3) / .25); m.emissiveIntensity = 3.2 * k * (1 + .2 * Math.sin(t * 6 + i)); });
    lines.forEach((l, i) => { l.material.opacity = cl((t - 2.8 - i * .25) / .25); }); focusOn(tr.position); });
  kicker('Reconstruction', .3);
  tag('Four bite marks', () => dents[1].getWorldPosition(new THREE.Vector3()), 1.6, 99, [170, 800]);
  tag('Spacing = claw tips', () => dents[3].getWorldPosition(new THREE.Vector3()), 2.9, 99, [170, 900], { dotC: '#E0A84E' });
};

// ---- v4s109: Dunkleosteus + Coccosteus prey; SCAN-PLANE wipe real -> x-ray head to tail; blade jaws drop open in ~20 ms; suction
S.v4s109 = async () => {
  S.world({ bed: { y: -5.5, rocks: 6, hill: 1.6, rockH: 2.5 }, rays: { I: .12, cz: -6 }, snow: { n: 2400 }, silt: { y: -5.4, a: .16 }, school: { at: [-9, 1.5, -18], n: 120 } });
  const big = await loadAI3D('dunk', 4.6, { amberJaw: true }); scene.add(big); guard(big, 'dunk');
  const sm = await loadAI3D('cocco', 1.5); scene.add(sm); guard(sm, 'cocco');
  big.position.set(-1.7, -.6, -1.2); big.rotation.y = -.28; sm.position.set(2.5, -.35, -1.6); sm.rotation.y = Math.PI - .3;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(.75, .022, 8, 96, .001), new THREE.MeshBasicMaterial({ color: 0xE0A84E, toneMapped: false, transparent: true })); ring.material.color.multiplyScalar(2.2); scene.add(ring);
  const N = 300, pp = new Float32Array(N * 3), seeds = []; for (let i = 0; i < N; i++) seeds.push([R(.4, 3.2), R(-1, 1), R(-1.2, 1.2), R(0, 1)]);
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3));
  const pts = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xcfeae4, size: .035, transparent: true, opacity: .85, depthWrite: false })); pts.frustumCulled = false; scene.add(pts);
  rig.from.set(-.4, .25, 6.6); rig.to.set(.5, .1, 6.0); rig.look.set(.4, -.55, -1.3); rig.bob = .6;
  const cnt = el('big', '0 <span class="amb">ms</span>', { left: '1260px', top: '190px', fontSize: '110px', fontVariantNumeric: 'tabular-nums', opacity: 0 });
  tl.fromTo(cnt, { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: .4 }, 1.15);
  upd.push(t => {
    big.position.x = -1.7 + t * .14; big.updateMatrixWorld(true);
    swimAI(big, t, { amp: .16 * (1 - ease((t - 1.2) / .3)) + .05, bend: .05 * Math.sin(t) });
    swimAI(sm, t, { amp: t > 1.5 ? .1 : .05, spd: 6 });
    // scan plane: along the fish axis, from the snout (local +x) to the tail
    const ax = new THREE.Vector3(1, 0, 0).transformDirection(big.matrixWorld); const k = eio((t - .25) / .9);
    const sn = wpos(big, .5, 0), tl_ = wpos(big, -.5, 0); const off = sn.dot(ax) + .2 - (sn.dot(ax) - tl_.dot(ax) + .4) * k;
    setMask(big, 'plane', { B: ax.clone().negate(), p0: -off, p1: .12 });
    // jaw drops open ~20 ms equivalent (fast) at 1.4 s, blades amber; ring + counter
    const open = ease((t - 1.4) / .3); big.userData.jaw.rotation.z = -.02 - .5 * open * (1 - ease((t - 3.4) / .4));
    const mt = wpos(big, ...mouthTip(big)); ring.position.copy(mt); ring.lookAt(camera.position);
    const rk = cl((t - 1.4) / .6); ring.geometry.dispose(); ring.geometry = new THREE.TorusGeometry(.75, .022, 8, 96, Math.max(.001, Math.PI * 2 * rk)); ring.material.opacity = 1 - cl((t - 3.2) / .4);
    cnt.innerHTML = `${Math.round(20 * rk)} <span class="amb">ms</span>`;
    sm.position.x = 2.5 - .35 * ease(t / 1.2) - (t > 2.6 ? .55 * ease((t - 2.6) / 1.2) : 0); sm.rotation.z = t > 2.6 ? .1 * Math.sin(t * 9) : 0;
    for (let i = 0; i < N; i++) { const s = seeds[i]; const kk = Math.pow(cl((t - 2.5 - s[3] * .4) / .9), 2);
      const p0 = new THREE.Vector3(mt.x + s[0], mt.y + s[1], mt.z + s[2]); const p = p0.lerp(mt, kk * .97); p.x += .04 * Math.sin(t * 2 + i); pp.set([p.x, p.y, p.z], i * 3); }
    pg.attributes.position.needsUpdate = true; focusOn(wpos(big, .3, 0)); });
  kicker('Biomechanics · estimate', .3);
};

// ---- v4s117 + v4s118: ONE exploded-anatomy beat split across two consecutive shots (8.08 s total, each shot 4.04 s)
function explodeShot(part) {
  return async () => {
    const DA = P.durA ?? 4.039, T0 = part === 'B' ? DA : 0;
    S.world({ bed: { y: -6.2, rocks: 2, hill: 1.2, rockH: 1.5 }, rays: { I: .14, cz: -4 }, snow: { n: 2200 }, silt: { y: -6, a: .12 } });
    const d = await loadAI3D('dunk', 4.4, { amberJaw: true }); scene.add(d); guard(d, 'dunk'); d.position.set(0, -.3, -1.5);
    const P_ = d.userData.parts, J = d.userData.J;
    // separation offsets (model units, 1 = body length): mostly vertical, very little sideways spread
    const EX = { skin: [0, .2, 0], fin_dorsal: [0, .26, 0], fin_caudal: [-.06, .12, 0], fin_anal: [0, -.1, 0],
      fin_pectoral_L: [0, -.1, .05], fin_pectoral_R: [0, -.1, -.05], fin_pelvic_L: [0, -.12, .04], fin_pelvic_R: [0, -.12, -.04],
      muscle: [0, .09, 0], skeleton: [0, 0, 0], organs: [0, -.17, 0],
      skull_roof: [.05, .2, 0], cheek_L: [.04, .03, .06], cheek_R: [.04, .03, -.06], rostral: [.13, .07, 0], jaw_lower: [.09, -.17, 0],
      thor_dorsal: [-.01, .16, 0], thor_lat_L: [-.01, -.01, .07], thor_lat_R: [-.01, -.01, -.07], thor_ventral: [0, -.2, 0], eye_L: [.03, .05, .1], eye_R: [.03, .05, -.1] };
    const ORDER = { skull_roof: 0, rostral: 0, jaw_lower: 0, cheek_L: 0, cheek_R: 0, eye_L: 0, eye_R: 0, thor_dorsal: .5, thor_lat_L: .5, thor_lat_R: .5, thor_ventral: .5,
      skin: 1, fin_dorsal: 1, fin_caudal: 1, fin_anal: 1, fin_pectoral_L: 1, fin_pectoral_R: 1, fin_pelvic_L: 1, fin_pelvic_R: 1, muscle: 1.5, organs: 2 };
    if (part === 'A') { rig.from.set(1.9, .55, 6.9); rig.to.set(.9, .75, 6.4); rig.look.set(-.1, -.3, -1.5); rig.lookTo = new THREE.Vector3(.1, -.2, -1.5); }
    else { rig.from.set(-1.5, .9, 6.0); rig.to.set(-.9, .8, 5.6); rig.look.set(.25, -.15, -1.5); rig.lookTo = new THREE.Vector3(.15, -.2, -1.5); }
    rig.bob = .45;
    const sepK = (T, st) => eio((T - 1.5 - st * .32) / 2.2) * (1 - eio((T - 6.55) / 1.25));
    upd.push(t => { const T = t + T0;
      d.rotation.y = -.3 + T * .035; d.position.y = -.3 + .035 * Math.sin(T * 1.1);
      const xk = ease((T - .7) / .8) * (1 - ease((T - 7.45) / .55)); setLook(d, xk, xk, true);
      swimAI(d, T, { amp: .14 * (1 - eio((T - .5) / 1.4)) + .14 * eio((T - 7.2) / .8), bend: 0 });
      for (const [n, p] of Object.entries(P_)) { const v = EX[n] || [0, 0, 0]; const k = sepK(T, ORDER[n] ?? 1.2);
        p.holder.position.set(v[0] * k, v[1] * k, v[2] * k); if (n === 'jaw_lower') p.holder.position.add(new THREE.Vector3(J.hinge[0], J.hinge[1], 0)); }
      d.updateMatrixWorld(true); focusOn(wpos(d, .15, 0)); });
    const C = (n, dx = 0, dy = 0) => () => { const h = P_[n].holder; return new THREE.Box3().setFromObject(h).getCenter(new THREE.Vector3()).add(new THREE.Vector3(dx, dy, 0)); };
    const out = part === 'A' ? 99 : 2.45;   // B: labels fade before the reassembly
    if (part === 'A') {
      tag('Head shield', C('skull_roof'), 2.3, out, [1290, 190]);
      tag('Blade jaw · <span class="amb">no teeth</span>', C('jaw_lower'), 2.8, out, [1180, 850], { dotC: '#E0A84E' });
      tag('Thoracic armour', C('thor_dorsal'), 3.3, out, [610, 160]);
      kicker('Reconstruction · anatomy', .3);
    } else {
      tag('Head shield', C('skull_roof'), .05, out, [1250, 170]);
      tag('Blade jaw · <span class="amb">no teeth</span>', C('jaw_lower'), .1, out, [1120, 860], { dotC: '#E0A84E' });
      tag('Thoracic armour', C('thor_dorsal'), .15, out, [560, 140]);
      tag('Notochord', () => wpos(d, -.22, J.spine[14][1]), .35, out, [110, 560]);
      tag('Muscle blocks', () => C('muscle')().add(new THREE.Vector3(-.5, .1, 0)), .6, out, [110, 330]);
    }
  };
}
S.v4s117 = explodeShot('A'); S.v4s118 = explodeShot('B');

// ---- v4s121: Dunkleosteus swings in and closes its blades on the prey's neck joint; sediment puff; 1% shake (real look)
S.v4s121 = async () => {
  S.world({ bed: { y: -5.2, rocks: 7, hill: 1.2, rockH: 3 }, rays: { I: .2 }, snow: { n: 2000 }, silt: { y: -5, a: .15 } });
  const big = await loadAI3D('dunk', 4.6); scene.add(big); guard(big, 'dunk');
  const sm = await loadAI3D('cocco', 1.5); scene.add(sm); guard(sm, 'cocco');
  const N = 900, pp = new Float32Array(N * 3), sd = []; for (let i = 0; i < N; i++) sd.push([R(-1, 1), R(0, 1), R(-1, 1), R(.3, 1)]);
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3));
  const puff = new THREE.Points(pg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { a: { value: 0 }, px: { value: H * P.scale } },
    vertexShader: `uniform float px;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=clamp(.45*px/-mv.z,2.,90.);gl_Position=projectionMatrix*mv;}`,
    fragmentShader: `uniform float a;void main(){float r=length(gl_PointCoord-.5);gl_FragColor=vec4(vec3(.48,.5,.44),a*smoothstep(.5,0.,r)*.18);}` }));
  puff.frustumCulled = false; scene.add(puff);
  const bedY = heightAt(1, -1.4, { y: -5.2, hill: 1.2, rockH: 3 });
  rig.from.set(-1.2, .6, 7.6); rig.to.set(-.3, .35, 6.9); rig.look.set(-.2, -1.0, -1.3); rig.bob = .6;
  const J2 = sm.userData.J; const neckX = J2.xr[0] + (J2.xr[1] - J2.xr[0]) * .79;   // head/thorax joint ~79% along Coccosteus (still x 758 of 57..945)
  upd.push(t => {
    const k = eio(t / 1.45); big.position.set(-5.6 + 4.2 * k, -.75, -1.3); big.rotation.y = .3 * (1 - k) - .12;
    big.userData.jaw.rotation.z = t < 1.3 ? -.03 - .48 * ease(t / 1.05) : -.51 + .49 * ease((t - 1.3) / .16);
    swimAI(big, t, { amp: .2 * (1 - k) + .06 });
    big.updateMatrixWorld(true); const mt = wpos(big, ...mouthTip(big));
    // stateless (render chunks restart the page): free swim until the bite, then the neck joint is held in the blades
    sm.position.set(1.3 - .25 * Math.min(t, 1.42), -.95 + .03 * Math.sin(Math.min(t, 1.42) * 2), -1.45); sm.rotation.set(0, -.25, 0); sm.updateMatrixWorld(true);
    if (t < 1.42) swimAI(sm, t, { amp: .06 });
    else { const hk = ease((t - 1.42) / .12); const nk = wpos(sm, neckX, 0); sm.position.add(mt.clone().add(new THREE.Vector3(-.12, -.02, .02)).sub(nk).multiplyScalar(hk)); sm.rotation.z = .12 * Math.sin(t * 11) * (1 - cl((t - 2.6) / 1.5));
      swimAI(sm, t, { amp: .22 * (1 - cl((t - 2.4) / 1.5)), bend: .25 * Math.sin(t * 9) * (1 - cl((t - 2.4) / 1.5)), spd: 9 }); }
    const pt = cl((t - 2.5) / 1.9); puff.material.uniforms.a.value = pt > 0 ? (1 - pt * .55) : 0;
    for (let i = 0; i < N; i++) { const s = sd[i]; const r = 2.4 * Math.pow(pt, .45) * s[3]; pp.set([.3 + s[0] * r, bedY + .1 + s[1] * r * .55, -1.3 + s[2] * r], i * 3); }
    pg.attributes.position.needsUpdate = true; rig.shake = t > 1.4 && t < 1.9 ? .025 * (1 - (t - 1.4) / .5) : 0; focusOn(mt); });
  kicker('Reconstruction · not to scale', .3);
};

// ---- v4s146: Triassic ichthyosaur seizes a thalattosaur mid-water; slow camera arc kept within +-35 deg of both sides; haze across lens
S.v4s146 = async () => {
  S.world({ bed: { y: -12, rocks: 5, hill: 4 }, rays: { I: .16, n: 11 }, snow: { n: 3200, big: 1.6 }, silt: { y: -2.5, ry: 4, a: .1, size: 9 }, school: { at: [10, 3, -22], n: 140 } });
  const ich = await loadAI3D('ichthy', 5.2, { freq: .8 }); scene.add(ich); guard(ich, 'ichthy');
  const th = await loadAI3D('thalatto', 3.8, { freq: 1.4, spd: 7 }); scene.add(th); guard(th, 'thalatto');
  rig.from.set(-2.6, .9, 8.6); rig.to.set(1.8, .3, 8.9); rig.look.set(-.4, .1, -1); rig.lookTo = new THREE.Vector3(.6, .1, -1); rig.bob = .7;
  const haze = silt({ cx: 0, y: -1, ry: 2.5, rx: 4, cz: 3, rz: 1.5, a: .0, size: 11, n: 10, c: 0x6f8f88 });
  const thMid = th.userData.J.xr[0] + (th.userData.J.xr[1] - th.userData.J.xr[0]) * .52;
  upd.push(t => {
    const k = eio(t / 1.5);
    const tc = Math.min(t, 1.5); th.position.set(.4 + .45 * tc, .25 + .08 * Math.sin(tc), -.6); th.rotation.set(0, .12, .05); th.updateMatrixWorld(true);
    if (t < 1.5) swimAI(th, t, { amp: .3 }); else swimAI(th, t, { amp: .55, bend: .5 * Math.sin(t * 7), spd: 10 });
    ich.position.set(-6.6 + 5.0 * k, -.2 + .45 * k, -1.2 + .5 * k); ich.rotation.y = .42 * k; ich.rotation.z = -.08 * (1 - k);
    ich.userData.jaw && (ich.userData.jaw.rotation.z = t < 1.3 ? -.03 - .32 * ease(t / 1.1) : -.35 + .33 * ease((t - 1.3) / .15));
    swimAI(ich, t, { amp: t > 1.5 ? .12 : .32 });
    ich.updateMatrixWorld(true);
    if (t >= 1.5) { const hk = ease((t - 1.5) / .15); const mt = wpos(ich, ich.userData.J.mouth[0][0] + .06, ich.userData.J.mouth[0][1]); const mid = wpos(th, thMid, 0); th.position.add(mt.sub(mid).multiplyScalar(hk)); th.rotation.z = .05 + .08 * Math.sin(t * 6); }
    haze.material.uniforms.A.value = .22 * ease((t - 2.9) / 1.2); focusOn(wpos(ich, .3, 0)); });
  kicker('Reconstruction · not to scale', .3);
};

// ---- v4s189: Basilosaurus - SPHERE-LENS x-ray reveals the tiny hind legs, then it turns on a Dorudon calf; pod scatters (vertical fluke beat)
S.v4s189 = async () => {
  S.world({ bed: { y: -16, rocks: 4, hill: 6 }, rays: { I: .18, n: 12, spread: 24 }, snow: { n: 3000 }, silt: { y: -6, ry: 6, a: .08, size: 10, rx: 20 }, school: { at: [2, 3.6, -9], n: 200, r: 2.6, scatter: 3.2 } });
  const bas = await loadAI3D('basilo', 14, { freq: 1.1, spd: 3.4 }); scene.add(bas); guard(bas, 'basilo');
  const calf = await loadAI3D('dorudon', 2.3, { spd: 5.5 }); scene.add(calf); guard(calf, 'calf');
  const mom = await loadAI3D('dorudon', 4.6, { spd: 4.5 }); scene.add(mom); guard(mom, 'mom');
  rig.from.set(-2.5, .6, 15.5); rig.to.set(-.8, .3, 14.2); rig.look.set(-1.5, -.6, -2); rig.lookTo = new THREE.Vector3(.4, -.4, -2); rig.bob = .7;
  const legs = bas.userData.parts['hind_leg_L']; const legW = () => legs.holder.localToWorld(legs.c.clone());
  upd.push(t => {
    mom.position.set(-7.5 + t * .55, 2.6, -9); mom.rotation.y = .08; swimAI(mom, t, { amp: .12 });
    calf.position.set(3.2 + t * .5 * ease(t / 2), .6 - .08 * t, -1.8); calf.rotation.y = -.12; swimAI(calf, t, { amp: .1 });
    const turn = ease((t - 1.9) / 1.6);
    bas.position.set(-5.2 + t * 1.05, -1.2 + .35 * turn, -4.2 + .6 * turn); bas.rotation.y = .1 + .38 * turn; bas.rotation.z = .05 * turn;
    swimAI(bas, t, { amp: .55, bend: -2.2 * turn }); bas.updateMatrixWorld(true);
    // x-ray lens on the hind legs (0.2 - 2.4 s)
    const lk = ease((t - .2) / .5) * (1 - ease((t - 2.3) / .45));
    if (lk > .002) setMask(bas, 'sphere', { A: legW(), p0: 2.1 * lk, p1: .35 }); else bas.userData.MU.uMode.value = 0;
    focusOn(wpos(bas, .1, 0)); });
  tag('Tiny hind legs', () => legW(), .55, 2.35, [430, 820]);
  kicker('Reconstruction · not to scale', .3);
};

// ---- pilot shot kept for reference
S.ai3d_dunk = async () => {
  S.world({ bed: { y: -5.2, rocks: 7, hill: 1.2, rockH: 3 }, rays: { cx: 0, cz: -6, I: .24 }, snow: { n: 2600 }, fronds: { n: 90, c: 0x6b7a45, h: 1.5, w: .14, rx: 22, cz: -22, rz: 8 } });
  const d = await loadAI3D('dunk', 4.6); d.position.set(0, -.6, -2); scene.add(d);
  rig.from.set(3.4, -.1, 4.6); rig.to.set(-1.2, -.35, 5.6); rig.look.set(.1, -.7, -2); rig.lookTo = new THREE.Vector3(.9, -.7, -2);
  upd.push(t => { d.position.x = -.6 + t * .4; d.rotation.y = -.32 + t * .05; swimAI(d, t, { amp: .2, bend: .12 * Math.sin(t * .7) }); focusOn(d.position); });
  kicker('Reconstruction · not to scale', .4);
};
// combined preview of the two-shot exploded beat (A then B, hard cut) is made by apply_ai3d.sh (render A + B, concat)
// ---- SHORTS TEST short_ambush (2026-12-28): "Dunkleosteus ambush", 10 s vertical, 4 hard-cut camera segments, one story clock tau
// seg1 0-3 s calm prey + dark shape from the murk (hook text) | seg2 3-5 s lunge, jaw snap, silt burst, shake, prey gone
// seg3 5-8.5 s slow-mo replay of the strike (tau 2.95-3.50) with real -> x-ray crossfade + 2 labels | seg4 8.5-10 s glide away, end text
S.short_ambush = async () => {
  camera.fov = 50; camera.updateProjectionMatrix();
  const FOG = 0x123f52; scene.fog.color.set(FOG); scene.fog.density = .068; scene.background.set(FOG);
  dome.material.uniforms.cDeep.value.set(0x0b2a3c); dome.material.uniforms.cMid.value.set(0x174c5f);
  sunL.intensity = 2.6; bounce.intensity = .5; scene.children.filter(o => o.isHemisphereLight).forEach(h => h.intensity = 1.25);
  const BED = { y: -2.55, rocks: 6, hill: .9, rockH: 1.6, caust: .9 };
  S.world({ bed: BED, rays: { I: .2, cz: -4, n: 8 }, snow: { n: 2600, I: .6 }, silt: { y: -2.3, a: .14, cz: -3 }, school: { at: [5, 1.2, -16], n: 90 } });
  const big = await loadAI3D('dunk', 4.6, { amberJaw: true }); scene.add(big); guard(big, 'dunk');
  const sm = await loadAI3D('cocco', 1.0); scene.add(sm); guard(sm, 'cocco');
  // softer x-ray for the close replay: thin cream armour, teal skin edge, amber blade jaw stays bright; organs dimmed (inferred)
  for (const [n, p_] of Object.entries(big.userData.parts)) { const xs = p_.xr ? [p_.xr] : []; for (const m of xs) { const u = m.material.uniforms;
      if (n === 'jaw_lower') { u.I.value = .95; u.fill.value = .3; } else if (p_.kind === 'armour') { u.I.value = .3; u.fill.value = .18; } else u.I.value *= .7; } }
  if (big.userData.parts.organs) big.userData.parts.organs.xrs.forEach(m => m.material.uniforms.I.value = .45);
  const MT = mouthTip(big);   // local mouth tip (model units); blade jaws only, no teeth
  // ---- story clock: shot time t -> story time tau (seg3 replays the strike ~6.4x slower)
  const TAU = t => t < 5 ? t : t < 8.5 ? 2.95 + (t - 5) / 3.5 * .55 : 5 + (t - 8.5);
  const preyAt = tau => new THREE.Vector3(-.25 + .22 * Math.min(tau, 3.2), -1.22 + .04 * Math.sin(Math.min(tau, 3.2) * 1.7), -1.42);
  const P0 = new THREE.Vector3(-1.7, -.9, -12);
  const P1 = preyAt(2.85).add(new THREE.Vector3(-.95, .0, -.02));
  const mouthAt = tau => {
    if (tau < 2.85) { const k = ease(tau / 2.85); const p = P0.clone().lerp(P1, 1 - Math.pow(1 - k, 1.6)); p.y += .05 * Math.sin(tau * 1.3); return p; }
    if (tau < 3.3) { const s = Math.pow(cl((tau - 2.85) / .45), 2.2); return P1.clone().lerp(preyAt(tau).add(new THREE.Vector3(.08, 0, 0)), s); }
    const a = preyAt(3.3).add(new THREE.Vector3(.08, 0, 0)); const k1 = 1 - Math.pow(1 - cl((tau - 3.3) / 1.6), 2);
    a.add(new THREE.Vector3(.45 * k1, .03 * k1, 0));
    if (tau > 5) { const k2 = eio((tau - 5) / 1.6); a.add(new THREE.Vector3(1.3 * k2 + .25 * (tau - 5), .25 * k2, -4.8 * k2)); }
    return a; };
  const rotAt = tau => tau < 2.85 ? .06 - .11 * ease(tau / 2.85) : tau < 5 ? -.05 + .13 * ease((tau - 2.85) / .5) : .08 + .4 * eio((tau - 5) / 1.5);
  const jawAt = tau => { const open = ease((tau - 2.95) / .2); return -.02 - .5 * open * (1 - ease((tau - 3.19) / .08)); };
  const placeBig = tau => { big.rotation.set(0, rotAt(tau), 0); big.position.set(0, 0, 0); big.userData.jaw.rotation.z = jawAt(tau); big.updateMatrixWorld(true);
    const off = wpos(big, MT[0], MT[1]); big.position.copy(mouthAt(tau)).sub(off); big.updateMatrixWorld(true); };
  // ---- silt burst at the strike (soft billboards) + fine debris
  const N = 700, pp = new Float32Array(N * 3), sd = []; for (let i = 0; i < N; i++) sd.push([R(-1, 1), R(0, 1), R(-1, 1), R(.3, 1)]);
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3));
  const puff = new THREE.Points(pg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { a: { value: 0 }, px: { value: H * P.scale } },
    vertexShader: `uniform float px;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=clamp(.4*px/-mv.z,2.,120.);gl_Position=projectionMatrix*mv;}`,
    fragmentShader: `uniform float a;void main(){float r=length(gl_PointCoord-.5);gl_FragColor=vec4(vec3(.62,.64,.56),a*smoothstep(.5,0.,r)*.2);}` }));
  puff.frustumCulled = false; scene.add(puff);
  const hit = preyAt(3.3); const bedY = heightAt(hit.x, hit.z, BED);
  // ---- camera: 4 hard-cut segments, all inside +-35 deg of the side view
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  rig.segs = [
    { t0: 0, t1: 3, from: V(-.05, -.5, 4.7), to: V(.15, -.68, 4.15), look: V(-.35, -1.1, -2.6), lookTo: V(.05, -1.12, -2.2), bob: .55 },
    { t0: 3, t1: 5, from: V(-.55, -.95, 3.35), to: V(-.2, -1.02, 2.85), look: V(.12, -1.18, -1.4), lookTo: V(.3, -1.18, -1.4), bob: .35, ease: x => 1 - Math.pow(1 - x, 2) },
    { t0: 5, t1: 8.5, from: V(-.3, -.98, 2.35), to: V(-.55, -1.04, 2.0), look: V(-.2, -1.2, -1.42), lookTo: V(-.3, -1.2, -1.42), bob: .25 },
    { t0: 8.5, t1: 10.01, from: V(.55, -.55, 4.9), to: V(.95, -.5, 4.6), look: V(.9, -1.05, -2.2), lookTo: V(1.6, -1.05, -3.6), bob: .5 } ];
  upd.push(t => {
    const tau = TAU(t); placeBig(tau);
    swimAI(big, tau, { amp: tau < 2.85 ? .2 : tau < 3.35 ? .07 : tau < 5 ? .1 + .06 * cl((tau - 3.6) / 1) : .2 });
    // prey: calm, startles at 3.0, sucked into the blades 3.18-3.30, gone after
    const p = preyAt(tau); sm.rotation.set(0, -.1 + (tau > 3.0 ? .25 * ease((tau - 3.0) / .15) : 0), tau > 3.0 ? .08 * Math.sin(tau * 30) : 0);
    const sk = ease((tau - 3.18) / .12); const mt = wpos(big, MT[0] - .03, MT[1]);
    sm.position.copy(p.lerp(mt, sk)); sm.scale.setScalar(1.0 * (1 - .8 * sk)); sm.visible = tau < 3.3;
    swimAI(sm, tau, { amp: tau < 3.0 ? .05 : .16, spd: tau < 3.0 ? 4.5 : 11 });
    // x-ray crossfade only inside the replay
    const xk = t >= 5 && t < 8.5 ? ease((t - 5.35) / .7) * (1 - ease((t - 8.05) / .4)) : 0; setLook(big, xk * .62, xk * .85);
    // silt burst
    const pt = cl((tau - 3.24) / 2.0); puff.material.uniforms.a.value = pt > 0 ? Math.pow(1 - pt, .8) * ease(pt / .12) : 0;   // ramp in: no stacked white core on the first frames
    for (let i = 0; i < N; i++) { const s = sd[i]; const r = 1.9 * Math.pow(pt, .45) * s[3]; pp.set([hit.x - .2 + s[0] * r, Math.max(bedY + .05, hit.y - .35) + s[1] * r * .6, hit.z + s[2] * r * .7], i * 3); }
    pg.attributes.position.needsUpdate = true;
    // shake: real-time snap in seg2, softer echo on the replay snap
    rig.shake = (t > 3.28 && t < 3.9) ? .045 * (1 - (t - 3.28) / .62) : (tau > 3.27 && tau < 3.4 && t > 5 && t < 8.5) ? .012 : 0;
    focusOn(t < 3 ? sm.position : t < 8.5 ? mt : big.position);
  });
  // ---- type (Shorts safe area: nothing in the top 250 px or bottom 320 px)
  const k = kicker('Reconstruction', .15); Object.assign(k.style, { top: '270px', left: '70px', fontSize: '28px', padding: '12px 22px' });
  upd.push(t => { k.textContent = t >= 5 && t < 8.5 ? 'Reconstruction · slow-mo' : 'Reconstruction'; });
  const hookCss = { left: '80px', width: '920px', textAlign: 'center', whiteSpace: 'normal', fontSize: '86px', lineHeight: '1.08' };
  const h1 = el('big', 'This fish had <span class="amb">no teeth.</span>', Object.assign({ top: '370px' }, hookCss));
  const h2 = el('big', 'It didn’t need them.', Object.assign({ top: '480px' }, hookCss));
  tl.fromTo(h1, { opacity: .35, y: 24, filter: 'blur(4px)' }, { opacity: 1, y: 0, filter: 'blur(0px)', duration: .28, ease: 'power3.out' }, 0);
  tl.fromTo(h2, { opacity: 0, y: 24, filter: 'blur(6px)' }, { opacity: 1, y: 0, filter: 'blur(0px)', duration: .32, ease: 'power3.out' }, 1.1);
  tl.to([h1, h2], { opacity: 0, y: -16, duration: .22 }, 2.95);
  tag('Blade jaw · <span class="amb">no teeth</span>', () => wpos(big, .34, -.075), 5.9, 8.25, [110, 1290], { fs: 64, dotC: '#E0A84E' });
  tag('~20 ms strike', () => wpos(big, MT[0], MT[1]), 6.6, 8.25, [520, 650], { fs: 64 });
  upd.push(() => ui.querySelectorAll('.lab').forEach(d => { d.style.textTransform = 'none'; d.style.letterSpacing = '.01em'; }));
  const end = el('big', 'The Drowned Ages', { left: '0', width: '1080px', textAlign: 'center', top: '1470px', fontSize: '46px', letterSpacing: '.06em', opacity: 0 });
  tl.fromTo(end, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: .5, ease: 'power2.out' }, 8.85);
};

S.test = S.v4s109;

await (S[P.id] || S.test)();
await document.fonts.ready;
U.uTime.value = 0; camAt(0); upd.forEach(f => f(0)); composer.render();
if (P.angcheck) { const n = Math.round(P.dur * FPS); for (let i = 0; i < n; i += 3) { const t = i / FPS; U.uTime.value = t + 3; upd.forEach(f => f(t)); camAt(t); guardCheck(); if (P.angdbg) { const g = GUARD[0]; const to = camera.position.clone().sub(g.c.getWorldPosition(new THREE.Vector3())).normalize(); const ax = new THREE.Vector3(0, 0, 1).transformDirection(g.c.matrixWorld); console.log('ANG t=' + t.toFixed(2) + ' ' + (Math.acos(Math.min(1, Math.abs(to.dot(ax)))) * 180 / Math.PI).toFixed(1)); } }
  console.log('ANGLES ' + GUARD.map(g => `${g.label}:${g.max.toFixed(1)}`).join(' ')); }
window.__seek = async (i) => {
  const t = i / FPS; U.uTime.value = t + (P.t0 ?? 3); lens.uniforms.uTime.value = t;
  upd.forEach(f => f(t)); camAt(t); camera.updateMatrixWorld(); upd.forEach(f => f(t));
  composer.render(); tl.seek(t, false);
  await new Promise(r => requestAnimationFrame(() => r()));
};
window.__ready = true;

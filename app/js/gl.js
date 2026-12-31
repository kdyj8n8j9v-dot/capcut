// Превью: кадр и цвет на WebGL. Те же шаги, порядок и числа, что в grade.py (сборщик): менять вместе.
import { curveTable, wheelRGB, wheelsOn, curvesOn } from "./curves.mjs";
import { cubes, lutsOn, lutBytes, lutGrid, LUT_TEX_V } from "./cube.mjs";
export const HSL_BANDS = ["red", "orange", "yellow", "green", "aqua", "blue", "purple", "magenta"];
export const GRADE_DEFAULT = {
  exposure: 0, brightness: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, temp: 0, tint: 0,
  saturation: 0, vibrance: 0, sharpness: 0, clarity: 0, vignette: 0, vig_mid: 0.5, vig_feather: 0.5,
  skin_smooth: 0, skin_tone: 0, skin_sat: 0, skin_light: 0,
};
const KEYS = Object.keys(GRADE_DEFAULT);
export const FRAME_DEFAULT = { scale: 1, x: 0, y: 0, rot: 0 };

const VS = `attribute vec2 p; varying vec2 v; void main(){ v = p*0.5+0.5; gl_Position = vec4(p,0.,1.); }`;
// 1. кадр: точка итогового кадра → точка исходника (grade.frame_matrix), вне исходника — чёрный
// точность: highp, если видеокарта даёт его во фрагментном шейдере; иначе mediump (LUT и кривые посчитаны так, что числа не выходят за 2¹⁴)
const PREC = typeof window !== "undefined" && window.__forceMediump ? "\nprecision mediump float;\n" : `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;
const FS_FRAME = `${PREC} varying vec2 v; uniform sampler2D tex;
uniform vec2 uOut, uSrc, uOff, uC; uniform float uS; uniform vec4 uStab; uniform float uFill; uniform vec2 uFlip; uniform float uA; uniform vec3 uGain;
// «Фон» клипа (как «Холст» в CapCut Pro): uBg 1 — размытая копия (bgT, тот же кадр «заполнить», ⅛ размера), 2 — цвет uBgC
uniform sampler2D bgT; uniform float uBg; uniform vec3 uBgC;
// «Дорисовать края» (стабилизация): за краем исходника — его отражение, размытое 5×5 точками с шагом 1,25 % ширины
// (у сборщика — render.py stab_fill: то же отражение и те же 25 точек)
vec2 mir(vec2 s){ return 1. - abs(1. - mod(s, 2.)); }
vec3 fillAt(vec2 s){ vec3 a = vec3(0.); vec2 r = vec2(0.0125, 0.0125*uSrc.x/uSrc.y);
  for(int i=-2;i<=2;i++) for(int j=-2;j<=2;j++) a += texture2D(tex, mir(s + vec2(float(i),float(j))*r)).rgb;
  return a/25.; }
void main(){
  vec2 p = vec2(v.x, 1.-v.y)*uOut - 0.5*uOut - uOff;
  vec2 q = vec2(uC.x*p.x - uC.y*p.y, uC.y*p.x + uC.x*p.y)/uS;
  // стабилизация (app/js/stab.mjs): q ← R(−a)·(q − сдвиг)/k, в точках исходника от его центра
  q -= uStab.xy; float sa = sin(uStab.z), ca = cos(uStab.z); q = vec2(ca*q.x + sa*q.y, -sa*q.x + ca*q.y) / uStab.w;
  vec2 s = q/uSrc + 0.5;
  s = mix(s, 1. - s, uFlip);   // «Отразить» клип (render.py: cv2.flip исходника)
  if (s.x<0.||s.y<0.||s.x>1.||s.y>1.) gl_FragColor = vec4(uFill > 0.5 ? fillAt(s) : uBg > 1.5 ? uBgC : uBg > 0.5 ? texture2D(bgT, v).rgb : vec3(0.), 1.);
  else gl_FragColor = vec4(uA > 0.5 ? vec3(texture2D(tex, s).a) : texture2D(tex, s).rgb * uGain, 1.);   // uGain — «Выровнять свет» (render.py light_gain)   // uA — маска человека (её доля — в прозрачности)
}`;
// «Вырезать человека» (scene.mjs cutMatrix, render.py cut_layers): точка кадра o → точка исходника s = Mi·o;
// кадр = mix(кадр, исходник(s), маска(s)·a). Вне исходника — ничего. До цвета: человек красится вместе с новым фоном.
// Тот же проход — заплатка «Убрать предмет» (render.py erase_layers): src со своей прозрачностью (useSa), под человеком
// клипа: × (1 − маска человека pm в точке исходника pmR.xy + s·pmR.zw)
const FS_CUT = `${PREC} varying vec2 v; uniform sampler2D tex, src, mt, pm; uniform mat3 Mi; uniform float a, useMt, useSa, usePm; uniform vec4 pmR;
void main(){ vec3 b = texture2D(tex, v).rgb; vec2 s = (Mi*vec3(v.x, 1.-v.y, 1.)).xy; vec4 c = texture2D(src, s);
  float m = (s.x<0.||s.y<0.||s.x>1.||s.y>1.) ? 0. : a*(useMt > 0.5 ? texture2D(mt, s).a : 1.)*(useSa > 0.5 ? c.a : 1.);
  if (usePm > 0.5) m *= 1. - texture2D(pm, pmR.xy + s*pmR.zw).a;
  gl_FragColor = vec4(mix(b, c.rgb, m), 1.); }`;
// маска «человек в кадре» для эффектов «только фон / только человек»: max(маска, маска вырезанного человека(A⁻¹·o)·a)
const FS_MK = `${PREC} varying vec2 v; uniform sampler2D tex, mt; uniform mat3 Mi; uniform float a;
void main(){ vec2 s = (Mi*vec3(v.x, 1.-v.y, 1.)).xy; float m = (s.x<0.||s.y<0.||s.x>1.||s.y>1.) ? 0. : a*texture2D(mt, s).a;
  gl_FragColor = vec4(vec3(max(texture2D(tex, v).r, m)), 1.); }`;
// «Размыть фон» (render.py person_bg): уменьшение «по площади» до 192 точек по высоте с весом фона (1 − маска),
// чтобы человек не растекался ореолом; размытие гауссом σ = 6·blur (±18); фон = размытое / вес, темнее, бледнее
const FS_PDOWN = `${PREC} varying vec2 v; uniform sampler2D tex, mv; uniform vec2 px, fp;
void main(){ vec4 a = vec4(0.);
  for(int i=0;i<8;i++) for(int j=0;j<8;j++){ vec2 q = v + (vec2(float(i),float(j))-3.5)/8.*fp*px; float w = 1. - texture2D(mv, q).r; a += vec4(texture2D(tex, q).rgb*w, w); }
  gl_FragColor = a/64.; }`;
const FS_BLUR4 = `${PREC} varying vec2 v; uniform sampler2D tex; uniform vec2 dir; uniform float sigma;
void main(){ vec4 a = vec4(0.); float w = 0.;
  for(int i=-18;i<=18;i++){ float k = exp(-float(i*i)/(2.*sigma*sigma)); a += k*texture2D(tex, v + dir*float(i)); w += k; }
  gl_FragColor = a/w; }`;
const FS_PBG = `${PREC} varying vec2 v; uniform sampler2D tex, mv, bl; uniform float blur, dim, desat;
void main(){ vec3 b = texture2D(tex, v).rgb; float m = texture2D(mv, v).r; vec4 q = texture2D(bl, v);
  vec3 g = blur > 0. && q.a > 0.002 ? q.rgb/q.a : b;
  g *= 1. - 0.7*dim; g = mix(g, vec3(dot(g, vec3(0.2126, 0.7152, 0.0722))), desat);
  gl_FragColor = vec4(mix(g, b, m), 1.); }`;
// наплыв: смешать два кадра (уже поставленных в кадр) — w от 0 (первый) до 1 (второй)
const FS_MIX = `${PREC} varying vec2 v; uniform sampler2D tex, tex2; uniform float w;
void main(){ gl_FragColor = vec4(mix(texture2D(tex, v).rgb, texture2D(tex2, v).rgb, w), 1.); }`;
const FS_DOWN = `${PREC} varying vec2 v; uniform sampler2D tex; uniform vec2 px;
void main(){ vec3 a = vec3(0.);
  for(int i=0;i<4;i++) for(int j=0;j<4;j++) a += texture2D(tex, v + (vec2(float(i),float(j))-1.5)*2.*px).rgb;
  gl_FragColor = vec4(a/16., 1.); }`;
const FS_BLUR = `${PREC} varying vec2 v; uniform sampler2D tex; uniform vec2 dir; uniform float sigma;
void main(){ vec3 a = vec3(0.); float w = 0.;
  for(int i=-12;i<=12;i++){ float k = exp(-float(i*i)/(2.*sigma*sigma)); a += k*texture2D(tex, v + dir*float(i)).rgb; w += k; }
  gl_FragColor = vec4(a/w, 1.); }`;
// эффекты по точкам кадра (app/js/effects.mjs PFX, у сборщика — render.py apply_pfx, те же формулы).
// yy — доля высоты сверху (в рабочих текстурах верх кадра — v.y = 1)
const FS_FX = `${PREC} varying vec2 v; uniform sampler2D tex, blr, prev, pmk; uniform float only;
uniform int k; uniform float a, d, aspect, ph, sx; uniform vec2 px; uniform vec3 bands[6]; uniform mat3 hm;
vec3 hsv(vec3 c){ vec4 K = vec4(0., -1./3., 2./3., -1.); vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r)); float dd = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6. * dd + 1e-10)), dd / (q.x + 1e-10), q.x); }
vec3 S(vec2 u){ return texture2D(tex, clamp(u, 0., 1.)).rgb; }
float L(vec2 u){ return dot(S(u), vec3(.2126,.7152,.0722)); }
void main(){
  vec2 u = v; vec3 c = S(u), o = c; float yy = 1. - v.y;
  if (k == 0) { vec3 b = texture2D(blr, u).rgb * 0.6 * a; o = 1. - (1. - c) * (1. - b); }                        // сияние
  else if (k == 1) o = mix(c, texture2D(blr, u).rgb, clamp(a, 0., 1.));                                          // размытие
  else if (k == 2) { o = vec3(0.); for (int i = 0; i < 10; i++) o += S(0.5 + (u - 0.5) / (1. + 0.12 * a * float(i) / 9.)); o /= 10.; }   // зум-размытие
  else if (k == 3) o = mix(c, texture2D(prev, u).rgb, clamp(0.8 * a, 0., 0.95));                                  // шлейф
  else if (k == 4 || k == 5) {                                                                                    // RGB-сдвиг, глитч
    vec2 w = u;
    if (k == 5) for (int i = 0; i < 6; i++) if (yy >= bands[i].x && yy < bands[i].x + bands[i].y) w.x += bands[i].z;
    o = vec3(S(w + vec2(d, 0.)).r, S(w).g, S(w - vec2(d, 0.)).b);
  }
  else if (k == 6) { float bw = 0.004 + 0.05 * a; vec2 n = vec2(1. / bw, aspect / bw);                            // пиксели
    vec2 q = (floor(vec2(u.x, yy) * n) + 0.5) / n; o = S(vec2(q.x, 1. - q.y)); }
  else if (k == 7) o = mix(c, vec3(L(u)), clamp(a, 0., 1.));                                                      // чёрно-белое
  else if (k == 8) o = mix(c, 1. - c, clamp(a, 0., 1.));                                                          // негатив
  else if (k == 9) { vec2 dx = vec2(2. * px.x, 0.), dy = vec2(0., 2. * px.y);                                     // неон-контур
    float e = clamp(length(vec2(L(u + dx) - L(u - dx), L(u + dy) - L(u - dy))) * 4., 0., 1.);
    vec3 tint = c / max(max(c.r, max(c.g, c.b)), 0.05); o = mix(c, 0.12 * c + tint * e * 1.2, clamp(a, 0., 1.)); }
  else if (k == 10) o = mix(c, S(vec2(u.x < 0.5 ? u.x : 1. - u.x, u.y)), clamp(a, 0., 1.));                      // зеркало
  else if (k == 11) o = mix(c, S(vec2(u.x, 1. - (0.5 + (fract(yy * 3.) - 0.5) / 3.))), clamp(a, 0., 1.));         // три экрана
  else if (k == 12) { vec2 r2 = vec2(1. / aspect, 1.); vec2 p = (vec2(u.x, yy) - 0.5) * r2;                              // рыбий глаз
    float r = length(p) / length(0.5 * r2); vec2 q = 0.5 + p * (1. - 0.45 * a + 0.45 * a * r * r) / r2; o = S(vec2(q.x, 1. - q.y)); }
  else if (k == 13) { vec2 q = 0.5 + (vec2(u.x, yy) - 0.5) / vec2(sx, d);                                       // выкл. ТВ
    o = (q.x < 0. || q.y < 0. || q.x > 1. || q.y > 1.) ? vec3(0.) : S(vec2(q.x, 1. - q.y)) * (1. + 2. * (1. - d)); }
  else if (k == 14) { o = vec3(0.); for (int i = 0; i < 9; i++) o += S(u + vec2((float(i) - 4.) * d / 8., 0.)); o /= 9.; }   // смаз
  else if (k == 15) { vec3 b = texture2D(blr, u).rgb; vec3 x = mix(c, b, 0.45 * a); x = 1. - (1. - x) * (1. - 0.35 * a * b);  // дымка
    x = x * (1. - 0.08 * a) + 0.08 * a; x = mix(x, vec3(dot(x, vec3(.2126,.7152,.0722))), 0.15 * a); o = x * mix(vec3(1.), vec3(1., .96, 1.03), a); }
  else if (k == 16) o = vec3(S(0.5 + (u - 0.5) * (1. - d)).r, c.g, S(0.5 + (u - 0.5) * (1. + d)).b);              // хроматика
  else if (k == 17) o = S(vec2(u.x + d * sin(6.2831853 * (3. * yy + ph)), u.y));                                  // волна
  else if (k == 18) { vec3 h = hsv(c); float dh = abs(mod(h.x * 360. + 180., 360.) - 180.);                       // цветной акцент
    float keep = (1. - smoothstep(18., 32., dh)) * smoothstep(0.35, 0.5, h.y) * smoothstep(0.1, 0.2, h.z);
    o = mix(c, mix(vec3(L(u)), c, keep), clamp(a, 0., 1.)); }
  else if (k == 19) o = mix(c, clamp(hm * c, 0., 1.), clamp(a, 0., 1.));                                           // радуга
  else if (k == 20) o = mix(c, mix(vec3(.106, .078, .392), vec3(1., .494, .714), smoothstep(0.05, 0.95, L(u))), clamp(a, 0., 1.));   // дуотон
  else if (k == 21) o = mix(c, floor(c * 4. + 0.5) / 4., clamp(a, 0., 1.));                                        // постер
  else if (k == 22) { float s = max(6., 1. / px.y / 110.); vec2 P = vec2(u.x / px.x, yy / px.y);                   // полутон
    mat2 R = mat2(0.70710678, 0.70710678, -0.70710678, 0.70710678); vec2 Q = (R * P) / s, ci = floor(Q) + 0.5, f = fract(Q) - 0.5;
    vec2 cp = (vec2(R[0][0], R[1][0]) * ci.x + vec2(R[0][1], R[1][1]) * ci.y) * s * px;
    vec3 c0 = S(vec2(cp.x, 1. - cp.y)); float rr = 0.5 * sqrt(1. - dot(c0, vec3(.2126,.7152,.0722))) * 1.1;
    float dt = 1. - smoothstep(rr - 1. / s, rr + 1. / s, length(f)); o = mix(c, mix(vec3(1., .98, .92), c0 * 0.6, dt), clamp(a, 0., 1.)); }
  else if (k == 23) { vec2 p = (vec2(u.x, yy) - 0.5) * vec2(1., aspect); float r = length(p);                     // калейдоскоп
    float an = atan(p.y, p.x) + ph, sg = 6.2831853 / 6.; an = abs(mod(an, sg) - sg / 2.);
    vec2 q = vec2(0.5, 0.4) + r * vec2(cos(an), sin(an)) / vec2(1., aspect); q = 1. - abs(1. - mod(q, 2.));
    o = mix(c, S(vec2(q.x, 1. - q.y)), clamp(a, 0., 1.)); }
  else if (k == 25) o = 1. - pow(1. - clamp(c, 0., 1.), vec3(1. + a));                                            // вспышка: свет к кадру, мягкое плечо
  else if (k == 24) { vec2 q = fract(vec2(u.x, yy) * 2.); o = mix(c, S(vec2(q.x, 1. - q.y)), clamp(a, 0., 1.)); }  // четыре экрана
  vec3 r = clamp(o, 0., 1.);
  if (only != 0.) { float m = texture2D(pmk, v).r; r = mix(texture2D(tex, v).rgb, r, only > 0. ? m : 1. - m); }   // только человек / только фон
  gl_FragColor = vec4(r, 1.);
}`;
const FS_GRADE = `${PREC} varying vec2 v; uniform sampler2D tex, blur;
uniform float g[${KEYS.length}]; uniform vec3 hsl[8]; uniform float useHsl, aspect, sharpSigma; uniform vec2 px;
uniform sampler2D crv; uniform float useCrv, useWh; uniform vec3 wL, wG, wK;
uniform sampler2D lutT0, lutT1, lutT2; uniform float useLut, lutN[3], lutK[3], lutPre[3]; uniform vec3 lutLo[3], lutHi[3]; uniform vec2 lutGs[3];
${KEYS.map((k, i) => `#define ${k.toUpperCase()} g[${i}]`).join("\n")}
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
vec3 rgb2hsv(vec3 c){ float mx = max(c.r,max(c.g,c.b)), mn = min(c.r,min(c.g,c.b)), d = mx-mn, h = 0.;
  if (d > 1e-6) { if (mx == c.r) h = mod((c.g-c.b)/d, 6.); else if (mx == c.g) h = (c.b-c.r)/d + 2.; else h = (c.r-c.g)/d + 4.; h /= 6.; }
  return vec3(h, mx > 1e-6 ? d/mx : 0., mx); }
vec3 hsv2rgb(vec3 x){ vec3 k = mod(vec3(5.,3.,1.) + x.x*6., 6.); return x.z - x.z*x.y*clamp(min(k, 4.-k), 0., 1.); }
float skinMask(vec3 q){ float d = abs(mod(q.x*360. - 25. + 180., 360.) - 180.);
  return (1.-smoothstep(15.,40.,d)) * smoothstep(0.08,0.2,q.y) * (1.-smoothstep(0.65,0.85,q.y)) * smoothstep(0.12,0.3,q.z); }
// кривые: таблица 256 × 2 (верхний и нижний байт; r, g, b, яркость), между точками — линейно (как grade.py curve_table)
vec4 tv(float i){ vec4 hi = texture2D(crv, vec2((i+0.5)/256., 0.25)), lo = texture2D(crv, vec2((i+0.5)/256., 0.75)); return (floor(hi*255.+0.5) + floor(lo*255.+0.5)/256.)/255.99609375; }
float cv(float x, vec4 sel){ float f = clamp(x,0.,1.)*255., i = min(254., floor(f)); return dot(mix(tv(i), tv(i+1.), f-i), sel); }
// LUT .cube: срезы синего плиткой cols × rows (cube.mjs lutBytes); в плитке x = r, y = g; верх — старший байт, низ — младший;
// трилинейно (как grade.py lut_apply). G = (cols, rows)
vec2 lutG;
vec3 lv(sampler2D T, float n, float r, float g, float b){ float by = floor((b + 0.5)/lutG.x), bx = b - by*lutG.x, W = lutG.x*n, H = lutG.y*n;
  float x = (bx*n + r + 0.5)/W, y = by*n + g + 0.5;
  vec3 hi = texture2D(T, vec2(x, y/(2.*H))).rgb, lo = texture2D(T, vec2(x, (y + H)/(2.*H))).rgb;
  return (floor(hi*255.+0.5) + floor(lo*255.+0.5)/256.)/255.99609375; }   // = (ст·256 + мл)/65535, без чисел больше 256 (mediump)
vec3 lutAt(sampler2D T, float n, vec3 lo3, vec3 hi3, vec3 c){ vec3 f = clamp((c-lo3)/(hi3-lo3), 0., 1.)*(n-1.), i = min(floor(f), vec3(n-2.)), u = f-i;
  vec3 a = mix(mix(lv(T,n,i.r,i.g,i.b), lv(T,n,i.r+1.,i.g,i.b), u.r), mix(lv(T,n,i.r,i.g+1.,i.b), lv(T,n,i.r+1.,i.g+1.,i.b), u.r), u.g);
  vec3 b = mix(mix(lv(T,n,i.r,i.g,i.b+1.), lv(T,n,i.r+1.,i.g,i.b+1.), u.r), mix(lv(T,n,i.r,i.g+1.,i.b+1.), lv(T,n,i.r+1.,i.g+1.,i.b+1.), u.r), u.g);
  return mix(a, b, u.b); }
// стопка LUT (cube.mjs lutsOn = grade.py luts_apply): включённые по порядку; pre = 1 — до основной коррекции, 0 — после кривых
#define LUT1(T, I) if (useLut > float(I)+0.5 && abs(lutPre[I]-pre) < 0.5) { lutG = lutGs[I]; c = clamp(c, 0., 1.); c += (lutAt(T, lutN[I], lutLo[I], lutHi[I], c) - c)*lutK[I]; }
vec3 luts(vec3 c, float pre){ LUT1(lutT0, 0) LUT1(lutT1, 1) LUT1(lutT2, 2) return c; }
float centre(int i){ return i==0?0.: i==1?30.: i==2?60.: i==3?120.: i==4?180.: i==5?220.: i==6?270.: 320.; }
vec3 color(vec3 c){
  c = clamp(c, 0., 1.);
  if (useLut > 0.5) c = luts(c, 1.);   // LUT «до коррекции»
  vec3 lin = pow(c, vec3(2.2));
  vec3 gain = vec3(1.+0.3*TEMP, 1.-0.2*TINT, 1.-0.3*TEMP); gain /= dot(gain, LUMA);
  c = pow(lin*gain*exp2(EXPOSURE), vec3(1./2.2));
  float b0 = -0.10*BLACKS, w0 = 1.-0.15*WHITES; c = (c-b0)/(w0-b0);
  float y = clamp(dot(c,LUMA), 0., 1.);
  float ws = 1.-smoothstep(0.,0.6,y), wh = smoothstep(0.4,1.,y);
  c *= 1. + SHADOWS*0.6*ws*ws + HIGHLIGHTS*0.5*wh*wh;
  c = pow(clamp(c,0.,1.), vec3(exp2(-BRIGHTNESS*0.8)));
  if (CONTRAST >= 0.) c += (c*c*(3.-2.*c) - c)*CONTRAST; else c += ((0.5+(c-0.5)*0.4) - c)*(-CONTRAST);
  float yy = dot(c,LUMA), chroma = max(c.r,max(c.g,c.b)) - min(c.r,min(c.g,c.b));
  c = clamp(yy + (c-yy)*(1.+SATURATION)*(1.+VIBRANCE*(1.-clamp(chroma*2.,0.,1.))), 0., 1.);
  if (useHsl > 0.5) {
    vec3 q = rgb2hsv(c); float cw = smoothstep(0.05,0.25,q.y); vec3 dd = vec3(0.);
    for (int i=0;i<8;i++){ float d = abs(mod(q.x*360. - centre(i) + 180., 360.) - 180.); dd += max(0., 1.-d/45.)*hsl[i]; }
    q.x = mod(q.x + dd.x*cw*(30./360.), 1.); q.y = clamp(q.y*(1.+dd.y*cw), 0., 1.); q.z = clamp(q.z*(1.+dd.z*0.5*cw), 0., 1.);
    c = hsv2rgb(q);
  }
  if (SKIN_TONE != 0. || SKIN_SAT != 0. || SKIN_LIGHT != 0.) {
    vec3 q = rgb2hsv(c); float m = skinMask(q);
    float dh = mod(25./360. - q.x + 0.5, 1.) - 0.5;
    q.x = mod(q.x + dh*SKIN_TONE*0.6*m, 1.); q.y = clamp(q.y*(1.+0.5*SKIN_SAT*m), 0., 1.); q.z = clamp(q.z*(1.+0.3*SKIN_LIGHT*m), 0., 1.);
    c = hsv2rgb(q);
  }
  c = clamp(c, 0., 1.);
  if (useWh > 0.5) { c *= 1. + 0.5*wK; vec3 lf = 0.2*wL; c = lf + c*(1.-lf); c = pow(clamp(c,0.,1.), exp2(-0.8*wG)); }   // колёса (curves.mjs WHEEL_K)
  if (useCrv > 0.5) { vec4 A = vec4(0.,0.,0.,1.); c = vec3(cv(c.r,A), cv(c.g,A), cv(c.b,A)); c = vec3(cv(c.r,vec4(1.,0.,0.,0.)), cv(c.g,vec4(0.,1.,0.,0.)), cv(c.b,vec4(0.,0.,1.,0.))); }
  if (useLut > 0.5) c = luts(c, 0.);   // LUT .cube после кривых (cube.mjs)
  return clamp(c, 0., 1.);
}
void main(){
  vec3 c = texture2D(tex, v).rgb;
  float y0 = dot(c, LUMA), add = 0.;
  if (CLARITY != 0. || SKIN_SMOOTH != 0.) {
    float yb = dot(texture2D(blur, v).rgb, LUMA);
    add += CLARITY*0.8*(y0-yb)*clamp(4.*y0*(1.-y0), 0., 1.);
    add -= SKIN_SMOOTH*0.9*(y0-yb)*skinMask(rgb2hsv(clamp(c,0.,1.)));
  }
  if (SHARPNESS != 0.) {
    float a = 0., w = 0.;
    for (int i=-2;i<=2;i++) for (int j=-2;j<=2;j++) { float k = exp(-float(i*i+j*j)/(2.*sharpSigma*sharpSigma));
      a += k*dot(texture2D(tex, v + vec2(float(i),float(j))*px).rgb, LUMA); w += k; }
    add += SHARPNESS*2.*clamp(y0 - a/w, -0.08, 0.08);
  }
  c = clamp(c + add, 0., 1.);
  if (VIGNETTE != 0.) {
    float r = length((v-0.5)*vec2(aspect,1.)) / (0.5*length(vec2(aspect,1.)));
    c *= 1. + VIGNETTE*0.85*smoothstep(VIG_MID, VIG_MID + 0.05 + 0.6*VIG_FEATHER, r);
  }
  gl_FragColor = vec4(color(c), 1.);
}`;

export function createRenderer(canvas) {
  const gl = canvas.getContext("webgl", { alpha: false, antialias: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  const prog = (fs) => {
    const p = gl.createProgram();
    for (const [t, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, "p"); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error("шейдер не собрался: " + (gl.getProgramInfoLog(p) || "без пояснения"));
    const u = {};
    return { p, u: (n) => u[n] ??= gl.getUniformLocation(p, n) };
  };
  const P = { frame: prog(FS_FRAME), mix: prog(FS_MIX), down: prog(FS_DOWN), blur: prog(FS_BLUR), grade: prog(FS_GRADE), fx: prog(FS_FX), cut: prog(FS_CUT), pdown: prog(FS_PDOWN), blur4: prog(FS_BLUR4), pbg: prog(FS_PBG), mk: prog(FS_MK) };
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const tex = () => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, val);
    return t;
  };
  const target = () => ({ t: tex(), f: gl.createFramebuffer(), w: 0, h: 0 });
  // таблица кривых: 256 × 2 RGBA (r, g, b, яркость; строка 0 — старший байт, 1 — младший), без сглаживания
  // LUT: (n·n) × 2n RGB (старший и младший байт), без сглаживания; больше предела видеокарты — без LUT
  const lutTs = new Map();   // путь → текстура; не больше 6 (стопка до 3 у ролика и у клипа)
  const lutFail = new Map();   // путь → почему превью не может показать этот LUT (никогда не пропускаем молча: редактор пишет ⚠ на строке)
  const lutTex = (key, L) => {
    const had = lutTs.get(key); if (had && had.L === L) { lutTs.delete(key); lutTs.set(key, had); return had.t; }
    const G = lutGrid(L.n), mx = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    if (G.W > mx || G.H > mx) { lutFail.set(key, `LUT ${L.n}³ не помещается в видеокарту устройства (${G.W}×${G.H} > ${mx})`); return null; }
    if (lutTs.size >= 6) { const [k0, v0] = lutTs.entries().next().value; lutTs.delete(k0); gl.deleteTexture(v0.t); }
    const t0 = had ? had.t : tex(); lutTs.delete(key); lutTs.set(key, { t: t0, L }); gl.bindTexture(gl.TEXTURE_2D, t0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const d = L.tex && L.tv === LUT_TEX_V ? L.tex : lutBytes(L);   // байты текстуры готовит Worker разбора (media.js), иначе (или старая раскладка) — здесь
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, G.W, G.H, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
    if (L.tex) delete L.tex;   // байты уже в видеокарте (и на устройстве) — в памяти не держим; понадобятся — соберутся из L.d
    const er = gl.getError(); if (er) { lutFail.set(key, "Видеокарта не приняла таблицу LUT (ошибка " + er + ")"); lutTs.delete(key); gl.deleteTexture(t0); return null; }
    lutFail.delete(key); return t0;
  };
  let crvT = null, crvKey = "";
  const curveTex = (cv) => {
    const key = JSON.stringify(cv);
    if (crvT && key === crvKey) return crvT;
    crvT ||= tex(); crvKey = key; gl.bindTexture(gl.TEXTURE_2D, crvT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const T = ["r", "g", "b", "l"].map((k) => curveTable(cv[k])), d = new Uint8Array(256 * 2 * 4);
    for (let i = 0; i < 256; i++) for (let c = 0; c < 4; c++) { const v = Math.round(T[c][i] * 65535); d[i * 4 + c] = v >> 8; d[1024 + i * 4 + c] = v & 255; }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
    return crvT;
  };
  const size = (o, w, h) => {
    if (o.w === w && o.h === h) return;
    o.w = w; o.h = h;
    gl.bindTexture(gl.TEXTURE_2D, o.t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, o.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, o.t, 0);
  };
  let src = tex(), srcP = tex();   // кадр и прошлый кадр (смешивание при замедлении)
  const src2 = tex(), A = target(), B = target(), C = target(), D = target(), E = target();
  const F = target(), G = target(), Q1 = target(), Q2 = target(), T1 = target(), T2 = target();
  const BG1 = target(), BG2 = target(), BG3 = target(), BG4 = target(), PB = target(), PM = target();
  const MK1 = target(), MK2 = target(), CU1 = target(), CU2 = target(), MV = target(), PQ1 = target(), PQ2 = target(), cutT = tex(), mtT = tex(), pmT = tex();   // человек и фон
  let tArr = 0, prevOk = false;   // фон клипа (и второго — в наплыве)   // эффекты: кадр, промежуточный, размытый, шлейф
  let trail = [T1, T2];
  let last2 = null, lastFrame2 = null;
  let last = null, lastFrame = null, fr0 = null;
  const small = document.createElement("canvas"), sg = small.getContext("2d", { alpha: false });
  const pass = (pr, to, w, h, input, set) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.f : null); gl.viewport(0, 0, w, h);
    gl.useProgram(pr.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, input); gl.uniform1i(pr.u("tex"), 0);
    set && set(pr); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  return {
    // video: источник (или null — чёрный кадр); out: размер итогового кадра; fr: кадр клипа; g: цвет
    // frame — номер кадра видео (если браузер его сообщает): тот же кадр второй раз в видеокарту не грузим —
    // для 4K это самое дорогое место превью
    // mix — наплыв: { video, sw, sh, fr, frame, w } второго клипа, w — доля второго (0…1)
    canvas, lutFail,
    // заранее в видеокарту (при открытии проекта), чтобы первый кадр с LUT не ждал; свой блок текстур — не мешает кадру
    warmLut(key, L) { gl.activeTexture(gl.TEXTURE7); const t = lutTex(key, L); gl.activeTexture(gl.TEXTURE0); return !!t; },
    lutLimit: () => gl.getParameter(gl.MAX_TEXTURE_SIZE),
    info() { const f = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
      return { highp: !!(f && f.precision > 0), maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE), maxFragVec: gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS), lost: gl.isContextLost(), luts: lutTs.size }; },
    // pfx — эффекты по точкам кадра в этот момент (effects.mjs pfxAt): [{ k, a, d?, bands? }]
    // blend — замедление в превью: мс между кадрами исходника при этой скорости; новый кадр плавно проявляется поверх
    // прошлого за это время (как «смешивание кадров» в Resolve), без рывков на 0,25×. 0 — выкл.
    // ex — человек и фон (docs/PERSON-PLAN.md): { pbg: {matte, blur, dim, desat} — «Размыть фон» по маске человека этого
    // клипа (холст с долей человека в прозрачности, в точках исходника); cuts: [{video, matte, A, a}] — вырезанные люди
    // (A — scene.mjs cutMatrix: исходник → доли кадра); erase: [{video: заплатка RGBA, A, a, rect: [x, y, w, h] в долях исходника}]
    // и pm — маска человека клипа (заплатка уходит под человека) }
    draw(video, sw, sh, out, fr, g, frame, mix, pfx, blend = 0, ex = null) {
      const W = canvas.width, H = canvas.height;
      if (!video || !sw) { last = null; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); return; }
      const fresh = frame == null || last !== video || lastFrame !== frame;
      if (fresh && blend > 0 && frame != null) { prevOk = last === video; const x = srcP; srcP = src; src = x; }   // прошлый кадр сохраняется
      else if (fresh && !(blend > 0)) prevOk = false;
      gl.bindTexture(gl.TEXTURE_2D, src);
      if (fresh) {
        const u0 = performance.now();
        // в видеокарту — кадр размером с превью, а не целый 1080×1920 (или 4K): загрузка кадра — самое дорогое в превью,
        // уменьшает браузер сам (быстро). Сколько точек исходника реально видно на экране — столько и берём.
        fr0 = { ...FRAME_DEFAULT, ...fr };
        const d = Math.min(1, Math.max(out.w / sw, out.h / sh) * (fr0.scale || 1) * Math.max(W / out.w, H / out.h) * 1.05);
        let up = video;
        if (d < 0.85 && sw * sh > 2.3e6) {   // только тяжёлые оригиналы (4K): для копии 1080p у Safari свой быстрый путь
          const dw = Math.max(2, Math.ceil(sw * d)), dh = Math.max(2, Math.ceil(sh * d));
          if (small.width !== dw || small.height !== dh) { small.width = dw; small.height = dh; }
          try { sg.drawImage(video, 0, 0, dw, dh); up = small; } catch {}
        }
        try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, up); } catch { return; }
        if (window.__perfG) { gl.finish(); window.__perfG.push(performance.now() - u0); }
        last = video; lastFrame = frame; tArr = performance.now();
      }
      g = { ...GRADE_DEFAULT, ...g };
      size(A, W, H);
      // фон: исходник «заполнить кадр» в ⅛ размера, размытый по Гауссу (render.py canvas_bg: σ = 1,5…6 % высоты)
      const bgPass = (from, f, w0, h0, T, U) => {
        const w8 = Math.max(2, W >> 3), h8 = Math.max(2, H >> 3), sigma = (0.015 + 0.045 * Math.min(1, Math.max(0, f.bg.a ?? 0.5))) * h8;
        size(T, w8, h8); size(U, w8, h8);
        pass(P.frame, T, w8, h8, from, (p) => {
          gl.uniform2f(p.u("uOut"), out.w, out.h); gl.uniform2f(p.u("uSrc"), w0, h0); gl.uniform2f(p.u("uOff"), 0, 0); gl.uniform2f(p.u("uC"), 1, 0);
          gl.uniform1f(p.u("uS"), Math.max(out.w / w0, out.h / h0)); gl.uniform2f(p.u("uFlip"), f.fh ? 1 : 0, f.fv ? 1 : 0);
          gl.uniform4f(p.u("uStab"), 0, 0, 0, 1); gl.uniform1f(p.u("uFill"), 0); gl.uniform1f(p.u("uBg"), 0); gl.uniform1f(p.u("uA"), 0); gl.uniform3f(p.u("uGain"), 1, 1, 1);
        });
        pass(P.blur, U, w8, h8, T.t, (p) => { gl.uniform2f(p.u("dir"), 1 / w8, 0); gl.uniform1f(p.u("sigma"), sigma); });
        pass(P.blur, T, w8, h8, U.t, (p) => { gl.uniform2f(p.u("dir"), 0, 1 / h8); gl.uniform1f(p.u("sigma"), sigma); });
      };
      const framePass = (to, from, f, w0, h0, T = BG1, U = BG2) => {
        f = { ...FRAME_DEFAULT, ...f }; const th = -f.rot * Math.PI / 180;
        const bg = f.bg && !(f.stab && f.stab[4]) ? f.bg : null;
        if (bg && bg.kind !== "color") bgPass(from, f, w0, h0, T, U);
        pass(P.frame, to, W, H, from, (p) => {
          gl.uniform1f(p.u("uBg"), !bg ? 0 : bg.kind === "color" ? 2 : 1);
          if (bg && bg.kind === "color") { const c = parseInt((bg.color || "#000000").slice(1), 16); gl.uniform3f(p.u("uBgC"), (c >> 16 & 255) / 255, (c >> 8 & 255) / 255, (c & 255) / 255); }
          else if (bg) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T.t); gl.uniform1i(p.u("bgT"), 1); gl.activeTexture(gl.TEXTURE0); }
          gl.uniform2f(p.u("uOut"), out.w, out.h); gl.uniform2f(p.u("uSrc"), w0, h0);
          gl.uniform2f(p.u("uOff"), f.x * out.w, f.y * out.h); gl.uniform2f(p.u("uC"), Math.cos(th), Math.sin(th));
          gl.uniform1f(p.u("uS"), Math.max(out.w / w0, out.h / h0) * (f.scale || 1));
          gl.uniform2f(p.u("uFlip"), f.fh ? 1 : 0, f.fv ? 1 : 0);
          const st = f.stab; gl.uniform4f(p.u("uStab"), st ? st[0] * w0 : 0, st ? st[1] * h0 : 0, st ? st[2] : 0, st ? st[3] : 1);
          gl.uniform1f(p.u("uFill"), st && st[4] && !f.alpha ? 1 : 0); gl.uniform1f(p.u("uA"), f.alpha ? 1 : 0);
          const gn = !f.alpha && f.gain; gl.uniform3f(p.u("uGain"), gn ? gn[0] : 1, gn ? gn[1] : 1, gn ? gn[2] : 1);
        });
      };
      framePass(A, src, fr, sw, sh);
      let base = A;
      if (blend > 0 && prevOk) {   // смешивание кадров при замедлении: прошлый → новый за время одного кадра исходника
        const w = Math.min(1, (performance.now() - tArr) / blend);
        if (w < 1) {
          size(PB, W, H); size(PM, W, H);
          framePass(PB, srcP, fr, sw, sh);
          pass(P.mix, PM, W, H, PB.t, (p) => { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, A.t); gl.uniform1i(p.u("tex2"), 1); gl.uniform1f(p.u("w"), w); gl.activeTexture(gl.TEXTURE0); });
          base = PM;
        }
      }
      if (mix && mix.video && mix.sw) {   // наплыв: второй клип в своём кадре, потом смесь
        gl.bindTexture(gl.TEXTURE_2D, src2);
        let ok = true;
        if (mix.frame == null || last2 !== mix.video || lastFrame2 !== mix.frame) {
          try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mix.video); last2 = mix.video; lastFrame2 = mix.frame; } catch { ok = false; }
        }
        if (ok) {
          size(D, W, H); size(E, W, H);
          framePass(D, src2, mix.fr, mix.sw, mix.sh, BG3, BG4);
          pass(P.mix, E, W, H, A.t, (p) => { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, D.t); gl.uniform1i(p.u("tex2"), 1); gl.uniform1f(p.u("w"), Math.min(1, Math.max(0, mix.w))); gl.activeTexture(gl.TEXTURE0); });
          base = E;
        }
      }
      const up = (t, img) => { gl.bindTexture(gl.TEXTURE_2D, t); try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); return true; } catch { return false; } };
      const pb = ex && ex.pbg;
      if (pb && pb.matte && ((pb.blur || 0) > 0 || (pb.dim || 0) > 0 || (pb.desat || 0) > 0) && up(mtT, pb.matte)) {   // «Размыть фон»
        size(MV, W, H);
        framePass(MV, mtT, { ...fr, bg: null, alpha: true }, sw, sh);   // маска — тем же кадром, что и видео
        const hq = 192, wq = Math.max(2, Math.round(hq * W / H));
        size(PQ1, wq, hq); size(PQ2, wq, hq);
        pass(P.pdown, PQ1, wq, hq, base.t, (p) => { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, MV.t); gl.uniform1i(p.u("mv"), 1); gl.activeTexture(gl.TEXTURE0);
          gl.uniform2f(p.u("px"), 1 / W, 1 / H); gl.uniform2f(p.u("fp"), W / wq, H / hq); });
        const sg = Math.max(0.3, 6 * (pb.blur || 0));
        pass(P.blur4, PQ2, wq, hq, PQ1.t, (p) => { gl.uniform2f(p.u("dir"), 1 / wq, 0); gl.uniform1f(p.u("sigma"), sg); });
        pass(P.blur4, PQ1, wq, hq, PQ2.t, (p) => { gl.uniform2f(p.u("dir"), 0, 1 / hq); gl.uniform1f(p.u("sigma"), sg); });
        const to = base === CU1 ? CU2 : CU1; size(to, W, H);
        pass(P.pbg, to, W, H, base.t, (p) => { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, MV.t); gl.uniform1i(p.u("mv"), 1);
          gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, PQ1.t); gl.uniform1i(p.u("bl"), 2); gl.activeTexture(gl.TEXTURE0);
          gl.uniform1f(p.u("blur"), pb.blur || 0); gl.uniform1f(p.u("dim"), pb.dim || 0); gl.uniform1f(p.u("desat"), pb.desat || 0); });
        base = to;
      }
      // заплатки «Убрать предмет» (сначала — это починка самого кадра), потом вырезанные люди — поверх фона, до цвета
      const pmOk = !!(ex && ex.erase && ex.erase.length && ex.pm && up(pmT, ex.pm));
      for (const c of [...((ex && ex.erase) || []).map((x) => ({ ...x, sa: true, pr: pmOk })), ...((ex && ex.cuts) || [])]) {
        if (!c.video || !c.A || !(c.a > 0.001) || !up(cutT, c.video)) continue;
        const hasM = !!(c.matte && up(mtT, c.matte)), [a, b, cc, d, e, f] = c.A, det = a * d - b * cc;
        if (Math.abs(det) < 1e-9) continue;
        const ia = d / det, ib = -b / det, ic = -cc / det, id = a / det, ie = -(ia * e + ic * f), iff = -(ib * e + id * f);
        const to = base === CU1 ? CU2 : CU1; size(to, W, H);
        pass(P.cut, to, W, H, base.t, (p) => { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, cutT); gl.uniform1i(p.u("src"), 1);
          gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, mtT); gl.uniform1i(p.u("mt"), 2); gl.activeTexture(gl.TEXTURE0);
          gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, pmT); gl.uniform1i(p.u("pm"), 3); gl.activeTexture(gl.TEXTURE0);
          gl.uniformMatrix3fv(p.u("Mi"), false, [ia, ib, 0, ic, id, 0, ie, iff, 1]); gl.uniform1f(p.u("a"), c.a); gl.uniform1f(p.u("useMt"), hasM ? 1 : 0);
          gl.uniform1f(p.u("useSa"), c.sa ? 1 : 0); gl.uniform1f(p.u("usePm"), c.pr ? 1 : 0); const R = c.rect || [0, 0, 1, 1]; gl.uniform4f(p.u("pmR"), R[0], R[1], R[2], R[3]); });
        base = to;
      }
      if (g.clarity || g.skin_smooth) {
        const w8 = Math.max(1, W >> 3), h8 = Math.max(1, H >> 3), sigma = Math.max(0.5, 0.012 * H / 8);
        size(B, w8, h8); size(C, w8, h8);
        pass(P.down, B, w8, h8, base.t, (p) => gl.uniform2f(p.u("px"), 1 / W, 1 / H));
        pass(P.blur, C, w8, h8, B.t, (p) => { gl.uniform2f(p.u("dir"), 1 / w8, 0); gl.uniform1f(p.u("sigma"), sigma); });
        pass(P.blur, B, w8, h8, C.t, (p) => { gl.uniform2f(p.u("dir"), 0, 1 / h8); gl.uniform1f(p.u("sigma"), sigma); });
      }
      const fx = pfx && pfx.length ? pfx : null;
      if (fx) size(F, W, H);
      pass(P.grade, fx ? F : null, W, H, base.t, (p) => {
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, B.t); gl.uniform1i(p.u("blur"), 1);
        gl.uniform1fv(p.u("g[0]"), KEYS.map((k) => +g[k] || 0));
        const hs = HSL_BANDS.flatMap((b) => (g.hsl && g.hsl[b]) || [0, 0, 0]);
        gl.uniform3fv(p.u("hsl[0]"), hs); gl.uniform1f(p.u("useHsl"), hs.some(Boolean) ? 1 : 0);
        gl.uniform1f(p.u("aspect"), W / H); gl.uniform1f(p.u("sharpSigma"), Math.max(0.7, H / 1600)); gl.uniform2f(p.u("px"), 1 / W, 1 / H);
        const wh = wheelsOn(g); gl.uniform1f(p.u("useWh"), wh ? 1 : 0);
        if (wh) for (const [k, u] of [["lift", "wL"], ["gamma", "wG"], ["gain", "wK"]]) gl.uniform3fv(p.u(u), wheelRGB(g.wheels[k]));
        const cu = curvesOn(g); gl.uniform1f(p.u("useCrv"), cu ? 1 : 0);
        if (cu) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, curveTex(g.curves)); gl.uniform1i(p.u("crv"), 2); gl.activeTexture(gl.TEXTURE0); }
        const ls = []; for (const l of lutsOn(g)) { const L = cubes.get(l.path), t = L && lutTex(l.path, L); if (t) ls.push({ l, L, t }); }   // не загружен — пропуск
        gl.uniform1f(p.u("useLut"), ls.length);
        if (ls.length) { const z = [0, 1, 2], at = (i) => ls[Math.min(i, ls.length - 1)];
          z.forEach((i) => { gl.activeTexture(gl.TEXTURE3 + i); gl.bindTexture(gl.TEXTURE_2D, at(i).t); gl.uniform1i(p.u("lutT" + i), 3 + i); });
          gl.activeTexture(gl.TEXTURE0);
          gl.uniform1fv(p.u("lutN[0]"), z.map((i) => at(i).L.n)); gl.uniform1fv(p.u("lutK[0]"), z.map((i) => at(i).l.k ?? 1)); gl.uniform1fv(p.u("lutPre[0]"), z.map((i) => (at(i).l.pre ? 1 : 0)));
          gl.uniform3fv(p.u("lutLo[0]"), z.flatMap((i) => at(i).L.lo)); gl.uniform3fv(p.u("lutHi[0]"), z.flatMap((i) => at(i).L.hi));
          gl.uniform2fv(p.u("lutGs[0]"), z.flatMap((i) => { const G = lutGrid(at(i).L.n); return [G.cols, G.rows]; })); }
      });
      if (!fx) return;
      let MK = null;
      if (fx.some((e) => e.only)) {   // маска «человек в кадре»: свой человек клипа + вырезанные люди
        size(MK1, W, H); size(MK2, W, H); MK = MK1;
        const mm = ex && ex.mk && ex.mk.matte;
        if (mm && up(mtT, mm)) framePass(MK1, mtT, { ...fr, bg: null, alpha: true }, sw, sh);
        else { gl.bindFramebuffer(gl.FRAMEBUFFER, MK1.f); gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
        for (const c of (ex && ex.cuts) || []) {
          if (!c.matte || !c.A || !(c.a > 0.001) || !up(mtT, c.matte)) continue;
          const [a, b, cc, d, e, f] = c.A, det = a * d - b * cc; if (Math.abs(det) < 1e-9) continue;
          const ia = d / det, ib = -b / det, ic = -cc / det, id = a / det, ie = -(ia * e + ic * f), iff = -(ib * e + id * f);
          const to = MK === MK1 ? MK2 : MK1;
          pass(P.mk, to, W, H, MK.t, (p) => { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, mtT); gl.uniform1i(p.u("mt"), 1); gl.activeTexture(gl.TEXTURE0);
            gl.uniformMatrix3fv(p.u("Mi"), false, [ia, ib, 0, ic, id, 0, ie, iff, 1]); gl.uniform1f(p.u("a"), c.a); });
          MK = to;
        }
      }
      let cur = F;
      fx.forEach((e, i) => {
        const lastOne = i === fx.length - 1;
        if (e.k <= 1 || e.k === 15) {   // сияние, размытие, дымка: копия в ¼ размера, размытая (σ = 2 % высоты кадра)
          const w4 = Math.max(1, W >> 2), h4 = Math.max(1, H >> 2), sg = Math.max(0.5, 0.005 * H);
          size(Q1, w4, h4); size(Q2, w4, h4);
          pass(P.down, Q1, w4, h4, cur.t, (p) => gl.uniform2f(p.u("px"), 0.5 / W, 0.5 / H));
          pass(P.blur, Q2, w4, h4, Q1.t, (p) => { gl.uniform2f(p.u("dir"), 1 / w4, 0); gl.uniform1f(p.u("sigma"), sg); });
          pass(P.blur, Q1, w4, h4, Q2.t, (p) => { gl.uniform2f(p.u("dir"), 0, 1 / h4); gl.uniform1f(p.u("sigma"), sg); });
        }
        let to = lastOne ? null : (cur === F ? G : F);
        if (e.k === 3) { size(trail[0], W, H); size(trail[1], W, H); to = trail[0]; }
        pass(P.fx, to, W, H, cur.t, (p) => {
          gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, Q1.t); gl.uniform1i(p.u("blr"), 1);
          gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, trail[1].t); gl.uniform1i(p.u("prev"), 2); gl.activeTexture(gl.TEXTURE0);
          gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, MK ? MK.t : mtT); gl.uniform1i(p.u("pmk"), 3); gl.activeTexture(gl.TEXTURE0);
          gl.uniform1f(p.u("only"), MK && e.only ? (e.only === "person" ? 1 : -1) : 0);
          gl.uniform1i(p.u("k"), e.k); gl.uniform1f(p.u("a"), e.a); gl.uniform1f(p.u("d"), e.d || 0); gl.uniform1f(p.u("aspect"), H / W);
          gl.uniform2f(p.u("px"), 1 / W, 1 / H); gl.uniform1f(p.u("ph"), e.ph || 0); gl.uniform1f(p.u("sx"), e.sx || 1);
          const m = e.m || [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; gl.uniformMatrix3fv(p.u("hm"), false, [m[0][0], m[1][0], m[2][0], m[0][1], m[1][1], m[2][1], m[0][2], m[1][2], m[2][2]]);
          const b = new Float32Array(18); (e.bands || []).forEach((x, j) => b.set(x, j * 3)); gl.uniform3fv(p.u("bands[0]"), b);
        });
        if (e.k === 3) {   // шлейф: итог запоминается для следующего кадра
          const done = trail[0]; trail = [trail[1], done];   // trail[1] — прошлый кадр для следующего раза
          if (lastOne) { pass(P.mix, null, W, H, done.t, (p) => { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, done.t); gl.uniform1i(p.u("tex2"), 1); gl.uniform1f(p.u("w"), 0); gl.activeTexture(gl.TEXTURE0); }); return; }
          cur = done; return;
        }
        if (!lastOne) cur = to;
      });
    },
  };
}

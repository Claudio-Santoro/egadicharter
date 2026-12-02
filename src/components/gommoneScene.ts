/* Scena WebGL di "Chi siamo": il mare della foto resta fermo, il gommone arriva legato allo scroll e spinge
   l'acqua. Caricata con import() solo quando la sezione si avvicina: three non entra nel bundle iniziale.

   Livelli (tutti dalla foto, vedi scripts/gommone-asset.py), in coordinate della foto (0..1, y verso il basso):
   - mare: il mare senza gommone, ombra e scia
   - gommone: ritagliato, con trasparenza
   - fx: R = schiuma della foto attorno allo scafo, G = ombra sul fondale, B = forma dello scafo
   Simulazione: onda 2D su render target in ping-pong (R = altezza ora, G = altezza prima, B = schiuma che si
   deposita e svanisce). Lo scafo che si sposta spinge l'acqua: da sola nasce l'onda a V di prua e la scia. */
import {
  Camera,
  HalfFloatType,
  LinearFilter,
  Mesh,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Texture,
  TextureLoader,
  Vector2,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three'

const SIM_W = 256
const SIM_H = 205 // 5:4 come la foto
const PASSO = 1 / 60 // la simulazione va a passi fissi

const vert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`

const simFrag = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uPrima;   // R altezza, G altezza al passo prima, B schiuma
uniform sampler2D uFx;
uniform vec2 uTexel;
uniform float uBarca;       // spostamento del gommone ora (in larghezze di foto)
uniform float uBarcaPrima;  // e al passo prima
uniform float uCrociera;    // velocità finta da fermo: il gommone "naviga" sul posto
uniform float uTempo;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
  // vUv qui è (x, y verso il basso): tutte le texture sono caricate senza flipY
  vec2 uv = vUv;
  vec4 c = texture2D(uPrima, uv);
  float n = texture2D(uPrima, uv + vec2(uTexel.x, 0.0)).r + texture2D(uPrima, uv - vec2(uTexel.x, 0.0)).r
          + texture2D(uPrima, uv + vec2(0.0, uTexel.y)).r + texture2D(uPrima, uv - vec2(0.0, uTexel.y)).r;
  float h = (n * 0.5 - c.g) * 0.986;
  // ai bordi l'acqua assorbe le onde (fascia che smorza sempre di più verso il bordo): senza, il bordo fa da
  // parete e le onde tornano indietro. Restano solo quelle che partono dal gommone
  float dBordo = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
  float spugna = smoothstep(0.0, 0.18, dBordo);
  h *= mix(0.82, 1.0, spugna * spugna);

  // lo scafo spinge: quanto acqua occupa ora meno quanto ne occupava prima (con la crociera finta da fermo)
  vec2 q = uv - vec2(uBarca, 0.0);
  float ora = texture2D(uFx, q).b;
  float prima = texture2D(uFx, uv - vec2(uBarcaPrima + uCrociera, 0.0)).b;
  h += clamp(ora - prima, -0.25, 0.25) * 0.35; // prua che alza l'acqua, poppa che la lascia scendere


  // elica: acqua che ribolle dietro il motore
  float poppa = exp(-pow((q.x - 0.84) / 0.04, 2.0) - pow((q.y - 0.494) / 0.035, 2.0));
  h += poppa * (hash(uv * 512.0 + uTempo) - 0.5) * 0.12;

  // schiuma: dietro il motore, lungo i fianchi dove lo scafo taglia l'acqua, e sulle creste ripide
  float bordo = min(length(vec2(dFdx(ora), dFdy(ora))) * 2.0, 1.0);
  float fianchi = bordo * smoothstep(0.55, 0.15, q.x) * smoothstep(0.08, 0.12, q.x);
  float corsa = clamp(abs(uBarca - uBarcaPrima) / 0.02, 0.0, 1.0); // 0 fermo, 1 a tutta
  float creste = smoothstep(0.12, 0.3, abs(h));
  float s = c.b * 0.982 + (poppa * 0.05 + fianchi * 0.12 * corsa + fianchi * 0.01) + creste * 0.01;
  gl_FragColor = vec4(h, c.r, min(s, 1.0), 1.0);
}
`

const compFrag = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uSim;
uniform sampler2D uMare;
uniform sampler2D uGommone;
uniform sampler2D uFx;
uniform vec2 uCornice;      // px
uniform float uFotoSx;      // bordo sinistro della foto a fine corsa (px)
uniform float uFotoW;       // larghezza della foto (px); altezza = cornice
uniform float uBarca;       // spostamento del gommone (larghezze di foto)
uniform float uVel;         // 0..1 quanto corre
uniform float uTempo;
uniform vec2 uSimTexel;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 3.1) * 0.3 + noise(p * 4.3 + 7.7) * 0.15; }

void main() {
  vec2 px = vec2(vUv.x, 1.0 - vUv.y) * uCornice;
  vec2 uv = vec2((px.x - uFotoSx) / uFotoW, px.y / uCornice.y);
  // il mare arriva fino ai bordi della cornice: dove la foto finisce prima (su desktop, a sinistra) continua
  // specchiata, così non c'è una riga. La barca resta sulle coordinate vere (fuori dalla foto è trasparente)
  vec2 q0 = uv;
  uv.x = uv.x < 0.0 ? -uv.x : (uv.x > 1.0 ? 2.0 - uv.x : uv.x);

  // pendenza dell'acqua -> rifrazione del fondale e riflessi sulle creste
  float hx = texture2D(uSim, uv + vec2(uSimTexel.x, 0.0)).r - texture2D(uSim, uv - vec2(uSimTexel.x, 0.0)).r;
  float hy = texture2D(uSim, uv + vec2(0.0, uSimTexel.y)).r - texture2D(uSim, uv - vec2(0.0, uSimTexel.y)).r;
  vec2 g = vec2(hx, hy);
  vec2 rifr = g * 0.035;

  vec3 col = texture2D(uMare, uv + rifr).rgb;
  // il sole viene dal basso (l'ombra è sopra lo scafo): le facce rivolte verso il sole si schiariscono appena
  // e sulle creste più ripide brilla un riflesso
  vec3 nrm = normalize(vec3(-g * 6.0, 1.0));
  float luce = dot(nrm, normalize(vec3(0.15, 0.6, 1.0)));
  col *= 1.0 + clamp((luce - 0.85) * 0.9, -0.07, 0.12);
  col += vec3(1.0, 0.99, 0.95) * pow(max(luce, 0.0), 60.0) * 0.35 * smoothstep(0.004, 0.02, length(g));

  // tutto ciò che viaggia con il gommone
  vec2 q = q0 - vec2(uBarca, 0.0);
  float t = uTempo;
  // dondolio: pochi decimi di grado attorno al centro, un filo di più quando corre
  float ang = (sin(t * 0.9) * 0.0018 + sin(t * 2.3) * 0.0009 * uVel);
  vec2 c0 = vec2(0.45, 0.494);
  vec2 d = (q - c0) * vec2(1.25, 1.0);
  vec2 qb = c0 + vec2(d.x * cos(ang) - d.y * sin(ang), d.x * sin(ang) + d.y * cos(ang)) / vec2(1.25, 1.0);
  qb.y += sin(t * 1.4) * 0.0006;

  // ombra sul fondale: si muove con la barca e si piega con l'acqua
  float ombra = texture2D(uFx, qb + rifr * 1.5).g;
  col *= 1.0 - ombra * vec3(0.95, 0.85, 0.75);

  // schiuma della foto (scia e fianchi) che ribolle: deformata da un rumore che scorre via dalla barca
  vec2 sp = q * vec2(26.0, 20.0);
  vec2 deriva = vec2(fbm(sp + vec2(t * 1.3, 0.0)), fbm(sp + vec2(5.2, t * 0.9))) - 0.5;
  float fFoto = texture2D(uFx, q + deriva * 0.012).r;
  float bolle = smoothstep(0.25, 0.75, fbm(q * vec2(90.0, 72.0) + vec2(t * 2.2, t * 0.4)));
  fFoto *= mix(0.65, 1.15, bolle) * (1.0 + uVel * 0.35);

  // schiuma della simulazione: lasciata dove la barca è passata, sfrangiata
  float fSim = texture2D(uSim, uv).b;
  float trama = fbm(uv * vec2(140.0, 112.0) + vec2(t * 0.6, 0.0));
  fSim = smoothstep(0.15, 0.95, fSim * (0.55 + trama));

  float schiuma = clamp(fFoto + fSim * 0.85, 0.0, 1.0);
  col = mix(col, vec3(0.96, 0.98, 0.98), schiuma);

  vec4 b = texture2D(uGommone, qb);
  col = mix(col, b.rgb, b.a);

  gl_FragColor = vec4(col, 1.0);
}
`

/** cubic-bezier come in CSS: dato x (tempo) trova y */
function bezier(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by
  return (x: number) => {
    let t = x
    for (let i = 0; i < 8; i++) {
      const fx = ((ax * t + bx) * t + cx) * t - x
      const d = (3 * ax * t + 2 * bx) * t + cx
      if (Math.abs(fx) < 1e-5 || d === 0) break
      t -= fx / d
    }
    t = Math.min(1, Math.max(0, t))
    return ((ay * t + by) * t + cy) * t
  }
}
const curva = bezier(0.3, 0.55, 0.45, 1) // la stessa del CSS

function carica(loader: TextureLoader, url: string) {
  return new Promise<Texture>((ok, ko) => loader.load(url, (tx) => {
    tx.flipY = false
    tx.minFilter = LinearFilter
    tx.generateMipmaps = false
    tx.needsUpdate = true
    ok(tx)
  }, undefined, ko))
}

type Opzioni = { mare: string; gommone: string; fx: string; onPronta: () => void }

export async function avvia(canvas: HTMLCanvasElement, cornice: HTMLElement, o: Opzioni): Promise<() => void> {
  // il contesto lo chiediamo noi: se non c'è WebGL2 si resta sulla foto senza errori in console
  const context = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'low-power' })
  if (!context || !(context.getExtension('EXT_color_buffer_float') || context.getExtension('EXT_color_buffer_half_float'))) throw new Error('serve WebGL2')
  const renderer = new WebGLRenderer({ canvas, context })
  renderer.setClearColor(0x000000, 0)

  const loader = new TextureLoader()
  let mare: Texture, gommone: Texture, fx: Texture
  try {
    [mare, gommone, fx] = await Promise.all([carica(loader, o.mare), carica(loader, o.gommone), carica(loader, o.fx)])
  } catch (e) {
    renderer.dispose()
    renderer.forceContextLoss()
    throw e
  }

  const rt = () => new WebGLRenderTarget(SIM_W, SIM_H, {
    type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false,
  })
  let a = rt(), b = rt()
  const camera = new Camera()
  const geo = new PlaneGeometry(2, 2)

  const sim = new ShaderMaterial({
    vertexShader: vert, fragmentShader: simFrag,
    uniforms: {
      uPrima: { value: a.texture }, uFx: { value: fx }, uTexel: { value: new Vector2(1 / SIM_W, 1 / SIM_H) },
      uBarca: { value: 0 }, uBarcaPrima: { value: 0 }, uCrociera: { value: 0.0016 }, uTempo: { value: 0 },
    },
  })
  const comp = new ShaderMaterial({
    vertexShader: vert, fragmentShader: compFrag, // colore già premoltiplicato, scritto così com'è
    uniforms: {
      uSim: { value: a.texture }, uMare: { value: mare }, uGommone: { value: gommone }, uFx: { value: fx },
      uCornice: { value: new Vector2() }, uFotoSx: { value: 0 }, uFotoW: { value: 1 },
      uBarca: { value: 0 }, uVel: { value: 0 }, uTempo: { value: 0 }, uSimTexel: { value: new Vector2(1 / SIM_W, 1 / SIM_H) },
    },
  })
  const scenaSim = new Scene().add(new Mesh(geo, sim))
  const scenaComp = new Scene().add(new Mesh(geo, comp))

  // qualità: si abbassa da sola se i fotogrammi tardano (telefoni lenti)
  let dpr = Math.min(window.devicePixelRatio || 1, 2)
  let cw = 0, ch = 0
  function misura() {
    const r = cornice.getBoundingClientRect()
    cw = r.width; ch = r.height
    renderer.setPixelRatio(dpr)
    renderer.setSize(cw, ch, false)
  }
  misura()
  const ro = new ResizeObserver(misura)
  ro.observe(cornice)

  // stesso viaggio del CSS: animation-timeline view(), range cover 12% → cover 58%, da translateX(100cqw)
  function barca() {
    const r = cornice.getBoundingClientRect()
    const vh = window.innerHeight
    const p = (vh - r.top) / (vh + r.height)
    const t = Math.min(1, Math.max(0, (p - 0.12) / 0.46))
    const fotoW = ch * 1.25
    const fineSx = cw / 2 - 0.45 * fotoW
    return { u: ((1 - curva(t)) * (cw - fineSx)) / fotoW, fotoW, fineSx }
  }

  let u = barca().u, uPrima = u
  let acc = 0, tempo = 0, ultimo = performance.now(), vel = 0
  let raf = 0, visibile = false, prima = true
  let lenti = 0, durataMedia = 16

  function fotogramma(ora: number) {
    raf = 0
    const dt = Math.min((ora - ultimo) / 1000, 0.1)
    ultimo = ora
    tempo += dt
    durataMedia = durataMedia * 0.95 + dt * 1000 * 0.05
    if (durataMedia > 24 && dpr > 0.75) {
      if (++lenti > 90) { dpr = Math.max(0.75, dpr - 0.5); misura(); lenti = 0 }
    } else lenti = 0

    const m = barca()
    const uNuovo = m.u
    // passi fissi; la barca avanza a pezzi uguali fra un passo e l'altro (niente strappi nella simulazione)
    acc += dt
    const passi = Math.min(4, Math.floor(acc / PASSO))
    acc -= passi * PASSO
    for (let i = 1; i <= passi; i++) {
      const uPasso = u + ((uNuovo - u) * i) / passi
      sim.uniforms.uPrima.value = a.texture
      sim.uniforms.uBarca.value = uPasso
      sim.uniforms.uBarcaPrima.value = uPrima
      sim.uniforms.uTempo.value = tempo + i * PASSO
      renderer.setRenderTarget(b)
      renderer.render(scenaSim, camera)
      ;[a, b] = [b, a]
      uPrima = uPasso
    }
    if (passi) {
      vel = vel * 0.85 + Math.min(Math.abs(uNuovo - u) / (passi * PASSO) / 1.5, 1) * 0.15
      u = uNuovo
    }

    comp.uniforms.uSim.value = a.texture
    comp.uniforms.uCornice.value.set(cw, ch)
    comp.uniforms.uFotoSx.value = m.fineSx
    comp.uniforms.uFotoW.value = m.fotoW
    comp.uniforms.uBarca.value = u
    comp.uniforms.uVel.value = vel
    comp.uniforms.uTempo.value = tempo
    renderer.setRenderTarget(null)
    renderer.render(scenaComp, camera)

    if (prima) { prima = false; o.onPronta() }
    if (visibile && !document.hidden) raf = requestAnimationFrame(fotogramma)
  }

  function riprendi() {
    if (!raf && visibile && !document.hidden) { ultimo = performance.now(); raf = requestAnimationFrame(fotogramma) }
  }
  // shader compilati, texture caricate in GPU e primo fotogramma disegnato adesso, mentre la sezione è ancora
  // lontana: altrimenti lo farebbe il primo fotogramma visibile, in mezzo allo scroll (scatto di quasi un secondo)
  for (const tx of [mare, gommone, fx]) renderer.initTexture(tx)
  renderer.compile(scenaSim, camera)
  renderer.compile(scenaComp, camera)
  fotogramma(performance.now())

  const io = new IntersectionObserver(([e]) => { visibile = e.isIntersecting; riprendi() })
  io.observe(cornice)
  document.addEventListener('visibilitychange', riprendi)

  return () => {
    cancelAnimationFrame(raf)
    io.disconnect()
    ro.disconnect()
    document.removeEventListener('visibilitychange', riprendi)
    a.dispose(); b.dispose(); geo.dispose(); sim.dispose(); comp.dispose()
    mare.dispose(); gommone.dispose(); fx.dispose()
    renderer.dispose()
    renderer.forceContextLoss() // il contesto è nostro: liberalo subito, non al garbage collector
  }
}

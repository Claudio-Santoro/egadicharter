# Prompt: in Chi siamo si muove solo il gommone, il mare resta fermo

> Da incollare in una nuova sessione di Claude Code, aperta nella root del repo `egadicharter`,
> in auto mode.

---

## Modalità di lavoro

Lavora in autonomia: dove c'è una scelta, prendi tu la migliore e scrivila nel riepilogo
finale con il perché. Ti fermi una volta sola, alla consegna, per mostrarmi i fotogrammi
prima del merge. Lavora sul branch `feat/gommone-animato` partendo da `main`. Fai i commit
in italiano. Non fare push: lo faccio io (la chiave SSH ha la passphrase).

## Cosa c'è oggi

- Sezione "Chi siamo" (`id="noi"`): `src/components/AboutBlock.tsx` +
  `src/components/AboutBlock.module.css`. Foto: `public/images/chi-siamo.jpg` (1000×800, 5:4),
  percorso in `src/data/site.tsx` (`chiSiamoImmagine`).
- La foto è una ripresa da drone, dall'alto: gommone grigio con il ponte in teak, **prua a
  sinistra, motore a destra**, su acqua turchese trasparente. Il gommone va più o meno dal 10%
  all'80% della larghezza e dal 34% al 65% dell'altezza. A destra del motore c'è la scia
  bianca; lungo i fianchi un filo di schiuma; sul fondale, in alto a sinistra, l'ombra scura
  dello scafo.
- Oggi si muove **tutta la foto**: animazione CSS legata allo scroll (`animation-timeline:
  view()`, `animation-range: cover 12% cover 58%`, keyframe `arriva` da `translateX(100cqw)`),
  con curva che rallenta alla fine. A fine corsa il centro del gommone (45% della foto) sta al
  centro della cornice.
- Sfumature: la cornice `.media` ha una maschera sopra/sotto (`--sfuma-y`) e su desktop anche a
  destra; la foto porta con sé una maschera ovale a sinistra. Leggi i commenti nel CSS:
  spiegano ogni scelta.

## Cosa voglio

1. **Il mare resta fermo.** Lo sfondo d'acqua non si muove durante lo scroll.
2. **Si muove solo il gommone**, ritagliato dalla foto, con lo stesso viaggio di oggi: arriva da
   destra (nella sua direzione di marcia), legato allo scroll, rallenta e si ferma al centro;
   tornando su, torna indietro.
3. **L'acqua reagisce a prua e a poppa**: a prua un'onda/baffo di schiuma che si apre ai lati,
   a poppa la scia bianca del motore che ribolle e si allunga dietro. Devono sembrare acqua
   vera della stessa foto, non effetti disegnati sopra.
4. L'ombra dello scafo sul fondale viaggia con il gommone (altrimenti resta un'ombra ferma senza
   barca).

**Fotogramma finale**: a gommone fermo, la sezione deve sembrare la foto di oggi a fine corsa,
stesse sfumature, stessa inquadratura. Lo confronti affiancato con lo stato attuale.

## Come (suggerito, decidi tu i dettagli)

### Asset, da preparare una volta sola con uno script in `scripts/`

- **Gommone ritagliato**: PNG con trasparenza, bordi puliti (tubolari grigi contro acqua
  chiara: attenzione agli aloni turchesi). Strumenti possibili: `rembg` (pip) o
  `@imgly/background-removal-node`, poi ritocco della maschera. Escludi dal ritaglio la schiuma.
- **Mare senza gommone** (clean plate): togli gommone, ombra e scia dalla foto. Prima scelta:
  inpainting locale (es. `iopaint` con LaMa). Se il risultato ha macchie, ricostruisci
  l'area con pezzi di acqua pulita della stessa foto (fasce in alto e in basso), raccordati
  morbidi. Niente ripetizioni visibili.
- **Ombra**: ricavala dalla foto (differenza tra foto e clean plate) come livello separato,
  morbido, che si muove con la barca; oppure un'ombra sintetica sfocata con la stessa forma.
- **Schiuma di prua e di poppa**: estrai la schiuma bianca della foto (scia a destra del
  motore, schiuma lungo i fianchi) come PNG con trasparenza (chiave sulla luminosità), in 2–3
  pezzi da animare separatamente.
- Formato finale: WebP con trasparenza (fallback non serve: tutti i browser lo supportano).
  Peso totale degli asset nuovi ≤ al doppio di `chi-siamo.jpg` (230 KB). `ffmpeg` è
  installato; in `node_modules` non c'è `sharp`: se ti serve, installalo solo come
  dipendenza dello script, non del sito.
- Tieni `chi-siamo.jpg` nel repo (serve anche altrove? controlla con grep prima di toccarla).

### Animazione: three.js, il più realistica possibile

L'animazione la fai con **three.js** (WebGL), non con il CSS: voglio che l'acqua reagisca al
gommone come acqua vera.

**Scena** (camera ortografica dall'alto, come il drone; il canvas riempie la cornice `.media`):

- **Mare**: un piano con la texture del clean plate, fermo. Un fragment shader ci applica la
  **rifrazione** (distorsione della texture del fondale) data da un campo di onde: il mare non
  si sposta, ma dove passa la barca l'acqua si increspa e il fondale sotto ondeggia. Lontano dalla
  barca l'acqua resta com'è nella foto (al massimo un tremolio dei riflessi appena percepibile).
- **Onde della barca**: simulazione di altezza dell'acqua su render target in ping-pong (onda
  2D che si propaga e si smorza), in cui lo scafo in movimento "spinge" l'acqua. Così nascono da
  sole l'onda di prua che si apre a V (scia di Kelvin, ~19° per lato) e le onde che si
  allargano dietro. Se la simulazione non regge su telefono, usa un campo analitico della scia
  di Kelvin calcolato nello shader dalla posizione e velocità della barca.
- **Schiuma**: a prua (baffo bianco che si apre ai lati) e a poppa (acqua bianca che ribolle
  dietro il motore e si allunga in scia). Mescola le texture di schiuma ritagliate dalla foto
  con rumore animato nello shader, così non si ripete mai uguale. La schiuma si deposita sul
  mare dove la barca è passata e svanisce piano (accumulo in un render target che decade).
- **Gommone**: un quad con la texture ritagliata (alpha), più un leggero beccheggio/rollio
  (pochi decimi di grado, poche frazioni di pixel) mentre corre e un dondolio lentissimo da
  fermo.
- **Ombra**: un quad sfocato sul fondale, spostato come nella foto (in alto a sinistra), che
  segue la barca e si deforma con la rifrazione.

**Movimento** (stesso viaggio di oggi):

- Progresso letto dallo scroll in JS con la stessa regola di oggi (equivalente di
  `view()` con range `cover 12% cover 58%`) e la stessa curva `cubic-bezier(.3, .55, .45, 1)`:
  arriva da destra fuori cornice, rallenta, si ferma al centro; tornando su, torna indietro
  (e le onde vanno nel verso giusto: la velocità è la derivata del progresso, anche negativa).
- Velocità alta = più schiuma e onde più ampie; da ferma resta una scia corta e viva.
- Ascolta lo scroll in modo passivo e disegna con `requestAnimationFrame`.

**Integrazione nel sito**:

- `three` come dipendenza, importato **dinamicamente** (`import()` in un chunk a parte) solo
  quando la sezione si avvicina allo schermo (`IntersectionObserver` con margine). Importa solo
  i moduli che servono, niente addon inutili. Budget: chunk three + scena ≤ 160 KB gzip;
  scrivi il peso reale nel riepilogo.
- **SSR e fallback**: lato server e finché WebGL non è pronto si vede la soluzione CSS di oggi
  (foto intera con il suo movimento). Quando la scena ha disegnato il primo fotogramma, il
  canvas compare sopra con una dissolvenza e la foto sotto si nasconde. Niente WebGL, errore di
  caricamento o `prefers-reduced-motion: reduce` → resta la versione di oggi (con reduce,
  ferma). Nessun `window`/`document` durante il render, tutto in `useEffect`, cleanup completo
  (dispose di geometrie, texture, render target, renderer) quando il componente si smonta.
- **Prestazioni da telefono**: `devicePixelRatio` massimo 2 (1.5 se serve), risoluzione della
  simulazione più bassa del canvas, render loop **fermo** quando la sezione non è visibile o la
  scheda è nascosta. Se gli FPS scendono sotto ~45 per un po', abbassa la qualità da solo
  (meno risoluzione della simulazione) invece di scattare.
- Il contenitore resta `overflow: clip`.

### Sfumature: non toccarle

Le sfumature della cornice (`--sfuma-y`, quella a destra su desktop) restano **identiche, valore
per valore**: ci sono voluti molti giri per toglierle ogni stacco. Il canvas sta dentro
`.media`, quindi la maschera CSS della cornice (statica) lo sfuma già: non animarla. La maschera
ovale a sinistra oggi è sulla foto che si muove: con il mare fermo decidi dove metterla (CSS
statico sul canvas o nello shader) in modo che **a fine corsa** l'aspetto sia quello di oggi e
che durante il viaggio non si veda mai una riga o un bordo del ritaglio. Non cambiare i valori
della curva, solo dove è applicata.

### Vincoli del progetto

- React 18 + Vite, CSS Modules. Unica dipendenza nuova: `three` (niente react-three-fiber,
  niente librerie di animazione). Build con SSR e prerender: nessuna differenza di hydration.
- Tema chiaro e scuro: controllali tutti e due.
- Accessibilità: il gommone porta l'`alt` attuale (`chiSiamo.alt`), il mare e la schiuma sono
  decorativi (`alt=""`, `aria-hidden`). Mantieni `width`/`height` o `aspect-ratio` per CLS 0.
- `loading="lazy"` su tutti i livelli (la sezione è sotto la piega).

## Verifica (prima di mostrarmelo)

Con Playwright (Lighthouse non si aggancia a Chrome in WSL), su 390×844 e 1440×900, tema
chiaro e scuro:

- Fotogrammi a 5 punti dello scroll (inizio, 25%, 50%, 75%, fine corsa) + 3 fotogrammi a barca
  ferma a 1 s di distanza (per vedere la schiuma viva). Affianca il fine corsa con lo stato
  attuale di `main`.
- Misura che il mare non si sposta (stessa posizione in tutti i fotogrammi) e che il gommone a
  fine corsa è centrato come oggi.
- Controlla che non resti un "fantasma" del gommone o della sua ombra nel mare fermo, e che il
  bordo del ritaglio non abbia aloni.
- Performance: CPU 4x + rete 4G, FPS durante lo scroll e a barca ferma (misurati con
  `requestAnimationFrame`), long task durante lo scroll, CLS 0, LCP della home invariato (three
  non deve finire nel bundle iniziale: controllalo nei chunk della build).
- Fallback: forza WebGL assente e `prefers-reduced-motion: reduce` e fai i fotogrammi anche lì.
- Pausa: con la sezione fuori schermo il render loop è fermo (nessun frame disegnato).
- Nessun errore o warning WebGL in console; nessuna perdita di memoria entrando e uscendo dalla
  pagina più volte.
- `npm run build` pulita.

Headless Chromium usa SwiftShader (WebGL software): va bene per i fotogrammi, non per gli FPS.
Per gli FPS usa Chromium con GPU (`--use-gl=angle` o `--enable-gpu`) e dichiara come hai misurato.

## Consegna

Riepilogo breve: com'è fatto (scena, shader, simulazione delle onde), gli strumenti usati per
gli asset, pesi prima/dopo (immagini e chunk JS), FPS misurati, percorsi dei fotogrammi da guardare, e le scelte che hai preso da solo con il
perché. Non mergiare in `main` finché non ti dico che mi piace.

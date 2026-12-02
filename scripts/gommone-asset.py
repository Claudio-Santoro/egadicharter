"""Asset della scena three.js di "Chi siamo", ricavati da public/images/chi-siamo.jpg.

Uso (una volta, in un venv qualsiasi):
    pip install numpy opencv-python-headless pillow "rembg[cpu]"
    python scripts/gommone-asset.py

Scrive in public/images/:
    chi-siamo-mare.webp     il mare senza gommone, ombra e scia (fermo)
    chi-siamo-gommone.webp  il gommone ritagliato, con trasparenza (stessa misura della foto)
    chi-siamo-fx.png        metà risoluzione: R = schiuma della foto attaccata allo scafo,
                            G = ombra sul fondale, B = forma dello scafo (spinge l'acqua nella simulazione)
"""
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from rembg import new_session, remove

ROOT = Path(__file__).resolve().parent.parent
IMG = ROOT / 'public/images/chi-siamo.jpg'
OUT = ROOT / 'public/images'
rng = np.random.default_rng(7)

foto = cv2.imread(str(IMG)).astype(np.float32)
H, W = foto.shape[:2]
lp = lambda x, s: cv2.GaussianBlur(x, (0, 0), s)

# 1. gommone: rembg (isnet), poi via la schiuma semitrasparente attorno al motore
alfa = np.asarray(remove(Image.open(IMG), session=new_session('isnet-general-use')))[..., 3].astype(np.float32) / 255
alfa = np.clip((alfa - .35) / .6, 0, 1)

# 2. buco da riempire: scafo, ombra sul fondale (fascia sopra lo scafo), scia a poppa, schiuma lungo i fianchi
buco = (alfa > .08).astype(np.uint8) * 255
buco = cv2.dilate(buco, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (41, 41)))
cv2.ellipse(buco, (470, 245), (330, 70), -2, 0, 360, 255, -1)
cv2.ellipse(buco, (200, 300), (60, 60), 0, 0, 360, 255, -1)
cv2.fillPoly(buco, [np.array([[740, 280], [1000, 250], [1000, 540], [740, 520]])], 255)
cv2.ellipse(buco, (560, 530), (260, 40), 0, 0, 360, 255, -1)
cv2.ellipse(buco, (800, 535), (220, 35), 0, 0, 360, 255, -1)
cv2.ellipse(buco, (700, 545), (330, 48), 0, 0, 360, 255, -1)
buco = cv2.GaussianBlur(buco, (0, 0), 3) > 10

# 3. mare pulito = colori lenti interpolati dall'acqua attorno + trama delle caustiche ricucita
#    (image quilting) da pezzi di acqua vera della foto. LaMa su un buco così grande dava una chiazza piatta.
S = 18
HP = foto - lp(foto, S)
HP = np.minimum(HP, np.percentile(HP[~buco], 99.7))  # niente macchioline di schiuma ripetute
sorgenti = [HP[0:160], HP[615:730, 450:1000]]
B, O = 72, 18
noto = ~buco
trama = HP.copy()
pieno = noto.copy()


def taglio(err):
    """Percorso verticale di errore minimo nella sovrapposizione: True = pezzo nuovo."""
    h, w = err.shape
    E = err.copy()
    back = np.zeros((h, w), int)
    for i in range(1, h):
        for j in range(w):
            a, b = max(0, j - 1), min(w, j + 2)
            k = a + np.argmin(E[i - 1, a:b])
            back[i, j] = k
            E[i, j] += E[i - 1, k]
    mk = np.zeros((h, w), bool)
    j = int(np.argmin(E[-1]))
    for i in range(h - 1, -1, -1):
        mk[i, j:] = True
        j = back[i, j]
    return mk


ys, xs = np.where(buco)
for y in range(max(0, ys.min() - O), ys.max() + 1, B - O):
    for x in range(max(0, xs.min() - O), xs.max() + 1, B - O):
        ye, xe = min(H, y + B), min(W, x + B)
        h, w = ye - y, xe - x
        if not buco[y:ye, x:xe].any():
            continue
        tgt = trama[y:ye, x:xe]
        msk = pieno[y:ye, x:xe].astype(np.float32)
        best = None
        for s in sorgenti:
            R = cv2.matchTemplate(s, tgt, cv2.TM_SQDIFF, mask=np.repeat(msk[..., None], 3, 2))
            R[~np.isfinite(R)] = 1e12
            # la SSD premia le zone piatte: scarta i pezzi con poca trama
            En = cv2.boxFilter((s ** 2).sum(2), -1, (w, h), normalize=True, anchor=(0, 0))[:R.shape[0], :R.shape[1]]
            R[En < np.percentile(En, 45)] = 1e12
            k = np.argsort(R, axis=None)[:8][rng.integers(0, 8)]
            r, c = np.unravel_index(k, R.shape)
            if best is None or R[r, c] < best[0]:
                best = (R[r, c], s, r, c)
        _, s, r, c = best
        P = s[r:r + h, c:c + w]
        d = ((P - tgt) ** 2).sum(2)
        nuovo = np.ones((h, w), bool)
        if pieno[y:ye, x:min(x + O, xe)].all():
            nuovo[:, :O] &= taglio(d[:, :O])
        if pieno[y:min(y + O, ye), x:xe].all():
            nuovo[:O, :] &= taglio(d[:O, :].T).T
        nuovo &= buco[y:ye, x:xe]
        trama[y:ye, x:xe][nuovo] = P[nuovo]
        pieno[y:ye, x:xe] = True

k = noto.astype(np.float32)[..., None]
base = lp(foto, S)
stima = lp(base * k, 70) / np.maximum(lp(k[..., 0], 70)[..., None], 1e-4)
lenti = lp(base * k + stima * (1 - k), 10)
ms = lp(buco.astype(np.float32), 6)[..., None]
mare = (foto * (1 - ms) + (lenti + trama) * ms).clip(0, 255)
cv2.imwrite(str(OUT / 'chi-siamo-mare.webp'), mare.astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 80])

# 4. gommone senza alone turchese: colore di primo piano ricavato togliendo il mare dove alfa < 1
a3 = alfa[..., None]
fg = np.where(a3 > .02, (foto - (1 - a3) * mare) / np.maximum(a3, .02), 0).clip(0, 255)
cv2.imwrite(str(OUT / 'chi-siamo-gommone.webp'),
            np.dstack([fg, alfa * 255]).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 82])

# 5. ombra: lo scafo spostato e sfocato che meglio spiega quanto la foto è più scura del mare pulito
scuro = np.clip(1 - ((lp(foto, 6) + 1) / (lp(mare, 6) + 1)).mean(2), 0, 1)
fuori = cv2.dilate((lp(alfa, 2) > .05).astype(np.uint8), np.ones((15, 15))) == 0
best = None
for dx in range(-60, 121, 10):
    for dy in range(-140, 1, 10):
        s = lp(cv2.warpAffine(alfa, np.float32([[1, 0, dx], [0, 1, dy]]), (W, H)), 14)[fuori]
        g = (s * scuro[fuori]).sum() / max((s * s).sum(), 1e-6)
        e = ((g * s - scuro[fuori]) ** 2).mean()
        if best is None or e < best[0]:
            best = (e, dx, dy, g)
_, dx, dy, g = best
ombra = np.clip(lp(cv2.warpAffine(alfa, np.float32([[1, 0, dx], [0, 1, dy]]), (W, H)), 14) * g, 0, 1)
print(f'ombra: spostata di {dx},{dy} px, intensità {g:.2f}')

# 6. schiuma: più chiara del mare pulito e poco satura, attorno allo scafo e nella scia
sat = cv2.cvtColor(foto.astype(np.uint8), cv2.COLOR_BGR2HSV)[..., 1] / 255
schiuma = np.clip((foto.mean(2) - mare.mean(2) - 12) / 70, 0, 1) * np.clip((.55 - sat) / .3, 0, 1)
schiuma[cv2.dilate((alfa > .1).astype(np.uint8), np.ones((5, 5))) > 0] = 0
zona = np.zeros((H, W), np.float32)
cv2.ellipse(zona, (560, 400), (520, 190), 0, 0, 360, 1, -1)
schiuma *= lp(zona, 20)

fx = np.dstack([lp(alfa, 1.5), ombra, schiuma])  # BGR: B = scafo, G = ombra, R = schiuma
fx = cv2.resize(fx, (W // 2, H // 2), interpolation=cv2.INTER_AREA)
cv2.imwrite(str(OUT / 'chi-siamo-fx.png'), (fx * 255).astype(np.uint8))

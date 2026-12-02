import { useEffect, useRef, useState } from 'react'
import { site } from '../data/site'
import { lp, useLang, useT } from '../i18n'
import Button from './Button'
import Section from './Section'
import styles from './AboutBlock.module.css'

export default function AboutBlock() {
  const { chiSiamo } = useT()
  const lang = useLang()
  const cornice = useRef<HTMLDivElement>(null)
  const tela = useRef<HTMLCanvasElement>(null)
  const [scena, setScena] = useState(false)

  // la scena WebGL (mare fermo, gommone che spinge l'acqua) arriva solo quando la sezione si avvicina.
  // Fino ad allora, e dove non c'è WebGL2 o con movimento ridotto, resta la foto con il movimento CSS.
  useEffect(() => {
    const el = cornice.current, canvas = tela.current
    if (!el || !canvas || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let chiudi: (() => void) | undefined, finito = false
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      io.disconnect()
      import('./gommoneScene')
        .then(({ avvia }) => avvia(canvas, el, { ...site.chiSiamoScena, onPronta: () => setScena(true) }))
        .then((c) => { if (finito) c(); else chiudi = c })
        .catch(() => {}) // niente WebGL2 o asset mancanti: resta la foto
    }, { rootMargin: '600px 0px' })
    io.observe(el)
    return () => { finito = true; io.disconnect(); chiudi?.() }
  }, [])

  return (
    <Section id="noi" sabbia className={styles.sezione}>
      <div className={styles.misto}>
        <div ref={cornice} className={`${styles.media} ${scena ? styles.scena : ''}`}>
          <canvas ref={tela} className={styles.tela} aria-hidden="true" />
          <img
            src={site.chiSiamoImmagine}
            alt={chiSiamo.alt}
            loading="lazy"
            width="500"
            height="400"
          />
        </div>
        <div className={styles.testo}>
          <h2>{chiSiamo.titolo}</h2>
          <p>{chiSiamo.paragrafo1}</p>
          <p>{chiSiamo.paragrafo2}</p>
          <div className={styles.firma}>{chiSiamo.firma}</div>
          <Button href={lp('/contatti', lang)} className={styles.azione} freccia>{chiSiamo.cta}</Button>
        </div>
      </div>
    </Section>
  )
}

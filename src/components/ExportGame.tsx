import { useEffect, useRef, useState } from 'react'
import { t } from '../i18n'

/**
 * A small pixel-art game to pass the time during long exports: a dancer leaps over grand pianos and
 * ducks under flying trumpets. It only starts when the player presses a key or taps, so nothing
 * moves on its own (reduced motion), and it stops with the export.
 */

const W = 160 // world size in game pixels (the canvas is scaled up, pixelated)
const H = 48
const GROUND = 42

type Sprite = string[]
// palette: H hair, S skin, B bodice, T tutu, L legs / tights, P pointe shoes
const DANCER_A: Sprite = [
  '....HH....',
  '...HHHH...',
  '...SSSS...',
  '....SS....',
  'S.BBBBB.S.',
  '.SBBBBBS..',
  '...BBB....',
  '.TTTTTTT..',
  'TTTTTTTTT.',
  '...L..L...',
  '..L....L..',
  '..L.....L.',
  '.P.......P',
]
const DANCER_B: Sprite = [
  '....HH....',
  '...HHHH...',
  '...SSSS...',
  '....SS....',
  '.SBBBBBS..',
  'S.BBBBB.S.',
  '...BBB....',
  '.TTTTTTT..',
  'TTTTTTTTT.',
  '....LL....',
  '....LL....',
  '...L.L....',
  '..P...P...',
]
const DANCER_JUMP: Sprite = [
  'S...HH...S',
  '.S.HHHH.S.',
  '..SSSSSS..',
  '....SS....',
  '...BBBB...',
  '...BBBB...',
  '...BBB....',
  '.TTTTTTT..',
  'TTTTTTTTT.',
  'LL.....LL.',
  '.L.....L..',
  'P.......P.',
]
const DANCER_DUCK: Sprite = [
  '..........HH.',
  '..SS.....HHHH',
  '...SBBBB.SSSS',
  '.TTTBBBBBBSS.',
  'TTTTTTTTT....',
  '..L.....L....',
  '.P.......P...',
]
// grand piano, side view: lid, body, keys, legs
const PIANO: Sprite = [
  '..KKKKK.........',
  '..KKKKKKKKK.....',
  'KKKKKKKKKKKKKK..',
  'KWKWKWKWKKKKKKKK',
  'KKKKKKKKKKKKKKKK',
  '.K..........K...',
  '.K..........K...',
  '.K..........K...',
]
// trumpet, flying left: bell, valves, mouthpiece
const TRUMPET: Sprite = [
  'GG............',
  'GGG...G.G.G...',
  'GGGGGGGGGGGGGG',
  'GGG...........',
  'GG............',
]
const NOTE: Sprite = ['..N', '..N', '..N', 'NNN', 'NN.']

const PALETTE: Record<string, string> = {
  H: '#3f2a1d',
  S: '#f1c7a5',
  B: '#e11d74',
  T: '#f9a8d4',
  L: '#fbcfe8',
  P: '#be185d',
  K: '#e4e4e7',
  W: '#18181b',
  G: '#fbbf24',
  N: '#38bdf8',
}

function draw(g: CanvasRenderingContext2D, s: Sprite, x: number, y: number) {
  for (let r = 0; r < s.length; r++)
    for (let c = 0; c < s[r].length; c++) {
      const col = PALETTE[s[r][c]]
      if (!col) continue
      g.fillStyle = col
      g.fillRect(Math.round(x) + c, Math.round(y) + r, 1, 1)
    }
}

interface Obstacle {
  kind: 'piano' | 'trumpet'
  x: number
  y: number
  w: number
  h: number
}

const BEST_KEY = 'lightkey-dance-best'
const readBest = () => {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0
  } catch {
    return 0
  }
}

export default function ExportGame() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [, setTick] = useState(0) // re-render for the score line
  const state = useRef({
    mode: 'idle' as 'idle' | 'run' | 'over',
    y: 0, // height above the ground
    vy: 0,
    duck: false,
    t: 0,
    dist: 0,
    speed: 60,
    next: 1.2,
    obstacles: [] as Obstacle[],
    notes: [] as { x: number; y: number }[],
    best: readBest(),
    score: 0,
  })

  useEffect(() => {
    const c = canvas.current!
    const g = c.getContext('2d')!
    const s = state.current
    let raf = 0
    let last = performance.now()

    const reset = () => {
      Object.assign(s, { mode: 'run', y: 0, vy: 0, duck: false, t: 0, dist: 0, speed: 60, next: 1, obstacles: [], score: 0 })
    }
    const jump = () => {
      if (s.mode !== 'run') return reset()
      if (s.y === 0) s.vy = 118
    }
    const press = (key: string, down: boolean) => {
      if (key === ' ' || key === 'ArrowUp') {
        if (down) jump()
        return true
      }
      if (key === 'ArrowDown') {
        s.duck = down
        if (down && s.y > 0) s.vy = Math.min(s.vy, -160) // fast fall
        return true
      }
      return false
    }
    // keys are caught before the dialog's buttons: Space must never press "Cancel"
    const onKey = (e: KeyboardEvent) => {
      if (press(e.key, e.type === 'keydown')) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    addEventListener('keydown', onKey, true)
    addEventListener('keyup', onKey, true)
    // touch: tap = jump, touch the lower half = duck while held
    const onPointer = (e: PointerEvent) => {
      const r = c.getBoundingClientRect()
      if (e.type === 'pointerdown') {
        if (e.clientY - r.top > r.height * 0.6 && s.mode === 'run') s.duck = true
        else jump()
      } else s.duck = false
    }
    c.addEventListener('pointerdown', onPointer)
    addEventListener('pointerup', onPointer)

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      if (s.mode === 'run') {
        s.t += dt
        s.speed = Math.min(150, 60 + s.t * 2.2)
        s.dist += s.speed * dt
        s.score = Math.floor(s.dist / 8)
        // jump physics
        s.vy -= 300 * dt
        s.y = Math.max(0, s.y + s.vy * dt)
        if (s.y === 0) s.vy = 0
        // obstacles
        s.next -= dt
        if (s.next <= 0) {
          const trumpet = s.t > 6 && Math.random() < 0.35
          s.obstacles.push(trumpet ? { kind: 'trumpet', x: W + 4, y: GROUND - 15, w: 14, h: 5 } : { kind: 'piano', x: W + 4, y: GROUND - 8, w: 16, h: 8 })
          s.next = (0.9 + Math.random() * 0.9) * (90 / s.speed + 0.4)
        }
        for (const o of s.obstacles) o.x -= s.speed * dt * (o.kind === 'trumpet' ? 1.15 : 1)
        s.obstacles = s.obstacles.filter((o) => o.x > -20)
        // collision (dancer box, a little forgiving)
        const ducking = s.duck && s.y === 0
        const dh = ducking ? 7 : 12
        const box = { x: 14, y: GROUND - s.y - dh, w: ducking ? 12 : 8, h: dh }
        for (const o of s.obstacles) {
          if (box.x + 1 < o.x + o.w - 1 && box.x + box.w - 1 > o.x + 1 && box.y + 1 < o.y + o.h && box.y + box.h - 1 > o.y + 1) {
            s.mode = 'over'
            if (s.score > s.best) {
              s.best = s.score
              try {
                localStorage.setItem(BEST_KEY, String(s.best))
              } catch {
                /* private mode */
              }
            }
          }
        }
      }
      // background notes drifting (only while playing)
      if (s.mode === 'run' && Math.random() < dt * 0.8) s.notes.push({ x: W, y: 4 + Math.random() * 14 })
      for (const n of s.notes) n.x -= (s.mode === 'run' ? s.speed * 0.3 : 0) * dt
      s.notes = s.notes.filter((n) => n.x > -4)

      // draw
      g.fillStyle = '#0c0c10'
      g.fillRect(0, 0, W, H)
      for (const n of s.notes) draw(g, NOTE, n.x, n.y)
      g.fillStyle = '#52525b'
      g.fillRect(0, GROUND, W, 1)
      for (let x = (-(s.dist * 1) % 12) + 12; x < W; x += 12) g.fillRect(Math.round(x), GROUND + 2, 3, 1)
      for (const o of s.obstacles) draw(g, o.kind === 'piano' ? PIANO : TRUMPET, o.x, o.y)
      const ducking = s.duck && s.y === 0 && s.mode !== 'idle'
      const sprite = ducking ? DANCER_DUCK : s.y > 0 ? DANCER_JUMP : s.mode === 'run' && Math.floor(s.t * 8) % 2 ? DANCER_B : DANCER_A
      draw(g, sprite, 12, GROUND - s.y - sprite.length)
      raf = requestAnimationFrame(frame)
      setTick((k) => (k + 1) % 1000)
    }
    raf = requestAnimationFrame(frame)
    // take the keyboard focus from the dialog's Cancel button
    if (c.closest('[role=dialog]')?.contains(document.activeElement)) c.focus()
    return () => {
      cancelAnimationFrame(raf)
      removeEventListener('keydown', onKey, true)
      removeEventListener('keyup', onKey, true)
      c.removeEventListener('pointerdown', onPointer)
      removeEventListener('pointerup', onPointer)
    }
  }, [])

  const s = state.current
  return (
    <div className="mt-4">
      <canvas
        ref={canvas}
        width={W}
        height={H}
        tabIndex={0}
        data-autofocus
        aria-label={t('Mini-jeu pendant l’export : Espace ou flèche haut pour sauter les pianos, flèche bas pour se baisser sous les trompettes. Échap annule l’export.')}
        className="w-full touch-none rounded-md ring-1 ring-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        style={{ imageRendering: 'pixelated', aspectRatio: `${W} / ${H}` }}
      />
      <div className="mt-1.5 flex items-center justify-between text-[11px] text-zinc-400" aria-live="off">
        <span>
          {s.mode === 'idle'
            ? t('Espace : faire danser · ↓ : se baisser')
            : s.mode === 'over'
              ? t('Raté ! Espace pour rejouer')
              : t('{n} pas de danse', { n: s.score })}
        </span>
        <span className="tabular-nums">{t('Record : {n}', { n: s.best })}</span>
      </div>
    </div>
  )
}

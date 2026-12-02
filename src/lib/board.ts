import * as THREE from 'three'
import { useStore, viewportApi, DEFAULT_SECTION, type State } from '../store'
import { getRestBox } from './explode'
import { PRESET_BY_ID, RAL, type PresetId } from './materials'
import { realMaterials } from './display'
import { isShown } from './nodes'
import { formatLength, realScale } from './overlay'
import { downloadBlob, fileBase, fitView, renderRatioBlob } from './render'
import { getLang, t } from '../i18n'

/**
 * A3 landscape presentation board (PDF): main packshot, exploded view, cross-section,
 * and a title block with parts list, materials and overall dimensions.
 */

const A3 = { w: 420, h: 297 }
const M = 12 // margin (mm)


const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function blobToDataUrl(b: Blob) {
  return new Promise<string>((res) => {
    const fr = new FileReader()
    fr.onload = () => res(fr.result as string)
    fr.readAsDataURL(b)
  })
}

function materialsList() {
  const { parts } = useStore.getState()
  const count = new Map<string, number>()
  for (const p of parts) {
    if (!isShown(p.mesh)) continue
    const m = realMaterials(p.mesh)[0]
    const preset = m.userData.presetId as PresetId | undefined
    const ral = m.userData.ral as string | undefined
    let name = preset ? t(PRESET_BY_ID[preset].name) : m.name || ''
    if (ral && RAL[ral]) name = name.replace(/\s*\(?RAL\)?(\s*\d+)?/, '').trim() + ` RAL ${ral} (${t(RAL[ral].name)})`
    if (!name) continue
    count.set(name, (count.get(name) ?? 0) + 1)
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n)
}

export async function exportBoard() {
  const st = useStore.getState()
  const ctx = viewportApi.ctx
  if (!st.model || !ctx) return
  const b = st.board
  const { jsPDF } = await import('jspdf')

  // ---- snapshot of everything we are about to change
  const snap: Partial<State> = {
    explode: st.explode,
    section: st.section,
    annotStyle: st.annotStyle,
    dims: st.dims,
    selectedId: st.selectedId,
    interaction: st.interaction,
  }
  const cam = {
    p: ctx.camera.position.clone(),
    t: ctx.controls?.target.clone() ?? new THREE.Vector3(),
    fov: ctx.camera.fov,
  }
  const hasSide = b.exploded || b.section
  const mainW = hasSide ? 262 : A3.w - 2 * M
  const mainH = 196
  const sideW = A3.w - 2 * M - mainW - 8
  const sideH = b.exploded && b.section ? 94 : mainH
  const views: { key: string; label: string; x: number; y: number; w: number; h: number; img?: string }[] = [
    { key: 'main', label: t("Vue d'ensemble"), x: M, y: 34, w: mainW, h: mainH },
  ]
  let sy = 34
  if (b.exploded) {
    views.push({ key: 'exploded', label: t('Vue éclatée'), x: M + mainW + 8, y: sy, w: sideW, h: sideH })
    sy += sideH + 8
  }
  if (b.section) views.push({ key: 'section', label: t('Coupe'), x: M + mainW + 8, y: sy, w: sideW, h: sideH })

  const set = useStore.getState().set
  const numbered = { ...st.annotStyle, mode: 'numbers' as const, legend: false }
  set({ exporting: { label: t('Planche A3'), done: 0, total: views.length }, selectedId: null, interaction: 'select' })
  try {
    for (const [i, v] of views.entries()) {
      if (v.key === 'main') {
        const saved = st.views.find((x) => x.id === b.mainView)
        if (saved) viewportApi.goTo?.(new THREE.Vector3(...saved.position), new THREE.Vector3(...saved.target), saved.fov, true)
        set({ explode: { ...st.explode, amount: 0 }, section: { ...st.section, enabled: false }, annotStyle: numbered })
      } else if (v.key === 'exploded') {
        set({ explode: { ...st.explode, amount: Math.max(st.explode.amount, 0.75) }, section: { ...st.section, enabled: false }, annotStyle: numbered })
      } else {
        const sec = st.section.enabled ? st.section : { ...DEFAULT_SECTION, fill: 'hatch' as const, fillColor: '#f5f5f4' }
        set({ explode: { ...st.explode, amount: 0 }, section: { ...sec, enabled: true }, annotStyle: numbered, dims: { ...st.dims, show: false } })
      }
      await wait(180) // let the scene effects (explode, section caps, display) settle
      fitView(v.w / v.h, v.key === 'main' && st.dims.show ? 1.18 : 1.06)
      await wait(120) // contact shadows follow on the next frames
      const blob = await renderRatioBlob(v.w / v.h, v.key === 'main' ? 2600 : 1500)
      if (!blob) throw new Error(t('rendu impossible'))
      v.img = await blobToDataUrl(blob)
      set({ exporting: { label: t('Planche A3'), done: i + 1, total: views.length } })
    }
  } catch (err) {
    st.notify('error', t('Planche interrompue : {e}', { e: err instanceof Error ? err.message : String(err) }))
    return
  } finally {
    set({ ...snap, exporting: null })
    ctx.camera.position.copy(cam.p)
    ctx.camera.fov = cam.fov
    ctx.camera.updateProjectionMatrix()
    if (ctx.controls) {
      ctx.controls.target.copy(cam.t)
      ctx.controls.update()
    }
  }

  // ---- PDF layout
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a3' })
  // The PDF's built-in Helvetica only knows Western European characters. When a text needs more
  // (→, ≤, Greek, Cyrillic…), the DejaVu Sans font is embedded; if it cannot be loaded, symbols are
  // spelled out instead. Boards with plain Latin text stay small (no embedded font).
  const texts = [b.title, b.subtitle, b.author, st.modelName, ...st.annotations.map((a) => a.text), ...materialsList()]
  const unicode = texts.some((s) => !isWinAnsi(s)) && (await embedUnicodeFont(doc))
  const FONT = unicode ? 'DejaVu' : 'helvetica'
  const clean = unicode ? (s: string) => [...String(s)].filter((c) => c.codePointAt(0)! <= 0xffff).join('') : pdfSafe
  const rawText = doc.text.bind(doc)
  doc.text = ((text: string | string[], ...rest: unknown[]) =>
    (rawText as (...a: unknown[]) => unknown)(Array.isArray(text) ? text.map(clean) : clean(text), ...rest)) as typeof doc.text
  const rawFont = doc.setFont.bind(doc)
  doc.setFont = ((_name: string, style?: string) => rawFont(FONT, style)) as typeof doc.setFont
  /** First line of a text that fits `width` mm, with "…" when it was cut. */
  const oneLine = (text: string, width: number) => {
    const lines = doc.splitTextToSize(clean(text), width) as string[]
    if (lines.length <= 1) return lines[0] ?? ''
    let l = lines[0]
    while (l.length > 1 && doc.getTextWidth(l + '…') > width) l = l.slice(0, -1)
    return l.trimEnd() + '…'
  }
  const ink = [24, 24, 27] as const
  const muted = [113, 113, 122] as const
  doc.setTextColor(...ink)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(22)
  const title = b.title || st.modelName.replace(/\.[^.]+$/, '')
  doc.text(oneLine(title, A3.w - 2 * M - 70), M, M + 9)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(11)
  doc.setTextColor(...muted)
  if (b.subtitle) doc.text(b.subtitle, M, M + 16)
  const date = new Date().toLocaleDateString(getLang() === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  doc.text(date, A3.w - M, M + 9, { align: 'right' })
  if (b.author) doc.text(b.author, A3.w - M, M + 16, { align: 'right' })
  doc.setDrawColor(212, 212, 216)
  doc.setLineWidth(0.3)
  doc.line(M, 30, A3.w - M, 30)

  for (const v of views) {
    if (!v.img) continue
    doc.addImage(v.img, 'JPEG', v.x, v.y, v.w, v.h, undefined, 'FAST')
    doc.setDrawColor(228, 228, 231)
    doc.rect(v.x, v.y, v.w, v.h)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.setTextColor(...ink)
    doc.setFillColor(255, 255, 255)
    const lw = doc.getTextWidth(v.label.toUpperCase()) + 6
    doc.rect(v.x, v.y, lw, 7, 'F')
    doc.text(v.label.toUpperCase(), v.x + 3, v.y + 4.8)
  }

  // ---- title block
  const by = 34 + mainH + 8
  const bh = A3.h - M - by
  doc.setDrawColor(212, 212, 216)
  doc.line(M, by - 2, A3.w - M, by - 2)
  const col = (x: number, label: string) => {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.setTextColor(...muted)
    doc.text(label.toUpperCase(), x, by + 4)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9.5)
    doc.setTextColor(...ink)
  }
  // nomenclature
  const anns = st.annotations
  col(M, t('Nomenclature'))
  if (anns.length) {
    const perCol = Math.max(1, Math.floor((bh - 8) / 4.6))
    anns.forEach((a, i) => {
      const cx = M + Math.floor(i / perCol) * 64
      if (cx > M + 120) return
      const cy = by + 10 + (i % perCol) * 4.6
      doc.setFont('helvetica', 'bold')
      doc.text(String(i + 1), cx, cy)
      doc.setFont('helvetica', 'normal')
      doc.text(oneLine(a.text, 56), cx + 6, cy)
    })
  } else {
    doc.setTextColor(...muted)
    doc.text(t('Aucune annotation (onglet Annoter).'), M, by + 10)
  }
  // materials
  const mx = M + 190
  col(mx, t('Matériaux & finitions'))
  materialsList()
    .slice(0, Math.floor((bh - 8) / 4.6))
    .forEach((n, i) => doc.text(oneLine(n, 100), mx, by + 10 + i * 4.6))
  // dimensions + info
  const dx = M + 305
  col(dx, t('Encombrement'))
  const rb = getRestBox()
  if (!rb.isEmpty()) {
    const s = rb.getSize(new THREE.Vector3())
    const k = realScale()
    const u = st.dims.unit
    doc.text(`L ${formatLength(s.x / k, u)}`, dx, by + 10)
    doc.text(`H ${formatLength(s.y / k, u)}`, dx, by + 14.6)
    doc.text(`P ${formatLength(s.z / k, u)}`, dx, by + 19.2)
  }
  doc.setFontSize(7.5)
  doc.setTextColor(...muted)
  doc.text(t('Document non contractuel - visuels indicatifs.'), dx, A3.h - M - 4)
  doc.text(t('Réf. fichier : {name}', { name: st.modelName }), dx, A3.h - M)

  const blob = doc.output('blob')
  downloadBlob(blob, `${fileBase()}_${t("planche_A3")}.pdf`)
  st.notify('info', t('Planche A3 exportée ({n} Mo).', { n: (blob.size / 1e6).toFixed(1) }))
}

/** Can the standard PDF fonts print this text as is? */
const isWinAnsi = (s: string) =>
  [...String(s ?? '')].every((ch) => {
    const c = ch.codePointAt(0)!
    return c < 0x80 || (c >= 0xa0 && c <= 0xff) || CP1252_EXTRA.includes(ch)
  })

/** Embeds DejaVu Sans (regular and bold) in the PDF; false when the font files cannot be loaded. */
async function embedUnicodeFont(doc: import('jspdf').jsPDF) {
  try {
    const load = async (f: string) => {
      const r = await fetch(`${import.meta.env.BASE_URL}fonts/${f}`)
      if (!r.ok) throw new Error(f)
      const bytes = new Uint8Array(await r.arrayBuffer())
      let bin = ''
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      return btoa(bin)
    }
    const [regular, bold] = await Promise.all([load('DejaVuSans.ttf'), load('DejaVuSans-Bold.ttf')])
    doc.addFileToVFS('DejaVuSans.ttf', regular)
    doc.addFont('DejaVuSans.ttf', 'DejaVu', 'normal')
    doc.addFileToVFS('DejaVuSans-Bold.ttf', bold)
    doc.addFont('DejaVuSans-Bold.ttf', 'DejaVu', 'bold')
    return true
  } catch (err) {
    console.warn('Police Unicode indisponible, symboles remplacés', err)
    return false
  }
}

/** Characters of the PDF standard fonts (Windows-1252). */
const CP1252_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'
const SUBST: Record<string, string> = {
  '→': '->', '←': '<-', '↔': '<->', '⇒': '=>', '↑': '^', '↓': 'v', '≤': '<=', '≥': '>=', '≠': '!=', '≈': '~', '∞': 'inf',
  '−': '-', '‐': '-', '‑': '-', '⁄': '/', '∅': 'Ø', '√': 'V', '∑': 'Sum', '∆': 'Delta', '✓': 'v', '✔': 'v', '✗': 'x', '✕': 'x',
  'α': 'alpha', 'β': 'beta', 'γ': 'gamma', 'δ': 'delta', 'ε': 'epsilon', 'θ': 'theta', 'λ': 'lambda', 'μ': 'µ', 'π': 'pi', 'ρ': 'rho', 'σ': 'sigma', 'τ': 'tau', 'φ': 'phi', 'ω': 'omega', 'Δ': 'Delta', 'Ω': 'Ohm',
  ' ': ' ', ' ': ' ', ' ': ' ',
}
/** Text the standard PDF fonts can print: symbols spelled out, accents kept when possible. */
function pdfSafe(s: string) {
  let out = ''
  for (const ch of String(s)) {
    const c = ch.codePointAt(0)!
    if (c < 0x80 || (c >= 0xa0 && c <= 0xff) || CP1252_EXTRA.includes(ch)) out += ch
    else if (SUBST[ch] !== undefined) out += SUBST[ch]
    else {
      // letters with accents not in the font: keep the base letter
      const base = ch.normalize('NFKD').replace(/[̀-ͯ]/g, '')
      out += [...base].every((b) => b.codePointAt(0)! < 0x100) && base ? base : c > 0xffff ? '' : '?'
    }
  }
  return out
}

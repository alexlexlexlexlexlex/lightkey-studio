import * as THREE from 'three'
import { askConfirm, useStore } from '../store'
import { t } from '../i18n'
import { realMaterials } from './display'
import { isShown } from './nodes'

/**
 * Translucent materials (transmission): the fast viewport engine can only blur what is behind them,
 * so a milky plastic looks almost opaque there, while the final render traces the light through
 * it and shows the inside and the back of the part. These helpers make that difference visible
 * before a final render surprises the user.
 */

export const TRANSLUCENT = 0.3
/** below this roughness (clear glass, clear plastic) the fast view already shows what is behind */
export const MILKY = 0.2

/** Milky translucent material: lets light through but blurs it — the case the fast view gets wrong. */
export const isMilky = (m: { transmission?: number; roughness?: number }) => (m.transmission ?? 0) >= TRANSLUCENT && (m.roughness ?? 0) >= MILKY

const isTranslucent = (mesh: THREE.Mesh) => realMaterials(mesh).some((m) => isMilky(m as THREE.MeshPhysicalMaterial))

/** Visible translucent parts. */
export function translucentParts() {
  const st = useStore.getState()
  return st.parts.filter((p) => isShown(p.mesh) && !p.mesh.userData.ghost && isTranslucent(p.mesh))
}

const acknowledged = new Set<string>()

/**
 * Before a final render started by the user: when translucent parts are visible, explain what the
 * final render will show and offer to look at the final-quality preview first. Asked once per set
 * of parts. Returns false when the render should not start.
 */
export async function confirmTranslucentFinal(): Promise<boolean> {
  const st = useStore.getState()
  if (st.renderEngine !== 'final' || st.finalPreview) return true
  const parts = translucentParts()
  if (!parts.length) return true
  const key = parts
    .map((p) => p.id)
    .sort()
    .join(',')
  if (acknowledged.has(key)) return true
  const names = parts.slice(0, 4).map((p) => p.name).join(', ') + (parts.length > 4 ? '…' : '')
  const ok = await askConfirm({
    title: t('Pièces translucides'),
    text: t(
      'Matériau translucide sur : {list}. Le rendu final montre ces pièces en partie transparentes (on voit l’intérieur et l’arrière), alors que la vue rapide les affiche presque opaques. Pour un boîtier, choisissez plutôt un plastique opaque (Plastique mat ou brillant).',
      { list: names },
    ),
    ok: t('Rendre quand même'),
    cancel: t('Voir l’aperçu qualité finale'),
  })
  if (ok) {
    acknowledged.add(key)
    return true
  }
  st.set({ finalPreview: true })
  st.notify('info', t('Aperçu qualité finale activé : la vue montre maintenant le résultat du rendu final (l’image s’affine en quelques secondes).'))
  return false
}

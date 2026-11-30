import * as THREE from 'three'
import { zipSync } from 'fflate'
import { useStore } from '../store'
import { applyVariant } from './project'
import { downloadBlob, fileBase, renderImageBlob } from './render'
import { applyMaterialState, materialState, stableNodes } from './nodes'
import { t } from '../i18n'

/** Renders every variant with the current view & export settings and downloads them as a zip. */
export async function exportVariants() {
  const st = useStore.getState()
  if (!st.model || !st.variants.length) return
  const partIds = new Set(st.parts.map((p) => p.id))
  // remember the current state to put it back afterwards
  const before = stableNodes(st.model)
    .map((o, i) => ({ o: o as THREE.Mesh, i }))
    .filter(({ o }) => partIds.has(o.uuid))
    .map(({ o }) => ({ o, material: materialState(o), hidden: !!o.userData.hidden }))
  const selected = st.selectedId
  st.set({ selectedId: null })

  const files: Record<string, Uint8Array> = {}
  const used = new Set<string>()
  try {
    for (const [idx, v] of st.variants.entries()) {
      st.set({ exporting: { label: t('Variante « {name} »', { name: v.name }), done: idx, total: st.variants.length } })
      applyVariant(v.id)
      // let the display / section effects rebuild materials before rendering
      await new Promise((r) => setTimeout(r, 120))
      const r = await renderImageBlob()
      if (!r) throw new Error(t('rendu impossible'))
      let name = v.name.replace(/[^\p{L}\p{N}-]+/gu, '_').replace(/^_+|_+$/g, '') || `variante_${idx + 1}`
      while (used.has(name)) name += '_'
      used.add(name)
      files[`${String(idx + 1).padStart(2, '0')}_${name}.png`] = new Uint8Array(await r.blob.arrayBuffer())
    }
    downloadBlob(new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: 'application/zip' }), `${fileBase()}_${t("variantes")}.zip`)
    st.notify('info', t('{n} variantes exportées.', { n: st.variants.length }))
  } catch (err) {
    st.notify('error', t('Export des variantes interrompu : {e}', { e: err instanceof Error ? err.message : String(err) }))
  } finally {
    for (const b of before) {
      applyMaterialState(b.o, b.material, true)
      b.o.userData.hidden = b.hidden
    }
    useStore.getState().bump()
    useStore.getState().set({ exporting: null, selectedId: selected })
  }
}

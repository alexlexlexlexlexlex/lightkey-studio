import * as THREE from 'three'
import { zipSync } from 'fflate'
import { ENVIRONMENTS, useStore, viewportApi, type EnvId, type QueueSettings } from '../store'
import { t } from '../i18n'
import { downloadBlob, exportCancelled, fileBase, renderImageBlob, resetCancel } from './render'
import { applyVariant } from './project'
import { applyMaterialState, materialState, stableNodes } from './nodes'

/**
 * Render queue: renders every combination of the chosen views × variants × environments with the
 * fast or final engine, names the files from a template and downloads them as one zip.
 */

export interface Job {
  view: string
  variant: string
  env: string
}

export function queueJobs(q: QueueSettings = useStore.getState().queue): Job[] {
  const st = useStore.getState()
  // ignore views / variants deleted since they were ticked
  const views = q.views.filter((id) => id === 'current' || st.views.some((v) => v.id === id))
  const variants = q.variants.filter((id) => id === 'current' || st.variants.some((v) => v.id === id))
  const jobs: Job[] = []
  for (const view of views) for (const variant of variants) for (const env of q.envs) jobs.push({ view, variant, env })
  return jobs
}

const safe = (s: string) => s.replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/^_+|_+$/g, '') || '_'

export function jobName(job: Job, n: number, q: QueueSettings = useStore.getState().queue) {
  const st = useStore.getState()
  const view = job.view === 'current' ? t('vue') : (st.views.find((v) => v.id === job.view)?.name ?? job.view)
  const variant = job.variant === 'current' ? t('actuel') : (st.variants.find((v) => v.id === job.variant)?.name ?? job.variant)
  const envId = job.env === 'current' ? st.envId : job.env
  const env = envId === 'custom' ? 'hdri' : t(ENVIRONMENTS.find((e) => e.id === envId)?.name ?? envId)
  const name = (q.template || '{model}_{n}')
    .replace(/\{model\}/g, fileBase())
    .replace(/\{view\}/g, safe(view))
    .replace(/\{variant\}/g, safe(variant))
    .replace(/\{env\}/g, safe(env))
    .replace(/\{engine\}/g, q.engine === 'final' ? 'final' : 'preview')
    .replace(/\{n\}/g, String(n).padStart(2, '0'))
  return safe(name)
}

/** Waits n displayed frames (or a short delay when the tab is in the background: no frames there). */
const frames = (n: number) =>
  new Promise<void>((r) => {
    if (document.hidden) return void setTimeout(r, 40 * n)
    let k = 0
    const f = () => (++k >= n ? r() : requestAnimationFrame(f))
    requestAnimationFrame(f)
  })

/** Waits until the environment map has been regenerated after an environment change (max 4 s). */
async function waitForEnvironment(before: unknown) {
  const scene = viewportApi.ctx?.scene
  const t0 = performance.now()
  while (scene && scene.environment === before && performance.now() - t0 < 4000) await new Promise((r) => setTimeout(r, 50))
  await frames(2)
}

export async function runQueue() {
  const st = useStore.getState()
  const ctx = viewportApi.ctx
  if (!ctx || !st.model) return
  const q = st.queue
  const jobs = queueJobs(q)
  if (!jobs.length) return st.notify('info', t('Choisissez au moins une vue, une variante et un environnement.'))

  // remember everything the queue changes
  const { camera, controls, scene } = ctx
  const cam = { p: camera.position.clone(), t: controls ? controls.target.clone() : new THREE.Vector3(), fov: camera.fov }
  const before = { envId: st.envId, imageStyle: st.imageStyle, dof: st.dof, lensShift: st.lensShift }
  const partIds = new Set(st.parts.map((p) => p.id))
  const materials = stableNodes(st.model)
    .filter((o) => partIds.has(o.uuid))
    .map((o) => ({ o: o as THREE.Mesh, material: materialState(o as THREE.Mesh), hidden: !!o.userData.hidden }))
  const restoreMaterials = () => {
    for (const m of materials) {
      applyMaterialState(m.o, m.material, true)
      m.o.userData.hidden = m.hidden
    }
    useStore.getState().bump()
  }

  resetCancel()
  const selection = st.selection
  if (selection.length) st.select([])
  const files: Record<string, Uint8Array> = {}
  const used = new Set<string>()
  let failed = 0
  try {
    for (const [i, job] of jobs.entries()) {
      if (exportCancelled()) break
      useStore.getState().set({ exporting: { label: t('File de rendu'), done: i, total: jobs.length } })
      // view
      const view = useStore.getState().views.find((v) => v.id === job.view)
      if (view) {
        viewportApi.goTo?.(new THREE.Vector3(...view.position), new THREE.Vector3(...view.target), view.fov, true)
        useStore.getState().set({
          imageStyle: view.style ?? before.imageStyle,
          dof: view.dof ?? before.dof,
          lensShift: view.shift ?? before.lensShift,
        })
      } else {
        viewportApi.goTo?.(cam.p, cam.t, cam.fov, true)
        useStore.getState().set({ imageStyle: before.imageStyle, dof: before.dof, lensShift: before.lensShift })
      }
      // variant
      if (job.variant === 'current') restoreMaterials()
      else applyVariant(job.variant)
      // environment
      const envId = (job.env === 'current' ? before.envId : job.env) as EnvId
      if (useStore.getState().envId !== envId) {
        const envBefore = scene.environment
        useStore.getState().set({ envId })
        await waitForEnvironment(envBefore)
      } else await frames(3)

      let r: { blob: Blob } | null
      if (q.engine === 'final') {
        const { renderFinalBlob } = await import('./final')
        r = await renderFinalBlob({ label: t('File de rendu') })
      } else r = await renderImageBlob()
      if (!r) {
        if (exportCancelled()) break
        failed++
        continue
      }
      let name = jobName(job, i + 1, q)
      while (used.has(name)) name += '_'
      used.add(name)
      files[`${name}.png`] = new Uint8Array(await r.blob.arrayBuffer())
    }
    const n = Object.keys(files).length
    if (n) downloadBlob(new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: 'application/zip' }), `${fileBase()}_${t('file_de_rendu')}.zip`)
    if (exportCancelled()) st.notify('info', t('File de rendu annulée ({n} image(s) gardée(s)).', { n }))
    else st.notify(failed ? 'error' : 'info', t('{n} image(s) rendue(s).', { n }) + (failed ? ` ${t('{n} échec(s).', { n: failed })}` : ''))
  } catch (err) {
    console.error(err)
    st.notify('error', t('File de rendu interrompue : {e}', { e: err instanceof Error ? err.message : String(err) }))
  } finally {
    // put everything back
    restoreMaterials()
    useStore.getState().set({ envId: before.envId, imageStyle: before.imageStyle, dof: before.dof, lensShift: before.lensShift, exporting: null })
    viewportApi.goTo?.(cam.p, cam.t, cam.fov, true)
    if (selection.length) useStore.getState().select(selection)
  }
}

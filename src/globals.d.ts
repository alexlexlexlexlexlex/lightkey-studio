/** App version from package.json (vite.config.ts `define`). */
declare const __APP_VERSION__: string

declare module 'xatlas-web' {
  const factory: (opts: object) => unknown
  export default factory
}
declare module 'three/examples/jsm/libs/meshopt_simplifier.module.js' {
  export const MeshoptSimplifier: {
    ready: Promise<void>
    simplify(indices: Uint32Array, positions: Float32Array, stride: number, targetIndexCount: number, targetError: number, flags?: string[]): [Uint32Array, number]
  }
}

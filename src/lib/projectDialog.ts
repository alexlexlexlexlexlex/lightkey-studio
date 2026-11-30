import { importFiles } from './actions'

/** Opens the system file picker for models, HDRIs and projects (Ctrl+O). */
export function openProjectFileDialog() {
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = true
  input.accept = '.lightkey,.lumiere,.step,.stp,.iges,.igs,.glb,.gltf,.obj,.mtl,.bin,.png,.jpg,.jpeg,.webp,.hdr,.exr'
  input.onchange = () => {
    if (input.files?.length) importFiles(Array.from(input.files))
  }
  input.click()
}

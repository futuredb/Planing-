import fragmentSource from './goal-surface.frag?raw'
import refractionSource from './goal-refraction.glsl?raw'
import { createFullscreenProgram } from './fullscreen-program'

type SurfacePalette = readonly [hue: number, rimHue: number, centerX: number, centerY: number]
type Point = readonly [x: number, y: number]
type Wave = { start: number; pigment: number; point: Point }
const waveLifetime = 1080

function createGraphics(gl: WebGLRenderingContext, palette: SurfacePalette, waveCapacity: number) {
  const source = `#define WAVE_LIMIT ${waveCapacity}\n` + fragmentSource.replace('// GOAL_REFRACTION', () => refractionSource)
  const program = createFullscreenProgram(gl, source)
  if (!program) return null
  const buffer = gl.createBuffer()
  if (!buffer) {
    gl.deleteProgram(program)
    return null
  }

  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(program, 'a_position')
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

  const location = (name: string) => gl.getUniformLocation(program, name)
  const bufferSize = location('u_buffer')
  const size = location('size')
  const radius = location('u_radius')
  const theme = location('u_dark')
  const settledColor = location('u_settled')
  const waveCount = location('u_waveCount')
  const waveList = location('u_waves[0]')
  gl.uniform4f(location('u_palette'), ...palette)

  return {
    resize(canvas: HTMLCanvasElement, width: number, height: number, cornerRadius: number) {
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(bufferSize, canvas.width, canvas.height)
      gl.uniform2f(size, width, height)
      gl.uniform1f(radius, cornerRadius)
    },
    draw(settled: number, waves: Float32Array, count: number, dark: boolean) {
      gl.uniform1f(settledColor, settled)
      gl.uniform1i(waveCount, count)
      if (count) gl.uniform4fv(waveList, waves.subarray(0, count * 4))
      gl.uniform1f(theme, Number(dark))
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    dispose() {
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    },
  }
}

export function attachGoalSurface(canvas: HTMLCanvasElement, palette: SurfacePalette) {
  const gl = canvas.getContext('webgl', {
    alpha: false, antialias: false, depth: false, stencil: false,
  })
  if (!gl) return null
  // Keep eight fragment uniforms available for the palette and surface metadata.
  const waveCapacity = Math.min(24, Number(gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS)) - 8)
  if (waveCapacity < 1) return null
  let graphics = createGraphics(gl, palette, waveCapacity)
  if (!graphics) return null

  const root = document.documentElement
  const darkMode = window.matchMedia('(prefers-color-scheme: dark)')
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let pending: { point: Point; start: number } | null = null
  let target = 0
  let settledColor = 0
  let frame = 0
  let sized = false
  const waves: Wave[] = []
  const waveUniforms = new Float32Array(waveCapacity * 4)

  function render(now: number) {
    if (!graphics || !sized) return
    while (waves.length && (waves.length > waveCapacity || now >= waves[0].start + waveLifetime)) {
      settledColor = waves[0].pigment
      waves.shift()
    }
    for (const [index, wave] of waves.entries()) {
      waveUniforms.set([(now - wave.start) / 1000, wave.pigment, ...wave.point], index * 4)
    }
    const preference = root.dataset.theme
    const dark = preference ? preference === 'dark' : darkMode.matches
    graphics.draw(settledColor, waveUniforms, waves.length, dark)
    canvas.toggleAttribute('data-ready', true)
  }

  function tick(now: number) {
    frame = 0
    render(now)
    if (waves.length && sized) frame = requestAnimationFrame(tick)
  }

  function repaint() {
    render(performance.now())
  }

  function resize() {
    if (!graphics) return
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    sized = width > 0 && height > 0
    if (!sized) return
    const resolution = Math.min(window.devicePixelRatio || 1, 1.65, 4096 / Math.max(width, height))
    canvas.width = Math.max(1, Math.round(width * resolution))
    canvas.height = Math.max(1, Math.round(height * resolution))
    const cornerRadius = Number.parseFloat(getComputedStyle(canvas).borderTopLeftRadius)
    graphics.resize(canvas, width, height, cornerRadius)
    repaint()
    if (waves.length && !frame) frame = requestAnimationFrame(tick)
  }

  function settle() {
    cancelAnimationFrame(frame)
    frame = 0
    waves.length = 0
    pending = null
    settledColor = target
    repaint()
  }

  function motionPreferenceChanged() {
    if (reducedMotion.matches) settle()
  }

  function loseContext(event: Event) {
    event.preventDefault()
    graphics = null
    canvas.removeAttribute('data-ready')
    settle()
  }

  function restoreContext() {
    if (!gl) return
    graphics = createGraphics(gl, palette, waveCapacity)
    resize()
  }

  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  const themeObserver = new MutationObserver(repaint)
  themeObserver.observe(root, { attributes: true, attributeFilter: ['data-theme'] })
  darkMode.addEventListener('change', repaint)
  reducedMotion.addEventListener('change', motionPreferenceChanged)
  canvas.addEventListener('webglcontextlost', loseContext)
  canvas.addEventListener('webglcontextrestored', restoreContext)
  resize()

  return {
    arm(button: HTMLButtonElement, pointer?: Point) {
      if (reducedMotion.matches) return
      const bounds = canvas.getBoundingClientRect()
      if (!bounds.width || !bounds.height) return
      const trigger = button.getBoundingClientRect()
      const [x, y] = pointer ?? [trigger.left + trigger.width / 2, trigger.top + trigger.height / 2]
      pending = {
        start: performance.now(),
        point: [
          Math.max(0, Math.min(1, (x - bounds.left) / bounds.width)),
          Math.max(0, Math.min(1, (y - bounds.top) / bounds.height)),
        ],
      }
    },
    setCompleted(complete: boolean) {
      const next = Number(complete)
      const activation = pending
      pending = null
      if (next === target) return
      target = next
      const now = performance.now()
      if (activation && graphics && sized && !reducedMotion.matches && now - activation.start <= 250) {
        waves.push({ ...activation, pigment: next })
        render(now)
        if (!frame) frame = requestAnimationFrame(tick)
        return
      }
      settle()
    },
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      themeObserver.disconnect()
      darkMode.removeEventListener('change', repaint)
      reducedMotion.removeEventListener('change', motionPreferenceChanged)
      canvas.removeEventListener('webglcontextlost', loseContext)
      canvas.removeEventListener('webglcontextrestored', restoreContext)
      canvas.removeAttribute('data-ready')
      graphics?.dispose()
    },
  }
}

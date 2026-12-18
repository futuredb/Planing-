import fragmentSource from './mcp-glow.frag?raw'
import { createFullscreenProgram } from './views/fullscreen-program'

function createGraphics(gl: WebGLRenderingContext) {
  const program = createFullscreenProgram(gl, fragmentSource)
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
  const resolution = gl.getUniformLocation(program, 'u_buffer')
  const time = gl.getUniformLocation(program, 'u_time')

  return {
    resize(width: number, height: number) {
      gl.viewport(0, 0, width, height)
      gl.uniform2f(resolution, width, height)
    },
    draw(elapsed: number) {
      gl.uniform1f(time, elapsed / 1000)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    dispose() {
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    },
  }
}

export function attachMcpGlow(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl', {
    alpha: true, premultipliedAlpha: false, antialias: false, depth: false, stencil: false,
  })
  if (!gl) return
  let graphics = createGraphics(gl)
  if (!graphics) return

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let frame = 0
  let lastFrame = 0
  let elapsed = 0

  function tick(now: number) {
    if (!lastFrame) lastFrame = now
    const delta = now - lastFrame
    if (delta >= 1000 / 30) {
      elapsed += Math.min(delta, 64)
      lastFrame = now
      graphics?.draw(elapsed)
    }
    frame = requestAnimationFrame(tick)
  }

  function updateAnimation() {
    cancelAnimationFrame(frame)
    frame = 0
    lastFrame = 0
    if (graphics && !motion.matches && !document.hidden) frame = requestAnimationFrame(tick)
  }

  function resize() {
    const scale = Math.min(window.devicePixelRatio || 1, 1.5)
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * scale))
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * scale))
    graphics?.resize(canvas.width, canvas.height)
    graphics?.draw(elapsed)
  }

  function loseContext(event: Event) {
    event.preventDefault()
    graphics = null
    updateAnimation()
  }

  function restoreContext() {
    if (!gl) return
    graphics = createGraphics(gl)
    resize()
    updateAnimation()
  }

  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  motion.addEventListener('change', updateAnimation)
  document.addEventListener('visibilitychange', updateAnimation)
  canvas.addEventListener('webglcontextlost', loseContext)
  canvas.addEventListener('webglcontextrestored', restoreContext)
  resize()
  updateAnimation()

  return () => {
    cancelAnimationFrame(frame)
    observer.disconnect()
    motion.removeEventListener('change', updateAnimation)
    document.removeEventListener('visibilitychange', updateAnimation)
    canvas.removeEventListener('webglcontextlost', loseContext)
    canvas.removeEventListener('webglcontextrestored', restoreContext)
    graphics?.dispose()
  }
}

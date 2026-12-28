export interface RefractionRect {
  x: number
  y: number
  width: number
  height: number
}

export interface RefractionTile extends RefractionRect {
  texture: WebGLTexture
  padding?: number
}

const vertexSource = `
  attribute vec2 position;
  varying vec2 uv;
  void main() {
    uv = vec2(position.x + 1.0, 1.0 - position.y) * 0.5;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`

const fragmentSource = `
  precision highp float;
  varying vec2 uv;
  uniform sampler2D displacementMap;
  uniform sampler2D artwork;
  uniform sampler2D wallpaper;
  uniform vec4 lens;
  uniform vec4 tile;
  uniform vec4 background;
  uniform vec4 sourceClip;
  uniform vec2 bandY;
  uniform vec2 scale;
  uniform bool softPokerGlass;
  uniform float pokerUpperRim;

  void paint(vec3 color, float alpha) {
    gl_FragColor = vec4(color * alpha, alpha);
  }

  void main() {
    float strength = softPokerGlass ? 18.0 : 28.0;
    vec2 offset = (texture2D(displacementMap, uv).rg - 0.5) * strength * scale;
    // 牌桌材质的上沿位移从可见边缘向内衰减。画布顶部的留空也计入坐标。
    if (softPokerGlass && pokerUpperRim > 0.0 && uv.y < pokerUpperRim + 0.22) {
      float upperBand = 1.0 - smoothstep(pokerUpperRim, pokerUpperRim + 0.22, uv.y);
      offset.y = max(offset.y, upperBand * 8.0 * scale.y);
    }
    vec2 screenPoint = lens.xy + uv * lens.zw;
    float edge = softPokerGlass ? smoothstep(0.85, 5.2, length(offset)) : 1.0;
    if (softPokerGlass && (edge <= 0.0 || screenPoint.y < bandY.x || screenPoint.y >= bandY.y)) discard;
    vec2 samplePoint = screenPoint + offset;
    if (any(lessThan(samplePoint, sourceClip.xy)) || any(greaterThan(samplePoint, sourceClip.zw))) discard;
    vec2 local = (samplePoint - tile.xy) / tile.zw;
    if (any(lessThan(local, vec2(0.0))) || any(greaterThan(local, vec2(1.0)))) discard;
    vec4 card = texture2D(artwork, local);
    if (card.a < 0.01) discard;
    if (softPokerGlass) {
      vec4 original = texture2D(artwork, (screenPoint - tile.xy) / tile.zw);
      float coverage = min(card.a, original.a);
      if (coverage < 0.01) discard;
      const vec3 luminance = vec3(0.2126, 0.7152, 0.0722);
      float originalLuma = clamp(dot(original.rgb, luminance) / original.a, 0.0, 1.0);
      float refractedLuma = clamp(dot(card.rgb, luminance) / card.a, 0.0, 1.0);
      float delta = refractedLuma - originalLuma;
      // 让折射的明暗变化叠在原生背景上，避免重绘的卡片颜色盖住实际画面。
      float mask = edge * smoothstep(0.05, 0.82, coverage) * smoothstep(0.018, 0.14, abs(delta));
      float light = min(max(delta, 0.0) / max(1.0 - originalLuma, 0.18), 0.13);
      float shade = min(max(-delta, 0.0) / max(originalLuma, 0.18), 0.48);
      paint(vec3(step(0.0, delta)), mask * (light + shade));
      return;
    }
    vec3 base = texture2D(wallpaper, (samplePoint - background.xy) / background.zw).rgb;
    paint(mix(base, card.rgb, card.a), min(card.a / 0.82, 1.0));
  }
`

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('Unable to allocate a refraction shader')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader
  const message = gl.getShaderInfoLog(shader)
  gl.deleteShader(shader)
  throw new Error(message || 'Unable to compile the refraction shader')
}

function linkProgram(gl: WebGLRenderingContext): WebGLProgram {
  const program = gl.createProgram()
  if (!program) throw new Error('Unable to allocate the refraction program')
  const shaders: WebGLShader[] = []
  try {
    shaders.push(compileShader(gl, gl.VERTEX_SHADER, vertexSource))
    shaders.push(compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource))
    for (const shader of shaders) gl.attachShader(program, shader)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || 'Unable to link the refraction program')
    }
    return program
  } catch (error) {
    gl.deleteProgram(program)
    throw error
  } finally {
    for (const shader of shaders) gl.deleteShader(shader)
  }
}

export function createTabbarRefractionRenderer(
  canvas: HTMLCanvasElement,
  map: HTMLImageElement,
  pokerUpperRim = 0,
) {
  const gl = canvas.getContext('webgl', {
    // WebKit 直接合成预乘的画布像素，半透明采样必须满足 RGB <= alpha。
    alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
  })
  if (!gl) return null

  const program = linkProgram(gl)
  const vertices = gl.createBuffer()
  if (!vertices) {
    gl.deleteProgram(program)
    return null
  }
  const textures = new Set<WebGLTexture>()
  const deleteTexture = (texture: WebGLTexture): void => {
    if (!gl.isContextLost()) gl.deleteTexture(texture)
    textures.delete(texture)
  }
  const dispose = (loseContext = false): void => {
    if (!gl.isContextLost()) {
      for (const texture of textures) gl.deleteTexture(texture)
      gl.deleteBuffer(vertices)
      gl.deleteProgram(program)
      if (loseContext) gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
    textures.clear()
  }
  const upload = (source: TexImageSource, unit: number, premultiply = false): WebGLTexture => {
    if (gl.isContextLost()) throw new Error('WebGL context lost')
    const texture = gl.createTexture()
    if (!texture) throw new Error('Unable to allocate a refraction texture')
    textures.add(texture)
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    try {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply ? 1 : 0)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
      return texture
    } catch (error) {
      deleteTexture(texture)
      throw error
    }
  }

  try {
    gl.useProgram(program)
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const position = gl.getAttribLocation(program, 'position')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
    gl.uniform1i(gl.getUniformLocation(program, 'displacementMap'), 0)
    gl.uniform1i(gl.getUniformLocation(program, 'artwork'), 1)
    gl.uniform1i(gl.getUniformLocation(program, 'wallpaper'), 2)
    gl.uniform1f(gl.getUniformLocation(program, 'pokerUpperRim'), pokerUpperRim)
    const lensUniform = gl.getUniformLocation(program, 'lens')
    const tileUniform = gl.getUniformLocation(program, 'tile')
    const backgroundUniform = gl.getUniformLocation(program, 'background')
    const sourceClipUniform = gl.getUniformLocation(program, 'sourceClip')
    const bandYUniform = gl.getUniformLocation(program, 'bandY')
    const scaleUniform = gl.getUniformLocation(program, 'scale')
    const softGlassUniform = gl.getUniformLocation(program, 'softPokerGlass')

    // Safari 从 Canvas 上传普通像素，避免直接上传 SVG 图片的兼容问题。
    const mapCanvas = document.createElement('canvas')
    mapCanvas.width = map.naturalWidth
    mapCanvas.height = map.naturalHeight
    const mapContext = mapCanvas.getContext('2d')
    if (!mapContext) {
      mapCanvas.width = 0
      mapCanvas.height = 0
      throw new Error('Unable to rasterize the refraction map')
    }
    try {
      mapContext.drawImage(map, 0, 0)
      upload(mapCanvas, 0)
    } finally {
      // 上传完成后立即释放临时 2D Canvas 的 IOSurface 显存。
      mapCanvas.width = 0
      mapCanvas.height = 0
    }

    return {
      isContextLost: () => gl.isContextLost(),
      uploadArtwork: (source: HTMLCanvasElement, softPokerGlass: boolean) => upload(source, 1, softPokerGlass),
      uploadBackground: (source: HTMLImageElement | HTMLCanvasElement) => upload(source, 2),
      deleteTexture,
      dispose,
      draw(lens: RefractionRect, background: RefractionTile, sourceClip: RefractionRect, tiles: RefractionTile[], softPokerGlass: boolean) {
        if (gl.isContextLost()) return
        gl.viewport(0, 0, canvas.width, canvas.height)
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.uniform4f(lensUniform, lens.x, lens.y, lens.width, lens.height)
        gl.uniform2f(scaleUniform, lens.width / canvas.clientWidth, lens.height / canvas.clientHeight)
        gl.uniform1i(softGlassUniform, softPokerGlass ? 1 : 0)
        gl.uniform4f(backgroundUniform, background.x, background.y, background.width, background.height)
        gl.uniform4f(sourceClipUniform, sourceClip.x, sourceClip.y, sourceClip.x + sourceClip.width, sourceClip.y + sourceClip.height)
        gl.activeTexture(gl.TEXTURE2)
        gl.bindTexture(gl.TEXTURE_2D, background.texture)
        gl.activeTexture(gl.TEXTURE1)
        gl.enable(gl.SCISSOR_TEST)
        for (const tile of tiles) {
          const scaleY = canvas.height / lens.height
          const padding = softPokerGlass ? tile.padding ?? 0 : -16
          const top = Math.max(0, Math.floor((tile.y + padding - lens.y) * scaleY))
          const bottom = Math.min(canvas.height, Math.ceil((tile.y + tile.height - padding - lens.y) * scaleY))
          if (top >= bottom) continue
          gl.scissor(0, canvas.height - bottom, canvas.width, bottom - top)
          gl.uniform2f(bandYUniform, tile.y + padding, tile.y + tile.height - padding)
          gl.bindTexture(gl.TEXTURE_2D, tile.texture)
          gl.uniform4f(tileUniform, tile.x, tile.y, tile.width, tile.height)
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
        }
        gl.disable(gl.SCISSOR_TEST)
      },
    }
  } catch (error) {
    dispose()
    throw error
  }
}

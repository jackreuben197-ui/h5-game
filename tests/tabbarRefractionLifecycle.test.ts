import test from 'node:test'
import assert from 'node:assert/strict'
import { createTabbarRefractionRenderer } from '../src/components/Tabbar/tabbarRefractionRenderer.ts'

test('tabbarRefractionRenderer releases temporary mapCanvas and guards lost WebGL contexts', () => {
  const createdCanvases: Array<{ width: number; height: number; getContext: () => unknown }> = []
  const originalDocument = globalThis.document
  ;(globalThis as unknown as { document: unknown }).document = {
    createElement(tag: string) {
      assert.equal(tag, 'canvas')
      const canvas = {
        width: 0,
        height: 0,
        getContext(kind: string) {
          assert.equal(kind, '2d')
          return { drawImage() {} }
        },
      }
      createdCanvases.push(canvas)
      return canvas
    },
  }

  let contextLost = false
  let drawCalls = 0
  let deleteTextureCalls = 0
  let loseContextCalls = 0
  let nextId = 1

  const fakeGl = {
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    COMPILE_STATUS: 3,
    LINK_STATUS: 4,
    ARRAY_BUFFER: 5,
    STATIC_DRAW: 6,
    FLOAT: 7,
    TEXTURE0: 100,
    TEXTURE1: 101,
    TEXTURE2: 102,
    TEXTURE_2D: 8,
    TEXTURE_MIN_FILTER: 9,
    TEXTURE_MAG_FILTER: 10,
    TEXTURE_WRAP_S: 11,
    TEXTURE_WRAP_T: 12,
    LINEAR: 13,
    CLAMP_TO_EDGE: 14,
    UNPACK_PREMULTIPLY_ALPHA_WEBGL: 15,
    RGBA: 16,
    UNSIGNED_BYTE: 17,
    COLOR_BUFFER_BIT: 18,
    SCISSOR_TEST: 19,
    TRIANGLE_STRIP: 20,
    isContextLost: () => contextLost,
    createShader: () => ({ id: nextId++ }),
    shaderSource() {},
    compileShader() {},
    getShaderParameter: () => true,
    deleteShader() {},
    createProgram: () => ({ id: nextId++ }),
    attachShader() {},
    linkProgram() {},
    getProgramParameter: () => true,
    deleteProgram() {},
    createBuffer: () => ({ id: nextId++ }),
    deleteBuffer() {},
    createTexture: () => ({ id: nextId++ }),
    deleteTexture() {
      deleteTextureCalls += 1
    },
    activeTexture() {},
    bindTexture() {},
    texParameteri() {},
    pixelStorei() {},
    texImage2D() {},
    useProgram() {},
    bindBuffer() {},
    bufferData() {},
    getAttribLocation: () => 0,
    enableVertexAttribArray() {},
    vertexAttribPointer() {},
    getUniformLocation: () => ({ id: nextId++ }),
    uniform1i() {},
    uniform1f() {},
    uniform2f() {},
    uniform4f() {},
    viewport() {},
    clear() {},
    enable() {},
    disable() {},
    scissor() {},
    drawArrays() {
      drawCalls += 1
    },
    getExtension(name: string) {
      if (name !== 'WEBGL_lose_context') return null
      return {
        loseContext() {
          loseContextCalls += 1
        },
      }
    },
  }

  const surface = {
    width: 320,
    height: 64,
    clientWidth: 320,
    clientHeight: 64,
    getContext(kind: string) {
      assert.equal(kind, 'webgl')
      return fakeGl
    },
  } as unknown as HTMLCanvasElement

  const map = { naturalWidth: 256, naturalHeight: 64 } as unknown as HTMLImageElement

  try {
    const renderer = createTabbarRefractionRenderer(surface, map, 0.165)
    assert.ok(renderer)
    // mapCanvas backing store must be released immediately after texture upload.
    assert.equal(createdCanvases.length, 1)
    assert.equal(createdCanvases[0].width, 0)
    assert.equal(createdCanvases[0].height, 0)
    assert.equal(renderer.isContextLost(), false)

    const bgTex = renderer.uploadBackground(surface)
    const tileTex = renderer.uploadArtwork(surface, false)
    const rect = { x: 0, y: 0, width: 320, height: 64 }
    renderer.draw(rect, { ...rect, texture: bgTex }, rect, [{ ...rect, texture: tileTex }], false)
    assert.equal(drawCalls, 1)

    // Once context is lost, draw/deleteTexture/dispose must be no-ops and upload must fail cleanly.
    contextLost = true
    assert.equal(renderer.isContextLost(), true)
    renderer.draw(rect, { ...rect, texture: bgTex }, rect, [{ ...rect, texture: tileTex }], false)
    assert.equal(drawCalls, 1)
    assert.throws(() => renderer.uploadArtwork(surface, false), /WebGL context lost/)
    renderer.deleteTexture(tileTex)
    assert.equal(deleteTextureCalls, 0)
    renderer.dispose(true)
    assert.equal(deleteTextureCalls, 0)
    assert.equal(loseContextCalls, 0)

    // Normal unmount disposal with loseContext=true releases the WebGL context.
    contextLost = false
    const renderer2 = createTabbarRefractionRenderer(surface, map, 0)
    assert.ok(renderer2)
    renderer2.dispose(true)
    assert.equal(loseContextCalls, 1)
  } finally {
    ;(globalThis as unknown as { document: unknown }).document = originalDocument
  }
})

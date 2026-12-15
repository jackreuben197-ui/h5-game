/* global document, Image */
import assert from 'node:assert/strict'
import process from 'node:process'

const { chromium } = await import(process.env.H5_PLAYWRIGHT_MODULE || 'playwright-core')
const base = process.env.H5_AUDIT_BASE || 'http://127.0.0.1:5174'
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})

try {
  const page = await browser.newPage()
  await page.route(`${base}/__tabbar-alpha`, route => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><title>Tabbar alpha audit</title>',
  }))
  await page.goto(`${base}/__tabbar-alpha`)

  const result = await page.evaluate(async () => {
    const { createTabbarRefractionRenderer } = await import('/src/components/Tabbar/tabbarRefractionRenderer.ts')
    const map = new Image()
    map.src = '/src/assets/icons/tabbar-refraction-map.svg'
    await map.decode()

    const canvas = document.createElement('canvas')
    canvas.width = 329
    canvas.height = 63
    document.body.append(canvas)
    const straightTop = 0.165
    const renderer = createTabbarRefractionRenderer(canvas, map, straightTop)
    const gl = canvas.getContext('webgl')
    const artwork = document.createElement('canvas')
    artwork.width = canvas.width
    artwork.height = canvas.height + 20
    const paint = artwork.getContext('2d')
    // Two columns with a transparent gutter and a feature near each edge of the lens.
    for (const [x, width] of [[0, 148], [181, 148]]) {
      paint.fillStyle = 'rgba(20, 45, 95, 0.78)'
      paint.fillRect(x, 0, width, artwork.height)
      paint.fillStyle = 'rgba(245, 248, 252, 0.9)'
      paint.fillRect(x, 16, width, 3)
      paint.fillRect(x, 31, width, 3)
      paint.fillRect(x, 61, width, 3)
    }

    const wallpaper = document.createElement('canvas')
    wallpaper.width = wallpaper.height = 1
    const background = { x: 0, y: 0, width: 1, height: 1, texture: renderer.uploadBackground(wallpaper) }
    const lens = { x: 0, y: 0, width: canvas.width, height: canvas.height }
    const clip = { ...lens, y: -10, height: artwork.height }

    const cases = [false, true].map(poker => {
      const texture = renderer.uploadArtwork(artwork, poker)
      renderer.draw(lens, background, clip, [{ ...clip, texture, padding: 10 }], poker)
      const pixels = new Uint8Array(canvas.width * canvas.height * 4)
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      renderer.deleteTexture(texture)

      let invalidPremultiplication = 0
      let edgePixels = 0
      let upperLeftPixels = 0
      let upperRightPixels = 0
      let gutterPixels = 0
      let centerPixels = 0
      let brightest = 0
      for (let y = 0; y < canvas.height; y++) {
        for (let x = 0; x < canvas.width; x++) {
          const i = (y * canvas.width + x) * 4
          const alpha = pixels[i + 3]
          const brightestChannel = Math.max(pixels[i], pixels[i + 1], pixels[i + 2])
          brightest = Math.max(brightest, brightestChannel)
          if (brightestChannel > alpha + 1) invalidPremultiplication++
          if (alpha > 0 && (y < 12 || y >= canvas.height - 12)) edgePixels++
          const fromTop = canvas.height - 1 - y
          if (alpha > 0 && fromTop >= 11 && fromTop <= 19) {
            if (x >= 42 && x < 148) upperLeftPixels++
            if (x >= 181 && x < 287) upperRightPixels++
          }
          if (alpha > 0 && x >= 158 && x <= 170) gutterPixels++
          if (alpha > 0 && x >= 42 && x < 287 && y >= 24 && y < 39) centerPixels++
        }
      }
      return { poker, invalidPremultiplication, edgePixels, upperLeftPixels, upperRightPixels, gutterPixels, centerPixels, brightest }
    })
    const { premultipliedAlpha } = gl.getContextAttributes()
    renderer.dispose()
    return { premultipliedAlpha, cases }
  })

  assert.equal(result.premultipliedAlpha, true)
  for (const sample of result.cases) {
    assert.equal(sample.invalidPremultiplication, 0, 'every RGB channel must fit inside the stored alpha')
    assert.ok(sample.edgePixels > 0, 'the glass retains edge refraction')
    assert.equal(sample.gutterPixels, 0, 'the gap between the two cards stays transparent')
    if (sample.poker) {
      assert.ok(sample.upperLeftPixels > 0 && sample.upperRightPixels > 0, 'both poker columns refract below the clipped top rim')
      assert.equal(sample.centerPixels, 0, 'the poker profile leaves the native backdrop visible in the center')
      assert.ok(sample.brightest <= 34, 'the poker profile caps added edge light at 13 percent')
    }
  }
  process.stdout.write('WebGL alpha, refracted edges and card gaps passed\n')
} finally {
  await browser.close()
}

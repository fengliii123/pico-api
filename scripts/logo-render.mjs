// Render the FINAL logo (candidate B — paper plane) at all icon sizes.
// Source of truth: the inline SVG below (candidate B from
// logo-candidates.mjs). Re-run after any logo tweak:
//   node scripts/logo-render.mjs
// Writes public/icons/{16,32,48,128}.png + docs/assets/icon-128.png.
import { chromium } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0E9E7F"/>
      <stop offset="100%" stop-color="#065F4C"/>
    </linearGradient>
  </defs>
  <rect width="128" height="128" rx="28" fill="url(#bg)"/>
  <path d="M30 62 L98 34 L74 96 L60 72 Z" fill="#FFFFFF"/>
  <path d="M60 72 L98 34 L74 96 Z" fill="#BDF5E7"/>
</svg>`

const sizes = [16, 32, 48, 128]
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 300, height: 300 } })

await page.setContent(`<!doctype html><html><body style="margin:0">${svg}</body></html>`)
await page.waitForTimeout(100)
const handle = page.locator('svg')

for (const size of sizes) {
  const buf = await handle.screenshot({ type: 'png' })
  // Downscale via canvas in-page for crisp small sizes.
  const b64 = buf.toString('base64')
  const out = await page.evaluate(async ({ b64, size }) => {
    const img = new Image()
    await new Promise(r => { img.onload = r; img.src = 'data:image/png;base64,' + b64 })
    const c = document.createElement('canvas')
    c.width = size; c.height = size
    const ctx = c.getContext('2d')
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, size, size)
    return c.toDataURL('image/png').split(',')[1]
  }, { b64, size })
  await writeFile(join('public', 'icons', `${size}.png`), Buffer.from(out, 'base64'))
  console.log(`public/icons/${size}.png written`)
}
// Landing favicon
const icon128 = await (await import('node:fs/promises')).readFile(join('public', 'icons', '128.png'))
await (await import('node:fs/promises')).writeFile(join('docs', 'assets', 'icon-128.png'), icon128)
console.log('docs/assets/icon-128.png written')

await browser.close()

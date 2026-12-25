// One-shot: render 4 logo redesign candidates at 128px + a 16px legibility strip.
// Output: store/logo-candidates/{a,b,c,d}-128.png + strip-16.png
import { chromium } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const OUT = join(process.cwd(), 'store', 'logo-candidates')
await mkdir(OUT, { recursive: true })

// Shared gradient (brand teal, matches 2.x UI accent family)
const GRAD = `
  <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
    <stop offset="0%" stop-color="#0E9E7F"/>
    <stop offset="100%" stop-color="#065F4C"/>
  </linearGradient>`

// A — P monogram: bold geometric P, bowl open toward a signal dot
const A = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  ${GRAD}
  <rect width="128" height="128" rx="28" fill="url(#bg)"/>
  <text x="64" y="94" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif"
        font-size="82" font-weight="800" fill="#FFFFFF" text-anchor="middle">P</text>
  <circle cx="64" cy="104" r="6" fill="#2EE6C2"/>
</svg>`

// B — send / paper-plane (matches the Send button motif)
const B = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  ${GRAD}
  <rect width="128" height="128" rx="28" fill="url(#bg)"/>
  <path d="M30 62 L98 34 L74 96 L60 72 Z" fill="#FFFFFF"/>
  <path d="M60 72 L98 34 L74 96 Z" fill="#BDF5E7"/>
</svg>`

// C — terminal prompt `>_` (developer tool identity)
const C = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  ${GRAD}
  <rect width="128" height="128" rx="28" fill="url(#bg)"/>
  <path d="M34 44 L60 66 L34 88" stroke="#FFFFFF" stroke-width="14" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="70" y="80" width="26" height="13" rx="6.5" fill="#2EE6C2"/>
</svg>`

// D — lightning bolt in speech-bubble-ish rounded square (fast + lightweight)
const D = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  ${GRAD}
  <rect width="128" height="128" rx="28" fill="url(#bg)"/>
  <path d="M74 20 L38 72 H62 L54 108 L92 54 H66 Z" fill="#FFFFFF"/>
</svg>`

const candidates = { a: A, b: B, c: C, d: D }

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 200, height: 200 } })

for (const [k, svg] of Object.entries(candidates)) {
  await page.setContent(`<!doctype html><html><body style="margin:0">${svg}</body></html>`)
  await page.waitForTimeout(100)
  const buf = await page.locator('svg').screenshot({ type: 'png' })
  await writeFile(join(OUT, `${k}-128.png`), buf)
  console.log(`${k}-128.png written`)
}

// 16px legibility strip: all four side by side at 16px + 32px
const strip = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${16 * 4 * 6} 96">
  ${Object.entries(candidates).map(([k, svg], i) =>
    `<g transform="translate(${i * 384}, 0)"><g transform="translate(8,8) scale(1.5)">${svg.replace('viewBox="0 0 128 128"', 'width="80" height="80"')}</g></g>`
  ).join('')}
</svg>`
await page.setContent(`<!doctype html><html><body style="margin:0;background:#222">${strip}</body></html>`)
await page.waitForTimeout(100)
const stripBuf = await page.screenshot({ type: 'png' })
await writeFile(join(OUT, 'legibility-strip.png'), stripBuf)
console.log('legibility-strip.png written')

await browser.close()

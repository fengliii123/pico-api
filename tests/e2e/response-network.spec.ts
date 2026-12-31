// Response rendering & network behaviors: SSE streaming, binary download
// (zip/pdf), error statuses, redirects (follow/manual), timeout, cancel.
import { expect, test, type Page } from '@playwright/test'

const FIX = 'http://127.0.0.1:8896'

async function openApp(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('mp2:onboarded', '1')
  })
  await page.goto('/options.html')
  await page.locator('input[placeholder*="api.example.com"]').first().waitFor({ timeout: 15_000 })
}

async function sendTo(page: Page, url: string) {
  await page.locator('input.url-input').fill(url)
  await page.getByRole('button', { name: /发送/ }).first().click()
}

async function setFollowRedirects(page: Page, on: boolean) {
  await page.getByRole('button', { name: /更多/ }).click()
  await page.locator('.ant-drawer').getByText('设置', { exact: true }).click()
  const drawer = page.locator('.ant-drawer')
  const sw = drawer.locator('button[role="switch"], .ant-switch').first()
  const isOn = await sw.evaluate(el => el.getAttribute('aria-checked') ?? el.className.includes('ant-switch-checked'))
  if ((on && !isOn) || (!on && isOn)) await sw.click()
  await page.keyboard.press('Escape')
}

test.describe('streaming & binary', () => {
  test('SSE stream renders live events and final body', async ({ page }) => {
    await openApp(page)
    await sendTo(page, `${FIX}/sse`)
    // Streaming indicator appears while chunks arrive (2s total).
    await expect(page.locator('main')).toContainText(/seq/, { timeout: 10_000 })
    // Event-level live view: named events render as cards with ids while
    // the stream is in flight.
    await expect(page.locator('.sse-event').first()).toBeVisible({ timeout: 10_000 })
    await expect(page.locator('.sse-event-name').first()).toHaveText('delta')
    await expect(page.locator('.sse-event-id').first()).toHaveText(/id: \d+/)
    // Final body has all 10 events.
    await expect(page.locator('main')).toContainText('"seq":10', { timeout: 10_000 })
    await expect(page.locator('main')).toContainText('200')
  })

  test('zip response shows a download card; saved file keeps PK magic bytes', async ({ page }) => {
    await openApp(page)
    await sendTo(page, `${FIX}/binary/zip`)
    const card = page.locator('main').getByText('promo.zip')
    await expect(card).toBeVisible({ timeout: 15_000 })

    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 15_000 }),
      page.getByRole('button', { name: /下载/ }).click()
    ])
    expect(download.suggestedFilename()).toBe('promo.zip')
    const path = await download.path()
    const { readFileSync } = await import('node:fs')
    const buf = readFileSync(path!)
    expect(buf.length).toBe(300)
    expect(buf[0]).toBe(0x50)
    expect(buf[1]).toBe(0x4b)
  })

  test('pdf response renders an inline preview and a download control', async ({ page }) => {
    await openApp(page)
    await sendTo(page, `${FIX}/binary/pdf`)
    await expect(page.locator('main iframe').first()).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('button', { name: /下载/ })).toBeVisible()
  })
})

test.describe('statuses & redirects', () => {
  test('500 renders the status and the server error body', async ({ page }) => {
    await openApp(page)
    await sendTo(page, `${FIX}/status/500`)
    await expect(page.locator('main')).toContainText('500', { timeout: 15_000 })
    await expect(page.locator('main')).toContainText('boom from fixture')
  })

  test('redirect is followed by default (302 → final 200 body)', async ({ page }) => {
    await openApp(page)
    await sendTo(page, `${FIX}/redirect`)
    await expect(page.locator('main')).toContainText('Leanne', { timeout: 15_000 })
  })

  test('follow-redirects off surfaces the redirect instead of the target', async ({ page }) => {
    await openApp(page)
    await setFollowRedirects(page, false)
    await sendTo(page, `${FIX}/redirect`)
    // Must NOT silently follow; whatever is shown, it's not the target body.
    await expect(page.locator('main')).not.toContainText('Leanne', { timeout: 15_000 })
    // Some honest signal must appear (redirect label / status / notice).
    await expect(page.locator('main')).toContainText(/Redirect|重定向|302|0/)
  })

  test('request timeout surfaces a timeout error', async ({ page }) => {
    await openApp(page)
    await page.getByRole('button', { name: /更多/ }).click()
    await page.locator('.ant-drawer').getByText('设置', { exact: true }).click()
    const drawer = page.locator('.ant-drawer')
    // Timeout input: antd InputNumber under the 请求超时 section.
    const num = drawer.locator('.ant-input-number-input').first()
    await num.fill('1000')
    await num.press('Enter')
    await page.keyboard.press('Escape')
    await sendTo(page, `${FIX}/delay?ms=6000`)
    await expect(page.locator('main')).toContainText(/超时|timed? ?out/i, { timeout: 15_000 })
  })

  test('connection refused surfaces as a connect hint, not raw "Failed to fetch"', async ({ page }) => {
    await openApp(page)
    // Port 59999 is not listening — the exact scenario the user saw as a
    // bare "Failed to fetch" instead of the browser's "refused to connect".
    await sendTo(page, 'http://127.0.0.1:59999/v1/promotion/downloadQrCodeZip')
    // The main message must be the classified connect hint (plus its
    // localized 原因 hint); the raw TypeError only survives in the
    // collapsed 原始错误 line for power users.
    await expect(page.locator('main')).toContainText(/无法连接 127\.0\.0\.1/, { timeout: 15_000 })
    await expect(page.locator('main')).toContainText('拒绝了连接请求')
    await expect(page.locator('main')).toContainText(/此 host:port 无服务监听/)
  })

  test('cancel aborts an in-flight request', async ({ page }) => {
    await openApp(page)
    await sendTo(page, `${FIX}/delay?ms=8000`)
    const cancel = page.locator('.url-cancel')
    await expect(cancel).toBeVisible({ timeout: 5_000 })
    await cancel.click()
    await expect(page.locator('main')).toContainText(/已取消|取消|aborted|cancel/i, { timeout: 10_000 })
  })
})

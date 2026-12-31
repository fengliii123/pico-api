// History (auto-save/restore), app settings drawer (theme/locale), command
// palette, request lifecycle extras (save/duplicate).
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

test.describe('history', () => {
  test('send is auto-recorded; entry restores the snapshot', async ({ page }) => {
    await openApp(page)
    await sendTo(page, `${FIX}/users/1`)
    await expect(page.locator('main')).toContainText('Leanne', { timeout: 15_000 })

    // Open the history panel in the sidebar.
    await page.locator('.sidebar').getByRole('button', { name: 'history' }).click()
    const entry = page.locator('.history-entry .entry-main').first()
    await expect(entry).toBeVisible({ timeout: 10_000 })

    // New draft, then restore from history: URL comes back.
    await page.locator('input.url-input').fill(`${FIX}/echo-headers`)
    await entry.click()
    await expect(page.locator('input.url-input')).toHaveValue(`${FIX}/users/1`, { timeout: 10_000 })

    // Restoring is OPENING, not editing — no unsaved dot until the user
    // actually edits. (Regression: history restore ran through the
    // field setters, each of which flagged the draft dirty.)
    if (await page.locator('.request-tabbar').isVisible()) {
      await expect(page.locator('.req-tab-dirty')).toHaveCount(0, { timeout: 5_000 })
    }
    await page.locator('input.url-input').fill(`${FIX}/users/2`)
    if (await page.locator('.request-tabbar').isVisible()) {
      await expect(page.locator('.req-tab-dirty').first()).toBeVisible({ timeout: 5_000 })
    }
  })
})

test.describe('request lifecycle', () => {
  test('save → rename → appears in tree; duplicate creates a copy', async ({ page }) => {
    await openApp(page)
    await page.getByRole('textbox', { name: /请求名称/ }).fill('e2e saved req')
    await page.locator('input.url-input').fill(`${FIX}/users/1`)
    await page.getByRole('button', { name: /保存/ }).first().click()
    await page.locator('.fp-item').filter({ hasText: /未归档/ }).click()

    const row = page.locator('.tree-row').filter({ hasText: 'e2e saved req' })
    await expect(row).toBeVisible({ timeout: 10_000 })

    // Duplicate via context menu.
    await row.click({ button: 'right' })
    await page.getByText('创建副本', { exact: true }).click()
    await expect(page.locator('.tree-row').filter({ hasText: 'e2e saved req' }).nth(1)).toBeVisible({ timeout: 10_000 })

    // Delete both to leave the tree clean (two danger-menu deletes).
    for (let i = 0; i < 2; i++) {
      const target = page.locator('.tree-row').filter({ hasText: 'e2e saved req' }).first()
      await target.click({ button: 'right' })
      await page.getByText(/删除|Delete/i).click()
      // Confirm dialog if any.
      const ok = page.getByRole('button', { name: /^(确 定|OK|删 除|Delete)$/ })
      if (await ok.isVisible({ timeout: 1500 }).catch(() => false)) await ok.click()
    }
    await expect(page.locator('.tree-row').filter({ hasText: 'e2e saved req' })).toHaveCount(0, { timeout: 10_000 })
  })
})

test.describe('settings & theming', () => {
  test('theme toggle persists and repaints the app', async ({ page }) => {
    await openApp(page)
    await page.locator('.sidebar').getByRole('button', { name: /设置/ }).click()
    const modal = page.locator('.ant-modal')
    const dark = modal.locator('.ant-segmented-item-label').filter({ hasText: '深色' })
    await expect(dark).toBeVisible({ timeout: 10_000 })
    await dark.click()
    await expect
      .poll(async () => await page.evaluate(() => localStorage.getItem('mp2:theme')), { timeout: 5000 })
      .toBe('"dark"')

    // Back to light for cleanliness.
    await modal.locator('.ant-segmented-item-label').filter({ hasText: '浅色' }).click()
    await expect
      .poll(async () => await page.evaluate(() => localStorage.getItem('mp2:theme')), { timeout: 5000 })
      .toBe('"light"')
  })

  test('cookie viewer shows the extension-only hint outside the extension runtime', async ({ page }) => {
    await openApp(page)
    await page.locator('.sidebar').getByRole('button', { name: /设置/ }).click()
    const modal = page.locator('.ant-modal')
    await expect(modal).toBeVisible({ timeout: 10_000 })
    // Preview/dev mode has no chrome.cookies API — the section must say so
    // instead of rendering an empty list.
    await expect(modal.locator('.cookie-unsupported')).toContainText('Cookie 列表仅在扩展环境中可用。', { timeout: 5000 })
  })

  test('locale switch relabels the UI and renames untouched seeds', async ({ page }) => {
    // Seeds must RUN (no seededExamples guard) so the examples folder exists
    // in zh and can be renamed by the locale switch.
    await page.addInitScript(() => {
      localStorage.setItem('mp2:onboarded', '1')
    })
    await page.goto('/options.html')
    await page.locator('.sidebar').getByRole('button', { name: /设置/ }).click()
    const modal = page.locator('.ant-modal')
    const en = modal.locator('.locale-btn').filter({ hasText: /English/i })
    await expect(en).toBeVisible({ timeout: 10_000 })
    await en.click()

    // Locale switch reloads the page after a moment — wait for it, then
    // assert the relabelled send button and the renamed seed example.
    await page.waitForLoadState('load')
    await expect(page.getByRole('button', { name: /^send$/i }).first()).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('.tree-row').filter({ hasText: /demo user/i }).first()).toBeVisible({ timeout: 20_000 })
  })

  test('autoSaveHistory can be turned off — sends stop recording', async ({ page }) => {
    await openApp(page)
    await page.locator('.sidebar').getByRole('button', { name: /设置/ }).click()
    const modal = page.locator('.ant-modal')
    // First behaviour switch = 自动保存历史.
    await modal.locator('.ant-switch').first().click()
    await page.keyboard.press('Escape')

    await sendTo(page, `${FIX}/users/1`)
    await expect(page.locator('main')).toContainText('Leanne', { timeout: 15_000 })

    await page.locator('.sidebar').getByRole('button', { name: 'history' }).click()
    await expect(page.locator('.history-entry')).toHaveCount(0, { timeout: 10_000 })
  })
})

test.describe('command palette', () => {
  test('palette opens with Cmd/Ctrl+K, lists actions, closes on Escape', async ({ page }) => {
    await openApp(page)
    await page.keyboard.press('ControlOrMeta+k')
    const input = page.getByPlaceholder(/搜索请求|search/i).first()
    await expect(input).toBeVisible({ timeout: 10_000 })
    await page.keyboard.press('Escape')
    await expect(input).toBeHidden({ timeout: 5_000 })
  })
})

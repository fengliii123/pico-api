// cURL import/export coverage — the highest-churn area (1.1.4–1.1.6 fixes:
// Windows CMD, PowerShell, no-value `-H 'Name;'`, JSON beautify, export
// round-trip). Fixture server must be running (playwright webServer starts it).
import { expect, test } from '@playwright/test'

const FIX = 'http://127.0.0.1:8896'

async function openApp(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    localStorage.setItem('mp2:onboarded', '1')
  })
  await page.goto('/options.html')
  await page.locator('input[placeholder*="api.example.com"]').first().waitFor({ timeout: 15_000 })
}

async function openImportAndPaste(page: import('@playwright/test').Page, cmd: string) {
  await page.locator('.sidebar').getByRole('button', { name: 'import' }).click()
  await page.getByPlaceholder(/v1\/users/).fill(cmd)
  await page.getByRole('button', { name: /导入/ }).click()
}

// Header table: read all key/value input values regardless of DOM nesting.
async function headerRows(page: import('@playwright/test').Page): Promise<Array<{ key: string; value: string }>> {
  await page.getByRole('tab', { name: /请求头/ }).click()
  const keys = await page.getByPlaceholder(/请求头/).evaluateAll(els => els.map(e => (e as HTMLInputElement).value))
  const vals = await page.getByPlaceholder('值').evaluateAll(els => els.map(e => (e as HTMLInputElement).value))
  return keys.map((key, i) => ({ key, value: vals[i] ?? '' }))
}

test.describe('curl import', () => {
  test('POSIX curl with no-value header, cookie, JSON body → full editor state', async ({ page }) => {
    await openApp(page)
    await openImportAndPaste(page, [
      `curl ${FIX}/echo-headers \\`,
      `  -X POST \\`,
      `  -H 'Accept: application/json, text/plain, */*' \\`,
      `  -H 'Connection: keep-alive' \\`,
      `  -H 'Content-Type: application/json' \\`,
      `  -H 'Cookie: ATLANTIS_SESSION_ID=bZbBkq+kayPGE/aO; X-System-Id=1' \\`,
      `  -H 'Origin: http://web.test.xinke.biz' \\`,
      `  -H 'Referer: http://web.test.xinke.biz/promotion' \\`,
      `  -H 'User-Agent: Mozilla/5.0 (Macintosh) Chrome/159 Safari/537.36' \\`,
      `  -H 'X-Content-Si;' \\`,
      `  -H 'X-Service-Name: zat-tulips-bops' \\`,
      `  --data-raw '{`,
      `  "promotionIds": [`,
      `    11032516,`,
      `    11032515`,
      `  ]`,
      `}'`
    ].join('\n'))

    // Import creates a request named after the URL path and opens it.
    const row = page.locator('.tree-row').filter({ hasText: /downloadQrCodeHeaders|echo-headers|download/i }).first()
    await expect(row).toBeVisible({ timeout: 10_000 })
    await row.click()

    await expect(page.locator('input.url-input')).toHaveValue(`${FIX}/echo-headers`)

    const rows = await headerRows(page)
    const byKey = new Map(rows.map(r => [r.key, r.value]))
    expect(byKey.get('Cookie')).toBe('ATLANTIS_SESSION_ID=bZbBkq+kayPGE/aO; X-System-Id=1')
    // The no-value header must survive as a valid name with an EMPTY value,
    // never as a key containing the curl ';' syntax.
    expect(byKey.get('X-Content-Si')).toBe('')
    expect(rows.some(r => r.key.includes(';'))).toBe(false)
    expect(byKey.get('User-Agent')).toContain('Chrome/159')

    // Body: raw JSON, beautified to 2-space on import.
    await page.getByRole('tab', { name: /请求体/ }).click()
    const cm = page.locator('.raw-editor-cm .cm-content')
    await expect(cm).toContainText('"promotionIds"')
    await expect(cm).toContainText('11032515')

    // Sending the imported request in web mode still delivers body + headers
    // that aren't browser-banned.
    await page.locator('input.url-input').fill(`${FIX}/echo-headers`)
    await page.getByRole('button', { name: /发送/ }).first().click()
    await expect(page.locator('main')).toContainText('"promotionIds"', { timeout: 15_000 })
    await expect(page.locator('main')).toContainText('zat-tulips-bops')
  })

  test('Windows CMD curl (^ escapes, ^ line continuation)', async ({ page }) => {
    await openApp(page)
    const cmd = [
      `curl ^"${FIX}/echo-headers^" ^`,
      `  -X ^"POST^" ^`,
      `  -H ^"Content-Type: application/json^" ^`,
      `  -H ^"X-Cmd-Header: from-windows^" ^`,
      `  --data-raw ^"{^\"name^\":^\"abc^\"}^"`
    ].join('\r\n')
    await openImportAndPaste(page, cmd)

    const row = page.locator('.tree-row').filter({ hasText: /echo-headers/i }).first()
    await expect(row).toBeVisible({ timeout: 10_000 })
    await row.click()

    await expect(page.locator('input.url-input')).toHaveValue(`${FIX}/echo-headers`)
    const rows = await headerRows(page)
    const byKey = new Map(rows.map(r => [r.key, r.value]))
    expect(byKey.get('X-Cmd-Header')).toBe('from-windows')
    await page.getByRole('tab', { name: /请求体/ }).click()
    await expect(page.locator('.raw-editor-cm .cm-content')).toContainText('"abc"')
  })

  test('PowerShell curl (backtick continuation)', async ({ page }) => {
    await openApp(page)
    const ps = [
      `curl '${FIX}/echo-headers' \``,
      `  -X 'POST' \``,
      `  -H 'X-Ps-Header: ok' \``,
      `  --data-raw '{\\"a\\":1}'`
    ].join('\n')
    await openImportAndPaste(page, ps)

    const row = page.locator('.tree-row').filter({ hasText: /echo-headers/i }).first()
    await expect(row).toBeVisible({ timeout: 10_000 })
    await row.click()
    const rows = await headerRows(page)
    const byKey = new Map(rows.map(r => [r.key, r.value]))
    expect(byKey.get('X-Ps-Header')).toBe('ok')
  })

  test('-F form import: text and file rows', async ({ page }) => {
    await openApp(page)
    await openImportAndPaste(page, `curl ${FIX}/echo-headers -F 'a=1' -F 'up=@/tmp/pic.png'`)

    const row = page.locator('.tree-row').filter({ hasText: /echo-headers/i }).first()
    await expect(row).toBeVisible({ timeout: 10_000 })
    await row.click()
    await page.getByRole('tab', { name: /请求体/ }).click()
    await expect(page.getByText('form-data', { exact: true })).toBeVisible()
    // Text field visible; file field keeps its filename in the model row.
    await expect(page.getByPlaceholder(/字段名|字段值/).first()).toHaveValue('a')
    const names = await page.getByPlaceholder('字段名').evaluateAll(els => els.map(e => (e as HTMLInputElement).value))
    expect(names).toContain('up')
  })

  test('-b cookie and -u basic auth map to header rows', async ({ page }) => {
    await openApp(page)
    await openImportAndPaste(page, `curl ${FIX}/echo-headers -b 'sid=abc' -u 'user:p@ss'`)

    const row = page.locator('.tree-row').filter({ hasText: /echo-headers/i }).first()
    await expect(row).toBeVisible({ timeout: 10_000 })
    await row.click()
    const rows = await headerRows(page)
    const byKey = new Map(rows.map(r => [r.key, r.value]))
    expect(byKey.get('Cookie')).toBe('sid=abc')
    expect(byKey.get('Authorization')).toBe('Basic ' + Buffer.from('user:p@ss').toString('base64'))
  })
})

test.describe('curl export round-trip', () => {
  test('empty-value header exports as `-H \'Name;\'`', async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await openApp(page)

    // Build a request with an empty-value header and save it so the tree
    // context menu can export it.
    await page.getByRole('textbox', { name: /请求名称/ }).fill('e2e-export')
    await page.locator('input.url-input').fill(`${FIX}/echo-headers`)
    await page.getByRole('tab', { name: /请求头/ }).click()
    await page.getByPlaceholder(/请求头/).first().fill('X-Content-Si')
    // value stays empty
    await page.getByRole('button', { name: /保存/ }).first().click()
    // First save of a new request prompts the folder picker — pick root.
    await page.locator('.fp-item').filter({ hasText: /未归档/ }).click()
    const row = page.locator('.tree-row').filter({ hasText: 'e2e-export' }).first()
    await expect(row).toBeVisible({ timeout: 10_000 })

    await row.click({ button: 'right' })
    await page.getByText(/复制为 cURL|Copy as cURL/i).click()

    const clip = await page.evaluate(() => navigator.clipboard.readText())
    expect(clip).toContain(`curl ${FIX}/echo-headers`)
    expect(clip).toContain(`-H 'X-Content-Si;'`)
    expect(clip).not.toContain(`-H 'X-Content-Si: '`)
  })

  test('exported curl re-imports to the same model (round-trip)', async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await openApp(page)

    await page.getByRole('textbox', { name: /请求名称/ }).fill('e2e-roundtrip')
    await page.locator('input.url-input').fill(`${FIX}/echo-headers`)
    await page.getByRole('tab', { name: /请求头/ }).click()
    await page.getByPlaceholder(/请求头/).first().fill('X-Content-Si')
    await page.getByRole('button', { name: /保存/ }).first().click()
    await page.locator('.fp-item').filter({ hasText: /未归档/ }).click()
    const row = page.locator('.tree-row').filter({ hasText: 'e2e-roundtrip' }).first()
    await expect(row).toBeVisible({ timeout: 10_000 })

    await row.click({ button: 'right' })
    await page.getByText(/复制为 cURL|Copy as cURL/i).click()
    const clip = await page.evaluate(() => navigator.clipboard.readText())

    // Re-import the exported command and expect the identical header state.
    await openImportAndPaste(page, clip)
    const row2 = page.locator('.tree-row').filter({ hasText: /echo-headers/i }).first()
    await expect(row2).toBeVisible({ timeout: 10_000 })
    await row2.click()
    const rows = await headerRows(page)
    expect(rows.some(r => r.key === 'X-Content-Si' && r.value === '')).toBe(true)
    expect(rows.some(r => r.key.includes(';'))).toBe(false)
  })
})

// Recently-touched surfaces without prior coverage: Request Templates
// modal (thunderbolt) and the export modal's Postman Collection format.
import { expect, test, type Page } from '@playwright/test'

async function openApp(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('mp2:onboarded', '1')
  })
  await page.goto('/options.html')
  await page.locator('input.url-input').first().waitFor({ timeout: 15_000 })
}

test.describe('request templates', () => {
  test('opens, switches category, applies a template to the draft', async ({ page }) => {
    await openApp(page)
    await page.locator('.sidebar .header-btn').nth(1).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('Request Templates', { timeout: 8000 })

    // Category switch highlights the item and filters the list.
    const webhookCat = dialog.locator('.category-item').filter({ hasText: 'Webhook' })
    await webhookCat.click()
    await expect(webhookCat).toHaveClass(/active/, { timeout: 5000 })

    // Apply the first template card — modal closes, draft is filled.
    const before = await page.locator('input.url-input').inputValue()
    await dialog.locator('.template-card').first().click()
    await expect(page.getByRole('dialog')).toBeHidden({ timeout: 8000 })
    const after = await page.locator('input.url-input').inputValue()
    expect(after).not.toBe(before)
  })
})

test.describe('export modal formats', () => {
  test('Postman Collection is the default export format', async ({ page }) => {
    await openApp(page)
    await page.locator('.sidebar').getByRole('button', { name: /export/i }).click()
    const dialog = page.getByRole('dialog')
    await dialog.waitFor({ timeout: 8000 })

    // Format segmented defaults to Postman Collection.
    const postmanOpt = dialog.locator('.ant-segmented-item').filter({ hasText: 'Postman Collection' })
    await expect(postmanOpt).toHaveClass(/ant-segmented-item-selected/, { timeout: 5000 })
  })

  test('switching formats swaps the segmented selection', async ({ page }) => {
    await openApp(page)
    await page.locator('.sidebar').getByRole('button', { name: /export/i }).click()
    const dialog = page.getByRole('dialog')
    await dialog.waitFor({ timeout: 8000 })
    const openapiOpt = dialog.locator('.ant-segmented-item').filter({ hasText: 'OpenAPI' })
    await openapiOpt.click()
    await expect(openapiOpt).toHaveClass(/ant-segmented-item-selected/, { timeout: 5000 })
    // And switching back works.
    await dialog.locator('.ant-segmented-item').filter({ hasText: 'Postman Collection' }).click()
    await expect(dialog.locator('.ant-segmented-item').filter({ hasText: 'Postman Collection' })).toHaveClass(
      /ant-segmented-item-selected/, { timeout: 5000 }
    )
  })

  test('downloading Postman format names the file .postman_collection.json', async ({ page }) => {
    await openApp(page)
    await page.locator('.sidebar').getByRole('button', { name: /export/i }).click()
    const dialog = page.getByRole('dialog')
    await dialog.locator('.ant-segmented-item').filter({ hasText: 'Postman Collection' }).click()
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 10_000 }),
      dialog.getByRole('button', { name: /download|下载/i }).last().click()
    ])
    expect(download.suggestedFilename()).toMatch(/\.postman_collection\.json$/)
  })
})

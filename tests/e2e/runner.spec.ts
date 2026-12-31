// Collection runner (minimal): folder context menu → run → ordered sends
// with a result summary.
import { expect, test, type Page } from '@playwright/test'

const FIX = 'http://127.0.0.1:8896'

async function openApp(page: Page) {
  await page.addInitScript(() => localStorage.setItem('mp2:onboarded', '1'))
  await page.goto('/options.html')
  await page.locator('input.url-input').first().waitFor({ timeout: 15_000 })
}

async function saveCurrentTo(page: Page, name: string, url: string, folder: string) {
  await page.getByRole('textbox', { name: /请求名称/ }).fill(name)
  await page.locator('input.url-input').fill(url)
  await page.getByRole('button', { name: /保存/ }).first().click()
  await page.locator('.fp-item').filter({ hasText: folder }).click()
  await expect(page.locator('.tree-row').filter({ hasText: name })).toBeVisible({ timeout: 10_000 })
}

test('run folder sends each request in order and summarizes results', async ({ page }) => {
  await openApp(page)

  // Create a folder via the tree toolbar button (prompt → name → Enter).
  await page.locator('button').filter({ hasText: '新建文件夹' }).first().click()
  await page.locator('.ant-modal input').first().fill('RunnerE2E')
  await page.keyboard.press('Enter')
  const folderRow = page.locator('.tree-row').filter({ hasText: 'RunnerE2E' })
  await expect(folderRow).toBeVisible({ timeout: 10_000 })

  // Two fixture-backed requests saved into that folder.
  await saveCurrentTo(page, 'r1', `${FIX}/users/1`, 'RunnerE2E')
  await page.locator('button[title*="清空当前草稿"]').click()
  await saveCurrentTo(page, 'r2', `${FIX}/echo-headers`, 'RunnerE2E')

  // Folder context menu → 运行文件夹.
  await folderRow.first().click({ button: 'right' })
  await page.getByText('运行文件夹', { exact: true }).click()
  const modal = page.locator('.ant-modal').filter({ hasText: 'RunnerE2E' })
  await expect(modal).toBeVisible({ timeout: 10_000 })
  await expect(modal.locator('.runner-row')).toHaveCount(2)

  await modal.getByRole('button', { name: /开始/ }).click()
  await expect(modal.getByText(/完成：2 个成功，0 个失败/)).toBeVisible({ timeout: 20_000 })
  await expect(modal.getByText('200').first()).toBeVisible()
})

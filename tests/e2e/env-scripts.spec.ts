// Environment variables (resolution + unresolved gate) and the scripting
// pipeline (pre-request variable set, post-response pm.test + console logs).
import { expect, test, type Page } from '@playwright/test'

const FIX = 'http://127.0.0.1:8896'

async function openApp(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('mp2:onboarded', '1')
  })
  await page.goto('/options.html')
  await page.locator('input[placeholder*="api.example.com"]').first().waitFor({ timeout: 15_000 })
}

// Creates environment "e2e-env" with variable baseUrl → fixture origin,
// and activates it.
async function createEnv(page: Page) {
  await page.locator('.env-trigger').click()
  await page.getByRole('menuitem', { name: /管理环境|Manage/i }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: /新建/ }).click()
  const nameBox = dialog.getByRole('textbox').first()
  await nameBox.fill('e2e-env')
  await dialog.getByRole('button', { name: /添加行/ }).click()
  await dialog.getByPlaceholder(/变量名/).first().fill('baseUrl')
  await dialog.getByPlaceholder('值').last().fill(FIX)
  await page.keyboard.press('Escape')
  // Activate the environment in the sidebar selector.
  await page.locator('.env-trigger').click()
  await page.getByRole('menuitem', { name: /e2e-env/ }).click()
}

async function typeInScript(page: Page, which: 'pre' | 'post', code: string) {
  await page.getByRole('button', { name: /更多/ }).click()
  await page.getByText('脚本', { exact: true }).click()
  const drawer = page.locator('.ant-drawer')
  const containers = drawer.locator('.script-editor .editor-container .cm-content')
  const target = which === 'pre' ? containers.nth(0) : containers.nth(1)
  await target.click()
  await page.keyboard.type(code)
}

test.describe('environment variables', () => {
  test('global + env {{var}} resolves in URL; unresolved blocks with error', async ({ page }) => {
    await openApp(page)
    await createEnv(page)

    // Global variable too — same modal, 全局变量 pane.
    await page.locator('.env-trigger').click()
    await page.getByRole('menuitem', { name: /管理环境|Manage/i }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText('全局变量', { exact: true }).click()
    await dialog.getByRole('button', { name: /添加行/ }).click()
    await dialog.getByPlaceholder(/变量名/).first().fill('who')
    await dialog.getByPlaceholder('值').last().fill('globaluser')
    await page.keyboard.press('Escape')

    await page.locator('input.url-input').fill('{{baseUrl}}/users/1?who={{who}}')
    await page.getByRole('button', { name: /发送/ }).first().click()
    await expect(page.locator('main')).toContainText('Leanne', { timeout: 15_000 })

    // Unresolved placeholder is caught before the network with a helpful error.
    await page.locator('input.url-input').fill('{{nope}}/users/1')
    await page.getByRole('button', { name: /发送/ }).first().click()
    await expect(page.locator('main')).toContainText(/nope/, { timeout: 10_000 })
    // And nothing was sent (no response status chip).
    await expect(page.locator('main')).not.toContainText('200')
  })

  test('env picker reflects the active environment name', async ({ page }) => {
    await openApp(page)
    await createEnv(page)
    await expect(page.locator('.env-trigger')).toContainText('e2e-env')
  })
})

test.describe('scripts', () => {
  test('pre-request pm.variables.set resolves {{who}}; post pm.test + console show in Tests tab', async ({ page }) => {
    await openApp(page)
    await typeInScript(page, 'pre', "pm.variables.set('who', 'scriptuser')")
    await page.keyboard.press('Escape')

    await page.locator('input.url-input').fill(`${FIX}/echo-headers?who={{who}}`)
    await page.getByRole('button', { name: /发送/ }).first().click()
    await expect(page.locator('main')).toContainText('scriptuser', { timeout: 15_000 })

    // Post-response script: assertion + log.
    await typeInScript(
      page,
      'post',
      "pm.test('status is 200', () => { pm.expect(pm.response.code).to.eql(200) }); console.log('hey log', pm.response.code)"
    )
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: /发送/ }).first().click()
    await expect(page.locator('main')).toContainText('scriptuser', { timeout: 15_000 })
    // Tests tab appears with the passing assertion.
    const testsTab = page.locator('.ant-tabs-tab').filter({ hasText: /测试|Test/i })
    await expect(testsTab).toBeVisible({ timeout: 10_000 })
    await testsTab.click()
    await expect(page.locator('main')).toContainText('status is 200')
    await expect(page.locator('main')).toContainText('hey log 200')
  })

  test('failing pm.test is flagged with a failure badge', async ({ page }) => {
    await openApp(page)
    await typeInScript(
      page,
      'post',
      "pm.test('always fails', () => { pm.expect(1).to.eql(2) })"
    )
    await page.keyboard.press('Escape')
    await page.locator('input.url-input').fill(`${FIX}/users/1`)
    await page.getByRole('button', { name: /发送/ }).first().click()
    await expect(page.locator('main')).toContainText('Leanne', { timeout: 15_000 })
    const failBadge = page.locator('.tab-badge-fail')
    await expect(failBadge).toBeVisible({ timeout: 10_000 })
  })
})

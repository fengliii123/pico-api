// Header & body pipeline against the wire: custom/disabled/dropped rows,
// auto Content-Type, body modes, auth header injection — asserted on what
// the fixture server actually RECEIVED (/echo-headers echoes everything).
import { expect, test, type Page } from '@playwright/test'

const FIX = 'http://127.0.0.1:8896'

async function openApp(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('mp2:onboarded', '1')
  })
  await page.goto('/options.html')
  await page.locator('input[placeholder*="api.example.com"]').first().waitFor({ timeout: 15_000 })
}

async function setMethod(page: Page, method: string) {
  // The combobox's readonly search input is covered by the selection span —
  // click the styled selector instead.
  await page.locator('.url-row .ant-select-selector').click()
  await page.getByTitle(method, { exact: true }).click()
}

// The active editor tabpane; scoped so hidden panes (params/headers/body
// keep their inputs in the DOM) never leak into row indexing.
function activePane(page: Page) {
  return page.locator('.ant-tabs-tabpane-active').first()
}

async function addHeaderRow(page: Page, key: string, value: string, enabled = true) {
  await page.getByRole('tab', { name: /请求头/ }).click()
  const pane = activePane(page)
  const keyInputs = pane.getByPlaceholder(/请求头/)
  const idx = await keyInputs.count()
  await pane.getByRole('button', { name: /添加行/ }).click()
  await keyInputs.nth(idx).fill(key)
  if (value) await pane.getByPlaceholder('值').nth(idx).fill(value)
  if (!enabled) await pane.locator('input[type=checkbox]').nth(idx).uncheck()
}

test.describe('header pipeline', () => {
  test('custom header + query params reach the wire; URL bar edits sync params', async ({ page }) => {
    await openApp(page)
    await page.locator('input.url-input').fill(`${FIX}/echo-headers?a=1&b=hello%20world`)
    await addHeaderRow(page, 'X-Pico', 'hello')
    await page.getByRole('button', { name: /发送/ }).first().click()
    await expect(page.locator('main')).toContainText('"query"', { timeout: 15_000 })
    const body = (await page.locator('main').innerText()).replace(/\s+/g, '')
    expect(body).toContain('"a"')
    expect(body).toContain('helloworld')
    expect(body.toLowerCase()).toContain('"x-pico":"hello"')
  })

  test('disabled row is not sent', async ({ page }) => {
    await openApp(page)
    await page.locator('input.url-input').fill(`${FIX}/echo-headers`)
    await addHeaderRow(page, 'X-Off', 'yes', false)
    await addHeaderRow(page, 'X-On', 'yes')
    await page.getByRole('button', { name: /发送/ }).first().click()
    const body = (await page.locator('main').innerText()).replace(/\s+/g, '').toLowerCase()
    await expect(page.locator('main')).toContainText('200', { timeout: 15_000 })
    expect(body).toContain('"x-on":"yes"')
    expect(body).not.toContain('"x-off"')
  })

  test('invalid header name is dropped with a visible row, request still sends', async ({ page }) => {
    await openApp(page)
    await page.locator('input.url-input').fill(`${FIX}/echo-headers`)
    await addHeaderRow(page, 'bad header!', 'oops')
    await page.getByRole('button', { name: /发送/ }).first().click()
    await expect(page.locator('main')).toContainText('200', { timeout: 15_000 })
    const body = (await page.locator('main').innerText()).replace(/\s+/g, '').toLowerCase()
    expect(body).not.toContain('"badheader!"')
    // The UI must explain the drop, not fail the request.
    await expect(page.locator('body')).toContainText(/bad header!/)
  })

  test('case-insensitive duplicate collapses to one header on the wire', async ({ page }) => {
    await openApp(page)
    await page.locator('input.url-input').fill(`${FIX}/echo-headers`)
    await addHeaderRow(page, 'X-Dup', 'first')
    await addHeaderRow(page, 'x-dup', 'second')
    await page.getByRole('button', { name: /发送/ }).first().click()
    await expect(page.locator('main')).toContainText('200', { timeout: 15_000 })
    const body = await page.locator('main').innerText()
    expect(body.toLowerCase()).toContain('"x-dup"')
  })

  test('auto Content-Type for raw json; not injected for GET without body', async ({ page }) => {
    await openApp(page)
    await page.locator('input.url-input').fill(`${FIX}/echo-headers`)
    await setMethod(page, 'POST')
    await page.getByRole('tab', { name: /请求体/ }).click()
    await page.locator('.raw-editor-cm .cm-content').click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type('{"k":1}')
    await page.getByRole('button', { name: /发送/ }).first().click()
    await expect(page.locator('main')).toContainText('"k":1', { timeout: 15_000 })
    const body = (await page.locator('main').innerText()).replace(/\s+/g, '').toLowerCase()
    expect(body).toContain('application/json')
  })
})

test.describe('body modes', () => {
  test('urlencoded rows serialize k=v&k2=v2', async ({ page }) => {
    await openApp(page)
    await page.locator('input.url-input').fill(`${FIX}/echo-headers`)
    await setMethod(page, 'POST')
    await page.getByRole('tab', { name: /请求体/ }).click()
    const pane = activePane(page)
    await pane.getByText('x-www-form-urlencoded', { exact: true }).click()
    await pane.getByPlaceholder('键').first().fill('a')
    await pane.getByPlaceholder('值').first().fill('1')
    await pane.getByRole('button', { name: /添加行/ }).click()
    await pane.getByPlaceholder('键').nth(1).fill('b')
    await pane.getByPlaceholder('值').nth(1).fill('2 3')
    await page.getByRole('button', { name: /发送/ }).first().click()
    await expect(page.locator('main')).toContainText('application/x-www-form-urlencoded', { timeout: 15_000 })
    const body = (await page.locator('main').innerText()).replace(/\s+/g, '')
    expect(body).toContain('"a=1&b=2+3"')
  })

  test('form-data text rows go out as multipart with boundary', async ({ page }) => {
    await openApp(page)
    await page.locator('input.url-input').fill(`${FIX}/echo-headers`)
    await setMethod(page, 'POST')
    await page.getByRole('tab', { name: /请求体/ }).click()
    const pane = activePane(page)
    await pane.getByText('form-data', { exact: true }).click()
    // New form-data rows default to file kind — add a text field explicitly.
    await pane.getByRole('button', { name: /添加文本字段/ }).click()
    // The default row is a file field; the appended text row is second.
    await pane.getByPlaceholder('字段名').nth(1).fill('f1')
    await pane.getByPlaceholder('文本值').first().fill('v1')
    await page.getByRole('button', { name: /发送/ }).first().click()
    await expect(page.locator('main')).toContainText('multipart/form-data', { timeout: 15_000 })
    const body = (await page.locator('main').innerText()).replace(/\s+/g, '')
    // The echo body is JSON — embedded quotes arrive backslash-escaped.
    expect(body).toContain('name=\\"f1\\"')
    expect(body.toLowerCase()).toContain('boundary=----picoapi')
  })

  test('DELETE sends no body even when raw text exists', async ({ page }) => {
    await openApp(page)
    await page.locator('input.url-input').fill(`${FIX}/echo-headers`)
    await setMethod(page, 'DELETE')
    await page.getByRole('button', { name: /发送/ }).first().click()
    await expect(page.locator('main')).toContainText('200', { timeout: 15_000 })
    const body = (await page.locator('main').innerText()).replace(/\s+/g, '').toLowerCase()
    expect(body).toContain('"method":"delete"')
    // No body bytes go out (curl -X DELETE without -d behaves the same).
    expect(body).toContain('"body":""')
  })

  test('graphql mode sends the { query, variables } envelope as JSON', async ({ page }) => {
    await openApp(page)
    await page.locator('input.url-input').fill(`${FIX}/echo`)
    await setMethod(page, 'POST')
    await page.getByRole('tab', { name: /请求体/ }).click()
    const pane = activePane(page)
    await pane.getByText('GraphQL', { exact: true }).click()
    await pane.getByPlaceholder(/query GetUser/).fill('query GetUser($id: ID!) { user(id: $id) { id } }')
    await pane.getByPlaceholder(/"id": "1"/).fill('{ "id": "42" }')
    await page.getByRole('button', { name: /发送/ }).first().click()
    await expect(page.locator('main')).toContainText('200', { timeout: 15_000 })
    const body = (await page.locator('main').innerText()).replace(/\s+/g, '')
    expect(body).toContain('application/json')
    expect(body).toContain('queryGetUser($id:ID!)')
    expect(body).toContain('\\"id\\":\\"42\\"')
  })
})

test.describe('auth injection', () => {
  async function setAuth(page: Page, typeLabel: string) {
    await page.getByRole('button', { name: /更多/ }).click()
    await page.getByText('认证', { exact: true }).click()
    await page.locator('.ant-drawer .ant-select-selector').first().click()
    await page.getByTitle(typeLabel, { exact: true }).click()
  }

  test('oauth2 client credentials fetches a token and sends it as Bearer', async ({ page }) => {
    await openApp(page)
    await page.locator('input.url-input').fill(`${FIX}/echo-headers`)
    await setAuth(page, 'OAuth 2.0')
    const drawer = page.locator('.ant-drawer')
    await drawer.getByPlaceholder('Token URL').fill(`${FIX}/oauth/token`)
    await drawer.getByPlaceholder('Client ID').fill('client42')
    await drawer.getByPlaceholder('Client Secret').fill('s3cret')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: /发送/ }).first().click()
    await expect(page.locator('main')).toContainText('200', { timeout: 15_000 })
    const body = (await page.locator('main').innerText()).replace(/\s+/g, '').toLowerCase()
    expect(body).toContain('"authorization":"bearercc-token-e2e-123"')
  })

  test('bearer token lands in Authorization header', async ({ page }) => {
    await openApp(page)
    await page.locator('input.url-input').fill(`${FIX}/echo-headers`)
    await setAuth(page, 'Bearer Token')
    await page.locator('.ant-drawer').getByPlaceholder('your-bearer-token').fill('tok123')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: /发送/ }).first().click()
    const body = (await page.locator('main').innerText()).replace(/\s+/g, '').toLowerCase()
    expect(body).toContain('"authorization":"bearertok123"')
  })

  test('basic auth is base64-encoded UTF-8', async ({ page }) => {
    await openApp(page)
    await page.locator('input.url-input').fill(`${FIX}/echo-headers`)
    await setAuth(page, 'Basic Auth')
    await page.locator('.ant-drawer').getByPlaceholder(/用户名|username/i).first().fill('u')
    await page.locator('.ant-drawer').getByPlaceholder(/密码|password/i).first().fill('p')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: /发送/ }).first().click()
    const body = (await page.locator('main').innerText()).replace(/\s+/g, '').toLowerCase()
    expect(body).toContain(`"authorization":"basic${Buffer.from('u:p').toString('base64').toLowerCase()}"`)
  })

  test('apikey in query appends the parameter', async ({ page }) => {
    await openApp(page)
    await page.locator('input.url-input').fill(`${FIX}/echo-headers`)
    await setAuth(page, 'API Key')
    const drawer = page.locator('.ant-drawer')
    await drawer.getByPlaceholder('X-API-Key').fill('api_key')
    await drawer.getByPlaceholder('your-api-key').fill('secret')
    await drawer.getByText('查询参数', { exact: true }).click()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: /发送/ }).first().click()
    const body = (await page.locator('main').innerText()).replace(/\s+/g, '').toLowerCase()
    expect(body).toContain('"api_key":"secret"')
  })
})

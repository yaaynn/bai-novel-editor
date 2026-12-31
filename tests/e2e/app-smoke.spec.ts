import { _electron as electron, expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// 每个用例使用独立的数据目录，避免读写日常使用中的工作区记录
const tempDirs: string[] = []

/** 创建一次性的应用数据目录 */
function createUserDataDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

/** 启动打包后的 Electron 应用 */
async function launchApp(
  userDataDir: string
): Promise<Awaited<ReturnType<typeof electron.launch>>> {
  return electron.launch({
    // 使用 package.json 的 main 字段（out/main/index.js）
    args: ['.'],
    env: {
      ...process.env,
      NOVEL_EDITOR_USER_DATA: userDataDir
    }
  })
}

/** 选择应用渲染窗口，跳过 Electron DevTools 等辅助窗口。 */
async function getAppWindow(
  app: Awaited<ReturnType<typeof electron.launch>>
): Promise<Page> {
  for (let attempt = 0; attempt < 40; attempt++) {
    const appWindow = app.windows().find((window) => window.url().startsWith('file:'))
    if (appWindow) return appWindow
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error('未找到 Electron 应用渲染窗口')
}

/**
 * 强制退出应用。
 * 应用对窗口关闭有“未保存内容”保护，直接 app.close() 会被拦截导致超时；
 * 测试里没有需要保存的数据，用 app.exit(0) 跳过关闭确认。
 */
async function closeApp(app: Awaited<ReturnType<typeof electron.launch>>): Promise<void> {
  try {
    await app.evaluate(({ app: electronApp }) => electronApp.exit(0))
  } catch {
    // 应用已退出时忽略
  }
}

test.afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('启动后退出加载态并显示工作区选择页', async () => {
  const app = await launchApp(createUserDataDir('novel-editor-e2e-'))
  try {
    const window = await getAppWindow(app)
    await window.waitForLoadState('domcontentloaded')

    // 初始化结束后不应停留在“正在打开上次的工作区”加载页
    await expect(window.getByText('正在打开上次的工作区…')).toBeHidden()
    await expect(window.getByText('选择一个文件夹作为您的工作区')).toBeVisible()
    await expect(window.getByRole('button', { name: '选择工作区' })).toBeVisible()
  } finally {
    await closeApp(app)
  }
})

test('工作区选择页可以切换明暗主题', async () => {
  const app = await launchApp(createUserDataDir('novel-editor-theme-e2e-'))
  try {
    const window = await getAppWindow(app)
    await window.waitForLoadState('domcontentloaded')
    await expect(window.getByTestId('workspace-selector')).toBeVisible()
    await expect(window.getByRole('button', { name: '选择工作区' })).toBeVisible()

    const before = await window.locator('html').getAttribute('data-theme')
    await window.getByRole('button', { name: /切换到(浅色|深色)主题/ }).click()
    const after = await window.locator('html').getAttribute('data-theme')

    expect(after).not.toBe(before)
    expect(after === 'light' || after === 'dark').toBe(true)
  } finally {
    await closeApp(app)
  }
})

test('更新提示区分手动检查并结束失败的下载进度', async () => {
  const app = await launchApp(createUserDataDir('novel-editor-updater-e2e-'))
  try {
    const window = await getAppWindow(app)
    await expect(window.getByTestId('workspace-selector')).toBeVisible()
    const send = async (status: { state: string; canAutoUpdate: boolean; manual?: boolean; percent?: number; message?: string; version?: string }): Promise<void> => {
      await app.evaluate(({ BrowserWindow }, payload) => {
        BrowserWindow.getAllWindows()[0].webContents.send('update-status', payload)
      }, status)
    }

    await send({ state: 'not-available', canAutoUpdate: true, manual: false })
    await expect(window.getByRole('dialog', { name: '检查更新' })).toHaveCount(0)
    await send({ state: 'available', canAutoUpdate: false, version: '2.0.0' })
    const available = window.getByRole('dialog', { name: '发现新版本' })
    await expect(available.getByText(/前往发布页手动下载安装/)).toBeVisible()
    await available.getByRole('button', { name: '稍后' }).click()
    await expect(available).toBeHidden()
    await send({ state: 'downloading', canAutoUpdate: true, percent: 31 })
    const progress = window.getByRole('progressbar', { name: '更新下载进度' })
    await expect(progress).toHaveAttribute('value', '31')
    await send({ state: 'downloading', canAutoUpdate: true, percent: 75 })
    await expect(progress).toHaveAttribute('value', '75')
    await send({ state: 'error', canAutoUpdate: true, manual: true, message: '连接失败' })
    await expect(progress).toBeHidden()
    const error = window.getByRole('dialog', { name: '检查更新失败' })
    await expect(error.getByText('连接失败')).toBeVisible()
    await error.getByRole('button', { name: '确定' }).click()
    await send({ state: 'not-available', canAutoUpdate: true, manual: true })
    const upToDate = window.getByRole('dialog', { name: '检查更新' })
    await expect(upToDate.getByText('当前已是最新版本。')).toBeVisible()
    await upToDate.getByRole('button', { name: '确定' }).click()
    await send({ state: 'downloaded', canAutoUpdate: true, version: '2.0.0' })
    const ready = window.getByRole('dialog', { name: '更新已就绪' })
    await expect(ready.getByRole('button', { name: '立即重启' })).toBeVisible()
    await ready.getByRole('button', { name: '稍后' }).click()
  } finally {
    await closeApp(app)
  }
})

test('历史文件不可写时回退到选择页而不是卡死', async () => {
  const userDataDir = createUserDataDir('novel-editor-e2e-blocked-')
  // 预先占住临时文件路径为目录，使主进程写历史时触发 EISDIR
  mkdirSync(join(userDataDir, 'workspace-history.json.tmp'))

  const app = await launchApp(userDataDir)
  try {
    const window = await getAppWindow(app)
    await window.waitForLoadState('domcontentloaded')

    // 写入失败应被降级处理：退出加载态、提示并展示选择页
    await expect(window.getByText('正在打开上次的工作区…')).toBeHidden()
    await expect(window.getByText('读取最近工作区失败，请手动选择工作区')).toBeVisible()
    await expect(window.getByText('选择一个文件夹作为您的工作区')).toBeVisible()
  } finally {
    await closeApp(app)
  }
})

test('系统面板可以编辑模板并切换输出格式', async () => {
  const app = await launchApp(createUserDataDir('novel-editor-panel-data-'))
  const workspace = createUserDataDir('novel-editor-panel-workspace-')
  try {
    const window = await getAppWindow(app)
    await window.waitForLoadState('domcontentloaded')
    await window.evaluate((path) => window.api.rememberWorkspace(path), workspace)
    await window.reload()
    await expect(window.getByTestId('workspace-selector')).toBeHidden()
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send('app:menu-command', 'system-panel-tool')
    })

    await expect(window.getByRole('combobox', { name: '系统面板模板' })).toBeVisible()
    await window.getByRole('textbox', { name: '面板名称' }).fill('晨星')
    await window.getByRole('spinbutton', { name: '等级内容' }).fill('7')
    await expect(window.locator('pre').filter({ hasText: '晨星' })).toBeVisible()
    await window.getByRole('radio', { name: 'JSON' }).check()
    await expect(window.locator('pre').filter({ hasText: '"level": "7"' })).toBeVisible()

    await window.getByRole('button', { name: '保存模板' }).click()
    await window.getByRole('button', { name: '删除模板' }).click()
    const confirmation = window.getByRole('group', { name: '删除当前自定义模板？' })
    await expect(confirmation).toBeVisible()
    await confirmation.getByRole('button', { name: '取消' }).click()
    await expect(window.getByRole('combobox', { name: '系统面板模板' })).toHaveValue(/custom_/)
    await window.getByRole('button', { name: '删除模板' }).click()
    await confirmation.getByRole('button', { name: '删除', exact: true }).click()
    await expect(window.getByRole('combobox', { name: '系统面板模板' })).toHaveValue('builtin-status')
  } finally {
    await closeApp(app)
  }
})

test('AI 写作输入框保留换行和中文输入法确认', async () => {
  const workspace = createUserDataDir('novel-editor-composer-workspace-')
  const novel = join(workspace, '样例小说')
  mkdirSync(novel)
  writeFileSync(join(novel, 'chapter.md'), '正文')
  writeFileSync(join(novel, '.chapter'), JSON.stringify({
    name: '样例小说',
    description: '',
    author: '',
    volumes: [{ id: 'volume', title: '第一卷', chapters: [{ id: 'chapter', title: '第一章', file: 'chapter.md' }] }],
    currentChapterId: 'chapter'
  }))
  const app = await launchApp(createUserDataDir('novel-editor-composer-data-'))
  try {
    const window = await getAppWindow(app)
    await window.waitForLoadState('domcontentloaded')
    await window.evaluate((path) => window.api.rememberWorkspace(path), workspace)
    await window.reload()
    await expect(window.getByTestId('workspace-selector')).toBeHidden()
    await window.getByRole('treeitem').first().click()
    await window.getByText('样例小说', { exact: true }).first().click()

    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send('editor-create-lore', '青云\n一位剑客')
    })
    const create = window.getByRole('dialog', { name: '创建资料' })
    await expect(create.getByRole('textbox', { name: '名称' })).toHaveValue('青云')
    await expect(create.getByRole('textbox', { name: '详情' })).toHaveValue('青云\n一位剑客')
    await create.getByRole('combobox', { name: '类型' }).selectOption('scene')
    await create.getByRole('button', { name: '创建', exact: true }).click()
    await expect(create).toBeHidden()
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send('editor-create-lore', '青云')
    })
    await create.getByRole('combobox', { name: '类型' }).selectOption('scene')
    await expect(create.getByText('已存在同名场景，请修改名称')).toBeVisible()
    await create.getByRole('button', { name: '创建', exact: true }).click()
    await expect(create.getByText('已存在同名场景「青云」')).toBeVisible()
    await create.getByRole('textbox', { name: '名称' }).fill('')
    await create.getByRole('button', { name: '创建', exact: true }).click()
    await expect(create.getByText('请填写资料名称')).toBeVisible()
    await window.keyboard.press('Escape')
    await expect(create).toBeHidden()

    await window.getByRole('button', { name: '编辑快捷符号' }).click()
    const symbols = window.getByRole('textbox', { name: '快捷符号列表' })
    await symbols.fill('')
    await window.getByRole('button', { name: '保存符号' }).click()
    await expect(window.getByText('请至少保留一个符号')).toBeVisible()
    await symbols.fill('◎\n※')
    await window.getByRole('button', { name: '保存符号' }).click()
    await expect(symbols).toBeHidden()
    await expect(window.getByRole('button', { name: '◎', exact: true })).toBeVisible()
    await window.getByRole('button', { name: '编辑快捷符号' }).click()
    await expect(symbols).toHaveValue('◎\n※')
    await window.getByRole('button', { name: '恢复默认' }).click()
    const restore = window.getByRole('dialog', { name: '恢复默认符号' })
    await window.keyboard.press('Escape')
    await expect(restore).toBeHidden()
    await expect(symbols).toHaveValue('◎\n※')
    await window.keyboard.press('Escape')
    await expect(symbols).toBeHidden()
    await window.getByRole('button', { name: '编辑快捷符号' }).click()
    await expect(symbols).toHaveValue('◎\n※')
    await window.getByRole('button', { name: '恢复默认' }).click()
    await restore.getByRole('button', { name: '恢复', exact: true }).click()
    await expect(symbols).toBeHidden()
    await expect(window.getByRole('button', { name: '◎', exact: true })).toHaveCount(0)
    await window.getByRole('button', { name: /AI 写作/ }).click()

    const input = window.getByRole('textbox', { name: '写作要求' })
    await input.fill('开头')
    await input.press('Shift+Enter')
    await input.pressSequentially('结尾')
    await expect(input).toHaveValue('开头\n结尾')
    await input.evaluate((element) => {
      element.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        isComposing: true,
        bubbles: true
      }))
    })
    await expect(window.getByText('请先在 AI 配置中添加一个服务')).toBeHidden()
    await input.press('Enter')
    await expect(window.getByText('请先在 AI 配置中添加一个服务')).toBeVisible()

    await window.getByRole('button', { name: 'setting', exact: true }).first().click()
    await expect(window.getByRole('combobox', { name: '默认 AI 服务' })).toBeDisabled()
    const proxy = window.getByRole('checkbox', { name: '启用网络代理' })
    await expect(proxy).not.toBeChecked()
    await proxy.click()
    await expect(proxy).toBeChecked()
    await expect.poll(async () => (await window.evaluate(() => window.api.getLoreAISettings())).proxy.enabled).toBe(true)
    await proxy.click()
    await expect(proxy).not.toBeChecked()
    await expect.poll(async () => (await window.evaluate(() => window.api.getLoreAISettings())).proxy.enabled).toBe(false)
    await window.getByRole('button', { name: '管理配置', exact: true }).click()
    await expect(window.getByRole('dialog', { name: 'AI 服务配置' })).toBeVisible()
    await window.keyboard.press('Escape')
    await window.getByRole('button', { name: '提示词版本', exact: true }).click()
    const prompts = window.getByRole('dialog', { name: 'AI 提示词' })
    await expect(prompts).toBeVisible()
    await expect(prompts.getByRole('button', { name: '保存版本' })).toBeDisabled()
    await prompts.getByRole('button', { name: '复制为新版本' }).click()
    await prompts.getByPlaceholder('版本名称').fill('自测提示词')
    await prompts.getByPlaceholder('系统提示词：描述任务要求与输出格式').fill('只输出测试内容')
    await prompts.getByRole('button', { name: '保存版本' }).click()
    await expect.poll(async () => (await window.evaluate(() => window.api.getLoreAISettings())).prompts.extract.versions.some((version) => version.name === '自测提示词')).toBe(true)
    await prompts.getByRole('button', { name: '设为默认' }).click()
    const customPrompt = await window.evaluate(async () => (await window.api.getLoreAISettings()).prompts.extract.versions.find((version) => version.name === '自测提示词')?.id)
    await expect.poll(async () => (await window.evaluate(() => window.api.getLoreAISettings())).prompts.extract.defaultId).toBe(customPrompt)
    await prompts.getByRole('combobox', { name: '提示词版本' }).selectOption(customPrompt!)
    await prompts.getByRole('button', { name: '删除' }).click()
    await expect(window.getByRole('dialog', { name: '删除提示词' })).toBeVisible()
    await window.getByRole('dialog', { name: '删除提示词' }).getByRole('button', { name: '删除', exact: true }).click()
    await expect.poll(async () => (await window.evaluate(() => window.api.getLoreAISettings())).prompts.extract.versions.some((version) => version.name === '自测提示词')).toBe(false)
    await expect.poll(async () => (await window.evaluate(() => window.api.getLoreAISettings())).prompts.extract.defaultId).not.toBe(customPrompt)
    await window.keyboard.press('Escape')
    await expect(prompts).toBeHidden()
    await window.getByRole('button', { name: '配置', exact: true }).click()
    const proxyDialog = window.getByRole('dialog', { name: '网络代理' })
    await expect(proxyDialog).toBeVisible()
    await proxyDialog.getByRole('radio', { name: '自定义' }).check()
    await expect(proxyDialog.getByRole('textbox', { name: '代理地址' })).toBeVisible()
    await proxyDialog.getByRole('radio', { name: '跟随系统' }).check()
    await window.keyboard.press('Escape')
    await expect(proxyDialog).toBeHidden()
    await window.getByRole('button', { name: /AI 写作/ }).click()
    const profileIds = await window.evaluate(async () => {
      const ids: string[] = []
      for (const name of ['本地甲', '本地乙']) {
        const result = await window.api.updateLoreAISettings({
          type: 'save-profile',
          profile: { name, baseUrl: 'http://127.0.0.1:11434/v1', model: 'test-model', tier: 'free' }
        })
        if (!result.success || !result.settings) throw new Error(result.error || '保存测试配置失败')
        const profile = result.settings.profiles.find((item) => item.name === name)
        if (!profile) throw new Error('缺少测试配置')
        ids.push(profile.id)
      }
      return ids
    })
    await window.getByRole('button', { name: /AI 写作/ }).click()
    await window.getByRole('button', { name: 'setting', exact: true }).first().click()
    const profiles = window.getByRole('combobox', { name: '默认 AI 服务' })
    await expect(profiles).toBeEnabled()
    await profiles.selectOption(profileIds[1])
    await expect.poll(async () => (await window.evaluate(() => window.api.getLoreAISettings())).defaults.writing).toBe(profileIds[1])
  } finally {
    await closeApp(app)
  }
})

test('角色设置可编辑属性并保存到角色库', async () => {
  const workspace = createUserDataDir('novel-editor-role-workspace-')
  const roleFile = join(workspace, '人物.role')
  writeFileSync(roleFile, JSON.stringify({
    name: '人物', description: '', attributes: ['身高:cm', '血型:'],
    currentRoleId: 'role-1',
    roles: [{ id: 'role-1', code: '', name: '青云', attributes: [{ name: '身高', unit: 'cm', value: '170' }, { name: '血型', value: 'A' }], images: [], timeline: [] }]
  }))
  const app = await launchApp(createUserDataDir('novel-editor-role-data-'))
  try {
    const window = await getAppWindow(app)
    await window.waitForLoadState('domcontentloaded')
    await window.evaluate((path) => window.api.rememberWorkspace(path), workspace)
    await window.reload()
    await expect(window.getByTestId('workspace-selector')).toBeHidden()
    await window.getByRole('treeitem').first().click()
    await window.getByText('人物.role', { exact: true }).click()
    await window.getByRole('button', { name: 'setting', exact: true }).click()
    const dialog = window.getByRole('dialog', { name: '角色设置' })
    const attribute = dialog.getByRole('textbox', { name: '新属性' })
    await attribute.fill('武器')
    await attribute.press('Enter')
    await expect(dialog.getByText('武器:', { exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: '编辑属性 武器:' }).click()
    const edit = dialog.getByRole('textbox', { name: '编辑属性' })
    await edit.fill('武器:件')
    await edit.press('Enter')
    await dialog.getByRole('button', { name: '删除属性 血型:' }).click()
    await dialog.getByRole('button', { name: '应用到所有角色' }).click()
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect.poll(() => JSON.parse(readFileSync(roleFile, 'utf8')).attributes).toEqual(['身高:cm', '武器:件'])
    const saved = JSON.parse(readFileSync(roleFile, 'utf8'))
    expect(saved.roles[0].attributes).toEqual([{ name: '身高', unit: 'cm', value: '170' }])
  } finally {
    await closeApp(app)
  }
})

test('随机工具可以设置数字范围并生成结果', async () => {
  const app = await launchApp(createUserDataDir('novel-editor-random-data-'))
  const workspace = createUserDataDir('novel-editor-random-workspace-')
  try {
    const window = await getAppWindow(app)
    await window.waitForLoadState('domcontentloaded')
    await window.evaluate((path) => window.api.rememberWorkspace(path), workspace)
    await window.reload()
    await expect(window.getByTestId('workspace-selector')).toBeHidden()
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send('app:menu-command', 'random-tool')
    })
    await window.getByRole('spinbutton', { name: '最小值' }).fill('5')
    await window.getByRole('spinbutton', { name: '最大值' }).fill('5')
    await window.getByRole('button', { name: '生成数字' }).click()
    await expect(window.getByText('随机数字（5 ~ 5）')).toBeVisible()
    await expect(window.getByText('5', { exact: true })).toBeVisible()
    const min = window.getByRole('spinbutton', { name: '最小值' })
    await min.fill('')
    await min.pressSequentially('-7')
    await expect(min).toHaveValue('-7')
    await window.getByRole('tab', { name: '列表' }).click()
    await window.getByPlaceholder(/每行一个候选/).fill('青云山')
    await window.getByRole('button', { name: '抽取', exact: true }).click()
    await expect(window.getByText('随机列表（从 1 项中抽取 1 项）').locator('../..').getByText('青云山', { exact: true })).toBeVisible()
    await window.getByRole('tab', { name: '数字' }).click()
    await expect(window.getByRole('spinbutton', { name: '最小值' })).toHaveValue('-7')
    await window.getByRole('tab', { name: '骰子/硬币' }).click()
    await window.getByRole('combobox', { name: '骰子面数' }).selectOption('20')
    await window.getByRole('button', { name: '掷骰子' }).click()
    await expect(window.getByText('掷骰（d20 × 1）')).toBeVisible()
  } finally {
    await closeApp(app)
  }
})

test('插件管理器可切换插件并确认移除目录', async () => {
  const data = createUserDataDir('novel-editor-plugin-data-')
  const externalRoot = createUserDataDir('novel-editor-plugin-external-')
  const pluginDir = join(data, 'plugins', 'sample')
  mkdirSync(pluginDir, { recursive: true })
  writeFileSync(join(pluginDir, 'plugin.json'), JSON.stringify({
    id: 'sample-plugin',
    name: '测试插件',
    version: '1.0.0',
    entry: 'index.html',
    permissions: []
  }))
  writeFileSync(join(pluginDir, 'index.html'), '<p>测试插件</p>')
  writeFileSync(join(data, 'plugin-state.json'), JSON.stringify({ roots: [externalRoot], enabled: {} }))
  const app = await launchApp(data)
  try {
    const window = await getAppWindow(app)
    await expect(window.getByTestId('workspace-selector')).toBeVisible()
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send('app:menu-command', 'plugins:manager')
    })
    const manager = window.getByRole('dialog', { name: '插件管理' })
    await expect(manager).toBeVisible()
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send('update-status', {
        state: 'downloading', canAutoUpdate: true, percent: 42
      })
    })
    await expect(manager.getByRole('progressbar', { name: '更新下载进度' })).toHaveAttribute('value', '42')
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send('update-status', {
        state: 'error', canAutoUpdate: true, manual: true, message: '更新失败'
      })
    })
    const updateError = window.getByRole('dialog', { name: '检查更新失败' })
    await expect(updateError.getByText('更新失败', { exact: true })).toBeVisible()
    await updateError.getByRole('button', { name: '确定' }).click()
    await expect(manager).toBeVisible()
    await expect(manager.getByRole('progressbar', { name: '更新下载进度' })).toHaveCount(0)
    const toggle = manager.getByRole('switch', { name: '启用 测试插件' })
    await expect(toggle).toBeChecked()
    await toggle.click()
    await expect(toggle).not.toBeChecked()
    await expect(manager.getByRole('button', { name: '打开', exact: true })).toBeDisabled()

    await manager.getByText(externalRoot, { exact: true }).locator('..').getByRole('button', { name: '移除' }).click()
    const confirmation = window.getByRole('dialog', { name: '移除插件目录' })
    await confirmation.getByRole('button', { name: '移除', exact: true }).click()
    const notice = window.getByText('已移除插件目录')
    await expect(notice).toBeVisible()
    await expect.poll(() => notice.evaluate((element) => {
      const host = element.closest<HTMLElement>('[data-toast-host]')
      if (!host) return false
      host.style.pointerEvents = 'auto'
      const rect = element.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
      host.style.pointerEvents = ''
      return element.contains(hit)
    })).toBe(true)
    await expect(manager.getByText(externalRoot, { exact: true })).toHaveCount(0)
    await window.keyboard.press('Escape')
    await expect(manager).toBeHidden()
  } finally {
    await closeApp(app)
  }
})

test('关系图版本、关系编辑与节点选择', async () => {
  const workspace = createUserDataDir('novel-editor-relations-workspace-')
  const novel = join(workspace, '关系小说')
  mkdirSync(novel)
  writeFileSync(join(novel, 'chapter.md'), '正文')
  writeFileSync(join(novel, '.chapter'), JSON.stringify({
    name: '关系小说',
    description: '',
    author: '',
    volumes: [{ id: 'volume', title: '第一卷', chapters: [{ id: 'chapter', title: '第一章', file: 'chapter.md' }] }],
    currentChapterId: 'chapter'
  }))
  writeFileSync(join(novel, '.relations.json'), JSON.stringify({
    version: 1,
    activeVersionId: 'initial',
    versions: [{
      id: 'initial', name: '初始版本', createdAt: 1, updatedAt: 1,
      nodes: [{ id: 'node_a', entityId: 'a', x: 0, y: 0 }, { id: 'node_b', entityId: 'b', x: 350, y: 0 }],
      edges: [{ id: 'edge', source: 'node_a', target: 'node_b', label: '师徒', description: '', direction: 'forward' }]
    }]
  }))
  writeFileSync(join(workspace, '.lore'), JSON.stringify({
    version: 1,
    types: [],
    entities: [
      { id: 'a', type: 'character', name: '师父', aliases: [], summary: '', description: '', fields: [], relations: [] },
      { id: 'b', type: 'character', name: '弟子', aliases: [], summary: '', description: '', fields: [], relations: [] },
      { id: 'c', type: 'character', name: '青云', aliases: ['小青'], summary: '剑客', description: '一位剑客', fields: [], relations: [] },
      { id: 'd', type: 'scene', name: '山门', aliases: [], summary: '', description: '', fields: [], relations: [] }
    ]
  }))
  const app = await launchApp(createUserDataDir('novel-editor-relations-data-'))
  try {
    const window = await getAppWindow(app)
    await window.waitForLoadState('domcontentloaded')
    await window.evaluate((path) => window.api.rememberWorkspace(path), workspace)
    await window.reload()
    await expect(window.getByTestId('workspace-selector')).toBeHidden()
    await window.getByRole('treeitem').first().click()
    await window.getByText('关系小说', { exact: true }).first().click()
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send('app:menu-command', 'lore:relations')
    })
    if (await window.locator('html').getAttribute('data-theme') === 'dark') {
      await window.getByRole('button', { name: '切换到浅色主题' }).click()
    }
    const graph = window.locator('.relations-flow')
    const node = window.locator('.relation-node').first()
    await expect(node).toBeVisible()
    const lightCanvas = await graph.evaluate((element) => getComputedStyle(element).backgroundColor)
    const lightNode = await node.evaluate((element) => getComputedStyle(element).backgroundColor)
    const edgeLabel = window.locator('.react-flow__edge-text').first()
    const lightEdgeText = await edgeLabel.evaluate((element) => getComputedStyle(element).fill)
    await window.getByRole('button', { name: '切换到深色主题' }).click()
    const darkCanvas = await graph.evaluate((element) => getComputedStyle(element).backgroundColor)
    const darkNode = await node.evaluate((element) => getComputedStyle(element).backgroundColor)
    const darkEdgeText = await edgeLabel.evaluate((element) => getComputedStyle(element).fill)
    expect(darkCanvas).not.toBe(lightCanvas)
    expect(darkNode).not.toBe(lightNode)
    expect(darkEdgeText).not.toBe(lightEdgeText)
    await window.getByRole('button', { name: '切换到浅色主题' }).click()
    const versionPicker = window.getByRole('combobox', { name: '关系图版本' })
    await expect(versionPicker).toHaveValue('initial')
    await window.getByRole('button', { name: '筛选节点类型' }).click()
    await window.getByRole('checkbox', { name: '人物', exact: true }).check()
    await expect(window.getByRole('checkbox', { name: '人物', exact: true })).toBeChecked()
    await window.getByRole('button', { name: '清除类型筛选' }).click()
    await expect(window.getByRole('checkbox', { name: '人物', exact: true })).not.toBeChecked()
    await window.getByRole('button', { name: '筛选节点类型' }).click()
    await window.getByRole('button', { name: /新建版本/ }).click()
    const dialog = window.getByRole('dialog', { name: '新建关系图版本' })
    const name = dialog.getByRole('textbox', { name: '版本名称' })
    await expect(name).toBeFocused()
    await name.fill('')
    await dialog.getByRole('button', { name: '创建', exact: true }).click()
    await expect(dialog.getByText('请输入版本名称')).toBeVisible()
    await name.fill('时空版本')
    await dialog.getByRole('combobox', { name: '绑定章节（可选）' }).selectOption('chapter')
    await dialog.getByRole('button', { name: '创建', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(versionPicker.locator('option:checked')).toHaveText('时空版本 · 第一章')

    await window.locator('.react-flow__edge').first().dblclick()
    const edit = window.getByRole('dialog', { name: '编辑关系' })
    const relationName = edit.getByRole('textbox', { name: '关系名称' })
    await expect(relationName).toBeFocused()
    await relationName.fill('')
    await edit.getByRole('button', { name: '保存' }).click()
    await expect(edit.getByText('请输入关系名称')).toBeVisible()
    await relationName.fill('盟友')
    await edit.getByRole('combobox', { name: '方向' }).selectOption('both')
    await edit.getByRole('textbox', { name: '描述（可选）' }).fill('共同作战')
    await edit.getByRole('button', { name: '保存' }).click()
    await expect(edit).toBeHidden()
    await window.locator('.react-flow__edge').first().dblclick()
    await expect(edit.getByRole('textbox', { name: '关系名称' })).toHaveValue('盟友')
    await expect(edit.getByRole('combobox', { name: '方向' })).toHaveValue('both')
    await expect(edit.getByRole('textbox', { name: '描述（可选）' })).toHaveValue('共同作战')
    await edit.getByRole('button', { name: '删除关系' }).click()
    await expect(window.locator('.react-flow__edge')).toHaveCount(0)

    await window.getByRole('button', { name: /添加节点/ }).click()
    const add = window.getByRole('dialog', { name: '添加节点' })
    await expect(add.getByRole('button', { name: '添加', exact: true })).toBeDisabled()
    await add.getByRole('combobox', { name: '筛选类型' }).selectOption('character')
    await add.getByRole('searchbox', { name: '搜索名称或别名' }).fill('小青')
    await expect(add.getByText('青云', { exact: true })).toBeVisible()
    await expect(add.getByText('山门', { exact: true })).toBeHidden()
    await add.getByRole('checkbox', { name: /青云/ }).check()
    await expect(add.getByText('已选择 1 个条目')).toBeVisible()
    await add.getByRole('button', { name: '添加', exact: true }).click()
    await expect(add).toBeHidden()
    await window.locator('.react-flow__node').filter({ hasText: '青云' }).dblclick()
    const detail = window.getByRole('dialog', { name: '青云' })
    await expect(detail.getByText('剑客', { exact: true })).toBeVisible()
    await expect(detail.getByText('一位剑客', { exact: true })).toBeVisible()
    const summaryColor = await detail.getByText('剑客', { exact: true }).evaluate((element) => getComputedStyle(element).color)
    await window.keyboard.press('Escape')
    await expect(detail).toBeHidden()
    await window.getByRole('button', { name: /切换到(浅色|深色)主题/ }).click()
    await window.locator('.react-flow__node').filter({ hasText: '青云' }).dblclick()
    await expect(detail.getByText('剑客', { exact: true })).toBeVisible()
    const themedSummaryColor = await detail.getByText('剑客', { exact: true }).evaluate((element) => getComputedStyle(element).color)
    expect(themedSummaryColor).not.toBe(summaryColor)
    await window.keyboard.press('Escape')
    await expect(detail).toBeHidden()
    await window.getByRole('button', { name: /添加节点/ }).click()
    await expect(add.getByRole('checkbox', { name: /青云/ })).toHaveCount(0)
    await expect(add.getByRole('button', { name: '添加', exact: true })).toBeDisabled()
    await window.keyboard.press('Escape')
    await expect(add).toBeHidden()

    await window.getByRole('button', { name: '筛选节点类型' }).click()
    await window.getByRole('checkbox', { name: '场景', exact: true }).check()
    await expect(window.locator('.react-flow__node').filter({ hasText: '青云' })).toBeHidden()
    await window.getByRole('checkbox', { name: '人物', exact: true }).check()
    await expect(window.locator('.react-flow__node').filter({ hasText: '青云' })).toBeVisible()
    await window.getByRole('button', { name: '清除类型筛选' }).click()
    await window.keyboard.press('Escape')
    await window.getByRole('button', { name: '上下', exact: true }).click()
    await expect(window.getByRole('button', { name: '上下', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await window.getByRole('button', { name: '自动整理', exact: true }).click()

    await window.getByRole('button', { name: '版本操作' }).click()
    await window.getByRole('button', { name: '重命名 / 绑定章节' }).click()
    const editVersion = window.getByRole('dialog', { name: '编辑关系图版本' })
    await editVersion.getByRole('textbox', { name: '版本名称' }).fill('章节版本')
    await editVersion.getByRole('button', { name: '保存', exact: true }).click()
    await expect(versionPicker.locator('option:checked')).toHaveText('章节版本 · 第一章')
    await window.getByRole('button', { name: '版本操作' }).click()
    await window.getByRole('button', { name: '删除版本' }).click()
    const deleteVersion = window.getByRole('dialog', { name: '删除关系图版本' })
    await expect(deleteVersion.getByText(/章节版本/)).toBeVisible()
    await deleteVersion.getByRole('button', { name: '取消' }).click()
    await expect(versionPicker.locator('option')).toHaveCount(2)
    await window.getByRole('button', { name: '版本操作' }).click()
    await window.getByRole('button', { name: '删除版本' }).click()
    await deleteVersion.getByRole('button', { name: '删除', exact: true }).click()
    await expect(versionPicker.locator('option')).toHaveCount(1)
    await expect(versionPicker).toHaveValue('initial')
    await window.getByRole('button', { name: '版本操作' }).click()
    await window.getByRole('button', { name: '删除版本' }).click()
    await expect(window.getByText('至少需要保留一个版本')).toBeVisible()
  } finally {
    await closeApp(app)
  }
})

test('Cmd+I 快速剧情浮层可打开、保留换行并用 Esc 关闭', async () => {
  const workspace = createUserDataDir('novel-editor-quick-plot-workspace-')
  const novel = join(workspace, '样例小说')
  mkdirSync(novel)
  writeFileSync(join(novel, 'chapter.md'), '正文')
  writeFileSync(join(novel, '.chapter'), JSON.stringify({
    name: '样例小说',
    description: '',
    author: '',
    volumes: [{ id: 'volume', title: '第一卷', chapters: [{ id: 'chapter', title: '第一章', file: 'chapter.md' }] }],
    currentChapterId: 'chapter'
  }))
  const app = await launchApp(createUserDataDir('novel-editor-quick-plot-data-'))
  try {
    const window = await getAppWindow(app)
    await window.waitForLoadState('domcontentloaded')
    await window.evaluate((path) => window.api.rememberWorkspace(path), workspace)
    await window.reload()
    await expect(window.getByTestId('workspace-selector')).toBeHidden()
    await window.getByRole('treeitem').first().click()
    await window.getByText('样例小说', { exact: true }).first().click()

    const shortcut = process.platform === 'darwin' ? 'Meta+i' : 'Control+i'
    await window.keyboard.press(shortcut)
    const dialog = window.getByRole('dialog', { name: '快速写剧情' })
    await expect(dialog).toBeVisible()
    const input = window.getByRole('textbox', { name: '剧情要求' })
    await expect(input).toBeFocused()
    await expect(dialog.getByRole('button', { name: '生成', exact: true })).toBeDisabled()

    await input.fill('开头')
    await input.press('Shift+Enter')
    await input.pressSequentially('结尾')
    await expect(input).toHaveValue('开头\n结尾')
    await input.evaluate((element) => {
      element.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        isComposing: true,
        bubbles: true
      }))
    })
    await expect(dialog).toBeVisible()
    await expect(window.getByText('请先在 AI 配置中添加一个服务')).toBeHidden()
    await input.press('Enter')
    await expect(window.getByText('请先在 AI 配置中添加一个服务')).toBeVisible()

    await window.keyboard.press('Escape')
    await expect(dialog).toBeHidden()

    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send('app:menu-command', 'edit:quick-plot')
    })
    await expect(dialog).toBeVisible()
    await window.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  } finally {
    await closeApp(app)
  }
})

import { _electron as electron, expect, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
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
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')

    // 初始化结束后不应停留在“正在打开上次的工作区”加载页
    await expect(window.getByText('正在打开上次的工作区…')).toBeHidden()
    await expect(window.getByText('选择一个文件夹作为您的工作区')).toBeVisible()
    await expect(window.getByRole('button', { name: '选择工作区' })).toBeVisible()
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
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')

    // 写入失败应被降级处理：退出加载态、提示并展示选择页
    await expect(window.getByText('正在打开上次的工作区…')).toBeHidden()
    await expect(window.getByText('读取最近工作区失败，请手动选择工作区')).toBeVisible()
    await expect(window.getByText('选择一个文件夹作为您的工作区')).toBeVisible()
  } finally {
    await closeApp(app)
  }
})

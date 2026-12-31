import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { AppMenuKeys, appMenus } from '../../src/utils/app-menus'
import { channels } from '../../src/utils/channels'

describe('软件设置菜单与通道', () => {
  it('菜单 key 与 accelerator 已注册且唯一', () => {
    expect(AppMenuKeys.appSettings).toBe('file:app-settings')
    const accelerators = appMenus
      .flatMap((group) => group.children)
      .map((item) => item.accelerator)
      .filter(Boolean)
    expect(accelerators.filter((a) => a === 'CmdOrCtrl+,').length).toBe(1)
    const group = appMenus.find((g) => g.key === 'menu-file')
    expect(group?.children.some((item) => item.key === AppMenuKeys.appSettings)).toBe(true)
  })

  it('IPC 通道已定义', () => {
    expect(channels.APP_SETTINGS_GET).toBe('app-settings-get')
    expect(channels.APP_SETTINGS_SAVE).toBe('app-settings-save')
    expect(channels.APP_SETTINGS_CHANGED).toBe('app-settings-changed')
    expect(channels.APP_SETTINGS_OPEN).toBe('app-settings-open')
  })

  it('主进程实现单例窗口、权限放行与生命周期修正', () => {
    const main = readFileSync('src/main/index.ts', 'utf8')
    expect(main).toContain('openAppSettings')
    expect(main).toMatch(/isAppSettingsWindow/)
    expect(main).toMatch(/'local-fonts'/)
    // 原生菜单在主进程直接开窗（设计决定），不经渲染层转发
    expect(main).toContain('click: () => openAppSettings()')
    // 设置窗口跳过退出确认广播，避免 Cmd+Q 卡死
    expect(main).toContain('APP_SETTINGS_CHANGED')
  })

  it('主进程存储使用 userData/app-settings.json', () => {
    const store = readFileSync('src/main/app-settings.ts', 'utf8')
    expect(store).toContain('app-settings.json')
    expect(store).toContain('export async function getAppSettings')
    expect(store).toContain('export async function saveAppSettings')
  })
})

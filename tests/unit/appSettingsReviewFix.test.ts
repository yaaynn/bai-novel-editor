import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { normalizeFontList } from '../../src/utils/app-settings'

describe('审查修复回归', () => {
  it('权限处理器放行剪贴板写入，不能破坏既有复制功能', () => {
    const main = readFileSync('src/main/index.ts', 'utf8')
    expect(main).toContain("permission === 'local-fonts' || permission === 'clipboard-sanitized-write'")
  })

  it('normalizeFontList 截断到 500 条上限', () => {
    const many = Array.from({ length: 600 }, (_, i) => ({ fullName: `Font ${String(i).padStart(4, '0')}` }))
    expect(normalizeFontList(many).length).toBe(500)
  })

  it('设置窗口通过 CSS 变量实时预览，而不是被全局 !important 压制的 inline style', () => {
    const ui = readFileSync('src/renderer/src/components/AppSettingsWindow.tsx', 'utf8')
    expect(ui).toContain('applyAppSettings(settings, document.documentElement.style)')
    expect(ui).toContain('font-editor-preview')
    const scss = readFileSync('src/renderer/src/assets/main.scss', 'utf8')
    expect(scss).toContain('.font-editor-preview')
    expect(scss).toContain('var(--novel-font-family, inherit) !important')
  })

  it('非 macOS 关闭主窗口后只剩设置窗口时退出应用', () => {
    const main = readFileSync('src/main/index.ts', 'utf8')
    expect(main).toContain("mainWindow.on('closed'")
    expect(main).toMatch(/isAppSettingsWindow[\s\S]{0,200}rest\.forEach\(\(w\) => w\.destroy\(\)\)/)
  })
})

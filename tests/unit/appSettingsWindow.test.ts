import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('设置窗口多入口与 UI', () => {
  it('vite 配置包含 settings.html 入口', () => {
    const config = readFileSync('electron.vite.config.ts', 'utf8')
    expect(config).toContain('settings.html')
    expect(config).toContain('rollupOptions')
  })

  it('preload 暴露设置 IPC 与包装后的 queryLocalFonts', () => {
    const preload = readFileSync('src/preload/index.ts', 'utf8')
    expect(preload).toContain('openAppSettings')
    expect(preload).toContain('getAppSettings')
    expect(preload).toContain('saveAppSettings')
    expect(preload).toContain('onAppSettingsChanged')
    // queryLocalFonts 必须在函数体内调用（包装一层），不得经桥透传方法引用
    expect(preload).toMatch(/window\.queryLocalFonts\?\.\(\)/)
    expect(preload).not.toContain('queryLocalFonts: window.queryLocalFonts')
  })

  it('设置窗口组件提供字体下拉、跟随默认与自定义输入', () => {
    const ui = readFileSync('src/renderer/src/components/AppSettingsWindow.tsx', 'utf8')
    // 下拉 aria-label 绑定字段名，字段名在调用处以字面量传入
    expect(ui).toContain('aria-label={label}')
    expect(ui).toContain('label="界面字体"')
    expect(ui).toContain('label="正文字体"')
    expect(ui).toContain('跟随默认')
    expect(ui).toContain('FALLBACK_FONTS')
    expect(ui).toContain('queryLocalFonts')
  })

  it('settings.html 与入口文件存在且互相引用', () => {
    const html = readFileSync('src/renderer/settings.html', 'utf8')
    expect(html).toContain('./src/settings/main.tsx')
    expect(html).toContain('软件设置')
  })
})

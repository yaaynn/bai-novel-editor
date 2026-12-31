import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('主窗口应用字体设置', () => {
  it('菜单分发包含 appSettings 且订阅设置变更', () => {
    const app = readFileSync('src/renderer/src/App.tsx', 'utf8')
    expect(app).toContain('case AppMenuKeys.appSettings:')
    expect(app).toContain('openAppSettings')
    expect(app).toContain('onAppSettingsChanged')
    expect(app).toContain('applyAppSettings')
    expect(app).toContain('Ctrl / Cmd + ,：软件设置')
  })

  it('全局字体与正文字体走 CSS 变量', () => {
    const scss = readFileSync('src/renderer/src/assets/main.scss', 'utf8')
    expect(scss).toContain("var(--app-ui-font, '得意黑'")
    const cm = readFileSync('src/renderer/src/components/CodeMirrorNovelEditor.tsx', 'utf8')
    expect(cm).toContain("fontFamily: 'var(--novel-font-family, inherit) !important'")
  })
})

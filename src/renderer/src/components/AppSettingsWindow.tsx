import { JSX, useEffect, useState, type CSSProperties } from 'react'
import {
  FALLBACK_FONTS,
  normalizeFontList,
  type AppSettings
} from '../../../utils/app-settings'

interface FontOption {
  label: string
  value: string
}

/** 构造下拉选项：首项「跟随默认」，枚举清单，当前自定义值不在清单时附加 */
function buildFontOptions(fonts: string[], currentValue: string): FontOption[] {
  const options: FontOption[] = [{ label: '跟随默认', value: '' }, ...fonts.map((f) => ({ label: f, value: f }))]
  if (currentValue && !options.some((option) => option.value === currentValue)) {
    options.push({ label: currentValue, value: currentValue })
  }
  return options
}

interface FontPickerProps {
  label: string
  inputLabel: string
  value: string
  fonts: string[]
  previewText: string
  onChange: (value: string) => void
}

function FontPicker({
  label,
  inputLabel,
  value,
  fonts,
  previewText,
  onChange
}: FontPickerProps): JSX.Element {
  const options = buildFontOptions(fonts, value)
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <label className="w-24 shrink-0 text-sm font-medium">{label}</label>
        <select
          aria-label={label}
          className="select select-bordered select-sm w-64"
          value={options.some((option) => option.value === value) ? value : ''}
          onChange={(event) => onChange(event.target.value)}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <div className="flex items-center gap-2">
        <label className="w-24 shrink-0 text-sm text-base-content/60">{inputLabel}</label>
        <input
          aria-label={inputLabel}
          className="input input-bordered input-sm w-64"
          placeholder="输入字体名，如 楷体"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <span className="flex-1 truncate text-base-content/80" style={{ fontFamily: value || undefined }}>
          {previewText}
        </span>
      </div>
    </div>
  )
}

/** 独立软件设置窗口：界面字体与小说正文字体 */
export const AppSettingsWindow = (): JSX.Element => {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [uiFonts, setUiFonts] = useState<string[]>([...FALLBACK_FONTS])
  const [editorFonts, setEditorFonts] = useState<string[]>([...FALLBACK_FONTS])

  useEffect(() => {
    let cancelled = false
    void window.api.getAppSettings().then((loaded) => {
      if (!cancelled) setSettings(loaded)
    })
    // 本地字体枚举：权限被拒或 API 不可用时回退内置清单
    void window.api
      .queryLocalFonts()
      .then((fonts) => {
        const list = normalizeFontList(fonts)
        if (cancelled) return
        if (list.length === 0) {
          setUiFonts([...FALLBACK_FONTS])
          setEditorFonts([...FALLBACK_FONTS])
        } else {
          setUiFonts(list)
          setEditorFonts(list)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setUiFonts([...FALLBACK_FONTS])
          setEditorFonts([...FALLBACK_FONTS])
        }
      })
    // 其他窗口保存的设置同步到本窗口
    const unsubscribe = window.api.onAppSettingsChanged((changed) => setSettings(changed))
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  const update = (patch: Partial<AppSettings>): void => {
    if (!settings) return
    const next: AppSettings = { ...settings, ...patch }
    setSettings(next)
    void window.api.saveAppSettings(next)
  }

  // 设置窗口自身也实时预览所选字体
  const style: CSSProperties = {}
  if (settings?.uiFontFamily) style.fontFamily = settings.uiFontFamily

  return (
    <div className="min-h-screen w-full bg-base-100 p-6" style={style}>
      <h1 className="mb-1 text-lg font-semibold">软件设置</h1>
      <p className="mb-6 text-sm text-base-content/60">
        修改后立即生效并自动保存；「跟随默认」表示使用应用内置字体。
      </p>

      {!settings ? (
        <div className="flex h-40 items-center justify-center">
          <span className="loading loading-spinner loading-md text-primary" />
        </div>
      ) : (
        <div className="space-y-8">
          <FontPicker
            label="界面字体"
            inputLabel="自定义界面字体"
            value={settings.uiFontFamily}
            fonts={uiFonts}
            previewText="小说编辑器界面文字预览"
            onChange={(value) => update({ uiFontFamily: value })}
          />
          <FontPicker
            label="正文字体"
            inputLabel="自定义正文字体"
            value={settings.editorFontFamily}
            fonts={editorFonts}
            previewText="正文预览：夜色渐深，他在灯下提笔。"
            onChange={(value) => update({ editorFontFamily: value })}
          />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => update({ uiFontFamily: '', editorFontFamily: '' })}
          >
            恢复默认字体
          </button>
        </div>
      )}
    </div>
  )
}

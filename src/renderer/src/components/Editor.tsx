import { JSX, useEffect, useRef, useState } from 'react'
import Vditor from 'vditor'
import 'vditor/dist/index.css'
import { getTheme, subscribeTheme } from '../theme'

import CryptoJs from 'crypto-js'
import { Spin } from 'antd'
import { LoadingOutlined } from '@ant-design/icons'
import { useCore } from '../providers/CoreProvider'

export interface EditorProps {
  currentKey: string
  filepath: string
  filename: string
  onSaveFile: (filePath: string, fileContent: string) => Promise<void>
  onReadFile: (filePath: string) => Promise<string>
  onUpdate: (filename: string, key: string, value: string, updated: boolean) => void
}
export const Editor = (props: EditorProps): JSX.Element => {
  const { core } = useCore()

  const vditor = useRef<Vditor | null>(null)

  const vditorRef = useRef<HTMLDivElement>(null)

  const [loading, setLoading] = useState<boolean>(true)

  const isReadFile = useRef<boolean>(false)

  const fileContentLength = useRef<number>(0)
  const fileContentMd5 = useRef<string>('')

  const elementId = `vditor-${props.filepath}`

  async function doSaveFile(content: string): Promise<void> {
    if (props.onSaveFile) {
      return props.onSaveFile(props.filepath, content)
    } else {
      throw new Error('onSaveFile is not defined')
    }
  }
  async function doReadFile(filePath: string): Promise<string> {
    if (props.onReadFile) {
      return props.onReadFile(filePath)
    }
    return ''
  }

  function computerMd5(content: string): string {
    const result = CryptoJs.MD5(content)
    return result.toString()
  }
  function doUpdate(value: string, updated: boolean): void {
    if (props.onUpdate) {
      props.onUpdate(props.filename, props.filepath, value, updated)
    }
  }

  function append(value: string): void {
    const content = vditor.current?.getValue() ?? ''
    vditor.current?.setValue(content + value, true)
    console.log('append', vditor.current?.getValue())
    console.log('vditor', vditor)
  }

  // 监听 Ctrl+S / Cmd+S 保存
  function keyDownKeyBoard(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      const content = vditor.current?.getValue() ?? ''
      doSaveFile(content)
        .then(() => {
          fileContentLength.current = content.length
          fileContentMd5.current = computerMd5(content)
        })
        .catch(() => {})
    }
  }

  function handleEditorKeyChange(key: string): void {
    if (props.currentKey === key) {
      document.addEventListener('keydown', keyDownKeyBoard)
      core.bus.on('editor-activate:append', append)
    } else {
      document.removeEventListener('keydown', keyDownKeyBoard)
      core.bus.off('editor-activate:append', append)
    }
  }

  useEffect(() => {
    // 主题订阅句柄：Vditor 初始化后赋值，卸载时统一取消
    let unsubscribeTheme: (() => void) | undefined
    if (vditorRef) {
      const $vditor = new Vditor(elementId, {
        // 初始主题跟随应用当前明暗设置
        theme: getTheme() === 'dark' ? 'dark' : 'classic',
        // 打包后页面以 file:// 加载，使用相对路径读取随应用发布的 dist 资源；开发时使用 dev server 源
        cdn: window.location.protocol === 'file:' ? '.' : window.location.origin,
        height: '100%',
        counter: {
          enable: true
        },
        preview: {
          maxWidth: 1200,
          theme: {
            current: getTheme() === 'dark' ? 'dark' : 'light'
          }
        },
        outline: {
          enable: true,
          position: 'left'
        },
        input(value: string): void {
          console.log(value.length, fileContentLength)
          if (fileContentLength.current === value.length) {
            const newMd5 = computerMd5(value)
            doUpdate(value, newMd5 != fileContentMd5.current)
          } else {
            doUpdate(value, true)
          }
        },
        after: (): void => {
          setLoading(false)
          vditor.current = $vditor
          doReadFile(props.filepath).then((content) => {
            isReadFile.current = true
            $vditor.setValue(content)

            fileContentLength.current = content.length
            fileContentMd5.current = computerMd5(content)
          })
        }
      })

      // 应用主题切换时同步 Vditor 编辑器与预览区主题
      unsubscribeTheme = subscribeTheme(() => {
        const dark = getTheme() === 'dark'
        $vditor.setTheme(dark ? 'dark' : 'classic', dark ? 'dark' : 'light')
      })
    }
    core.bus.on('editor-activate-key:change', handleEditorKeyChange)
    handleEditorKeyChange(props.currentKey)
    return (): void => {
      // 注销事件与主题订阅
      unsubscribeTheme?.()
      core.bus.off('editor-activate-key:change', handleEditorKeyChange)
      document.removeEventListener('keydown', keyDownKeyBoard)
      core.bus.off('editor-activate:append', append)

      // 释放vditor
      vditor.current?.destroy()
      vditor.current = null
    }
  }, [])
  return (
    <div className={'h-full w-full'}>
      {loading ? (
        <div className={'h-full w-full flex justify-center items-center bg-base-200'}>
          <Spin indicator={<LoadingOutlined spin />} size="large" />
        </div>
      ) : (
        void 0
      )}

      <div id={elementId} className="vditor h-full box-border" ref={vditorRef} />
    </div>
  )
}

import { JSX, useState } from 'react'
import { Button, Input, Modal, Popover, message } from 'antd'
import { EditOutlined } from '@ant-design/icons'
import { LocalStorageKeys } from '../utils/LocalStorageKeys'

interface SymbolInputBarProps {
  /** 点击符号时把文本插入到正文光标处 */
  onInsert: (text: string) => void
}

/** 默认符号列表：中文标点与常用写作符号 */
export const DEFAULT_SYMBOLS = [
  '，',
  '。',
  '、',
  '；',
  '：',
  '？',
  '！',
  '“',
  '”',
  '‘',
  '’',
  '（',
  '）',
  '《',
  '》',
  '【',
  '】',
  '——',
  '……',
  '·',
  '～',
  '￥',
  '%',
  '‰',
  '°',
  '±',
  '×',
  '÷',
  '≈',
  '≠',
  '≤',
  '≥',
  '→',
  '←',
  '↑',
  '↓',
  '★',
  '☆',
  '●',
  '○',
  '◆',
  '◇',
  '※'
]

/** 最多保留的符号数量 */
const MAX_SYMBOLS = 60

/** 单个符号的最大长度，避免误粘贴整段文字 */
const MAX_SYMBOL_LENGTH = 8

/**
 * 清洗符号列表：去空白、去重、限制长度与数量。
 * 返回空数组表示没有有效符号，由调用方决定是否回退默认。
 */
function sanitizeSymbols(input: unknown): string[] {
  if (!Array.isArray(input)) return []

  const result: string[] = []
  const seen = new Set<string>()
  for (const item of input) {
    if (typeof item !== 'string') continue
    const text = item.trim()
    if (!text || text.length > MAX_SYMBOL_LENGTH || seen.has(text)) continue
    seen.add(text)
    result.push(text)
    if (result.length >= MAX_SYMBOLS) break
  }
  return result
}

/** 读取本地保存的符号；缺失或损坏时回退默认列表 */
function loadSymbols(): string[] {
  try {
    const raw = localStorage.getItem(LocalStorageKeys.SYMBOL_BAR_ITEMS)
    if (!raw) return [...DEFAULT_SYMBOLS]
    const saved = sanitizeSymbols(JSON.parse(raw))
    return saved.length > 0 ? saved : [...DEFAULT_SYMBOLS]
  } catch (error) {
    console.error('读取快捷符号失败:', error)
    return [...DEFAULT_SYMBOLS]
  }
}

/** 保存符号列表；存储不可用时只影响下次启动 */
function persistSymbols(symbols: string[]): void {
  try {
    localStorage.setItem(LocalStorageKeys.SYMBOL_BAR_ITEMS, JSON.stringify(symbols))
  } catch (error) {
    console.error('保存快捷符号失败:', error)
  }
}

/**
 * 编辑器底部快捷符号条：点击符号插入正文，支持编辑列表与恢复默认。
 * 符号列表是全局偏好，不随小说切换。
 */
export const SymbolInputBar = (props: SymbolInputBarProps): JSX.Element => {
  const [symbols, setSymbols] = useState<string[]>(loadSymbols)
  // 编辑弹层：每行一个符号
  const [editOpen, setEditOpen] = useState(false)
  const [draft, setDraft] = useState('')

  /** 打开编辑层时把当前符号填入文本框 */
  const handleOpenChange = (open: boolean): void => {
    if (open) {
      setDraft(symbols.join('\n'))
    }
    setEditOpen(open)
  }

  /** 保存编辑结果 */
  const handleSave = (): void => {
    const parsed = draft
      .split('\n')
      .map((item) => item.trim())
      .filter(Boolean)
    const next = sanitizeSymbols(parsed)
    if (next.length === 0) {
      message.warning('请至少保留一个符号')
      return
    }

    setSymbols(next)
    persistSymbols(next)
    setEditOpen(false)
    message.success('符号已保存')
  }

  /** 恢复默认符号：覆盖当前自定义列表 */
  const handleRestoreDefault = (): void => {
    Modal.confirm({
      title: '恢复默认符号',
      content: '当前自定义符号将被覆盖，确定恢复默认吗？',
      okText: '恢复',
      cancelText: '取消',
      onOk: () => {
        const defaults = [...DEFAULT_SYMBOLS]
        setSymbols(defaults)
        persistSymbols(defaults)
        setDraft(defaults.join('\n'))
        setEditOpen(false)
        message.success('已恢复默认符号')
      }
    })
  }

  const editor = (
    <div className='w-72'>
      <div className='mb-1 text-xs text-base-content/60'>
        每行一个符号，最多 {MAX_SYMBOLS} 个
      </div>
      <Input.TextArea
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        autoSize={{ minRows: 8, maxRows: 12 }}
        placeholder={'，\n。\n……'}
      />
      <div className='mt-2 flex justify-end gap-2'>
        <Button size='small' onClick={handleRestoreDefault}>
          恢复默认
        </Button>
        <Button size='small' type='primary' onClick={handleSave}>
          保存
        </Button>
      </div>
    </div>
  )

  return (
    <div className='flex shrink-0 items-center gap-2 border-t border-base-300 bg-base-200 px-3 py-1'>
      {/* 符号区：数量较多时横向滚动，避免撑高编辑区 */}
      <div className='flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto'>
        {symbols.map((symbol, index) => (
          <button
            key={`${symbol}-${index}`}
            type='button'
            title={symbol}
            onClick={() => props.onInsert(symbol)}
            className='min-w-6 shrink-0 rounded px-1.5 py-0.5 text-sm text-base-content/70 transition-colors hover:bg-base-300 hover:text-primary'
          >
            {symbol}
          </button>
        ))}
      </div>

      <Popover
        content={editor}
        trigger='click'
        open={editOpen}
        onOpenChange={handleOpenChange}
        placement='topRight'
      >
        <Button size='small' type='text' icon={<EditOutlined />} className='shrink-0 text-base-content/60'>
          编辑
        </Button>
      </Popover>
    </div>
  )
}

import { JSX, useEffect, useState } from 'react'
import { message } from '../../components/notifications'
import Icon from '@mdi/react'
import { mdiContentCopy, mdiSend } from '@mdi/js'
import { insertIntoActiveEditor } from '../../editor/active-editor'
import { LocalStorageKeys } from '../../utils/LocalStorageKeys'

/** 随机工具可选项 */
const DICE_SIDES = [4, 6, 8, 10, 12, 20, 100]

/** 随机工具持久化设置 */
interface RandomSettings {
  min: number
  max: number
  count: number
  unique: boolean
  listText: string
  listCount: number
  listUnique: boolean
  listShuffle: boolean
  diceSides: number
  diceCount: number
}

/** 默认设置 */
const DEFAULT_SETTINGS: RandomSettings = {
  min: 1,
  max: 100,
  count: 1,
  unique: false,
  listText: '',
  listCount: 1,
  listUnique: true,
  listShuffle: false,
  diceSides: 6,
  diceCount: 1
}

/** 生成结果 */
interface RandomResult {
  label: string
  text: string
}

function NumberField({
  label,
  value,
  fallback,
  min,
  max,
  disabled,
  onChange
}: {
  label: string
  value: number
  fallback: number
  min?: number
  max?: number
  disabled?: boolean
  onChange: (value: number) => void
}): JSX.Element {
  return (
    <label className='block'>
      <span className='mb-1 block text-xs text-base-content/60'>{label}</span>
      <input
        type='number'
        className='input input-sm w-full'
        defaultValue={value}
        min={min}
        max={max}
        step={1}
        disabled={disabled}
        onChange={(event) => {
          const number = event.currentTarget.valueAsNumber
          onChange(Number.isNaN(number) ? fallback : number)
        }}
        onBlur={(event) => {
          const number = event.currentTarget.valueAsNumber
          const rounded = Number.isNaN(number) ? fallback : Math.round(number)
          const clamped = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, rounded))
          event.currentTarget.value = String(clamped)
          onChange(clamped)
        }}
      />
    </label>
  )
}

/** 把未知值收敛为指定范围内的整数 */
function toInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.min(max, Math.max(min, Math.round(num)))
}

/** 读取持久化设置；损坏时回到默认值 */
function loadSettings(): RandomSettings {
  try {
    const raw = localStorage.getItem(LocalStorageKeys.RANDOM_TOOL_STATE)
    if (!raw) return DEFAULT_SETTINGS
    const parsed = JSON.parse(raw) as Partial<RandomSettings>
    return {
      min: toInt(parsed.min, DEFAULT_SETTINGS.min, -1_000_000, 1_000_000),
      max: toInt(parsed.max, DEFAULT_SETTINGS.max, -1_000_000, 1_000_000),
      count: toInt(parsed.count, DEFAULT_SETTINGS.count, 1, 20),
      unique: Boolean(parsed.unique),
      listText: typeof parsed.listText === 'string' ? parsed.listText : '',
      listCount: toInt(parsed.listCount, DEFAULT_SETTINGS.listCount, 1, 100),
      listUnique: parsed.listUnique === undefined ? true : Boolean(parsed.listUnique),
      listShuffle: Boolean(parsed.listShuffle),
      diceSides: DICE_SIDES.includes(Number(parsed.diceSides))
        ? Number(parsed.diceSides)
        : DEFAULT_SETTINGS.diceSides,
      diceCount: toInt(parsed.diceCount, DEFAULT_SETTINGS.diceCount, 1, 10)
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

/**
 * 使用 crypto.getRandomValues 生成 [0, maxExclusive) 的随机整数。
 * 通过拒绝采样剔除超出整倍数区间的值，避免取模偏差。
 */
function randomBelow(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0 || maxExclusive > 0x100000000) {
    throw new Error('随机范围无效')
  }
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive
  const buffer = new Uint32Array(1)
  // 循环体内先赋值再判断，此处无需初始值
  let value: number
  do {
    crypto.getRandomValues(buffer)
    value = buffer[0]
  } while (value >= limit)
  return value % maxExclusive
}

/** 生成 [min, max] 内的随机整数 */
function randomInt(min: number, max: number): number {
  return min + randomBelow(max - min + 1)
}

/** Fisher-Yates 洗牌，使用安全随机数 */
function shuffleList<T>(list: T[]): T[] {
  const copy = [...list]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randomBelow(i + 1)
    const temp = copy[i]
    copy[i] = copy[j]
    copy[j] = temp
  }
  return copy
}

/**
 * 随机工具。
 * 提供随机数字、随机列表（抽取/洗牌）以及骰子/硬币，结果可复制或发送到当前章节。
 */
export const RandomTool = (): JSX.Element => {
  // 初次渲染读取持久化设置
  const [initial] = useState(loadSettings)

  // 数字设置
  const [min, setMin] = useState(initial.min)
  const [max, setMax] = useState(initial.max)
  const [count, setCount] = useState(initial.count)
  const [unique, setUnique] = useState(initial.unique)

  // 列表设置
  const [listText, setListText] = useState(initial.listText)
  const [listCount, setListCount] = useState(initial.listCount)
  const [listUnique, setListUnique] = useState(initial.listUnique)
  const [listShuffle, setListShuffle] = useState(initial.listShuffle)

  // 骰子设置
  const [diceSides, setDiceSides] = useState(initial.diceSides)
  const [diceCount, setDiceCount] = useState(initial.diceCount)

  // 最近一次结果（不持久化）
  const [result, setResult] = useState<RandomResult | null>(null)
  const [activeTab, setActiveTab] = useState<'number' | 'list' | 'dice'>('number')

  // 设置变化时写入本地存储，下次打开沿用
  useEffect(() => {
    const settings: RandomSettings = {
      min,
      max,
      count,
      unique,
      listText,
      listCount,
      listUnique,
      listShuffle,
      diceSides,
      diceCount
    }
    try {
      localStorage.setItem(LocalStorageKeys.RANDOM_TOOL_STATE, JSON.stringify(settings))
    } catch (error) {
      console.error('保存随机工具设置失败:', error)
    }
  }, [min, max, count, unique, listText, listCount, listUnique, listShuffle, diceSides, diceCount])

  /** 解析列表文本：按行拆分、去空白、保留空行以外的内容 */
  function parseList(): string[] {
    return listText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
  }

  /** 生成随机数字 */
  function generateNumbers(): void {
    if (!Number.isInteger(min) || !Number.isInteger(max)) {
      message.warning('最小值和最大值必须是整数')
      return
    }
    if (min > max) {
      message.warning('最小值不能大于最大值')
      return
    }
    if (!Number.isInteger(count) || count < 1 || count > 20) {
      message.warning('生成个数需在 1 到 20 之间')
      return
    }

    const rangeSize = max - min + 1
    if (unique && count > rangeSize) {
      message.warning('不重复模式下，生成个数不能超过范围内的整数数量')
      return
    }

    try {
      let values: number[] = []
      if (unique) {
        // 数量较小，用集合去重即可
        const picked = new Set<number>()
        while (picked.size < count) picked.add(randomInt(min, max))
        values = [...picked]
      } else {
        values = Array.from({ length: count }, () => randomInt(min, max))
      }
      setResult({
        label: `随机数字（${min} ~ ${max}${unique ? '，不重复' : ''}）`,
        text: values.join(', ')
      })
    } catch (error) {
      message.error(error instanceof Error ? error.message : '生成失败')
    }
  }

  /** 从列表抽取或洗牌 */
  function generateList(): void {
    const items = parseList()
    if (items.length === 0) {
      message.warning('请先输入列表内容，每行一项')
      return
    }

    // 洗牌模式：输出全部条目的随机顺序
    if (listShuffle) {
      setResult({
        label: `列表洗牌（${items.length} 项）`,
        text: shuffleList(items).join('\n')
      })
      return
    }

    if (!Number.isInteger(listCount) || listCount < 1) {
      message.warning('抽取个数需大于 0')
      return
    }

    const pool = listUnique ? [...new Set(items)] : items
    if (listUnique && listCount > pool.length) {
      message.warning('不重复模式下，抽取个数不能超过列表项数')
      return
    }

    try {
      let picked: string[] = []
      if (listUnique) {
        // 打乱后取前 N 项，保证不重复
        picked = shuffleList(pool).slice(0, listCount)
      } else {
        picked = Array.from({ length: listCount }, () => pool[randomInt(0, pool.length - 1)])
      }
      setResult({
        label: `随机列表（从 ${items.length} 项中抽取 ${picked.length} 项）`,
        text: picked.join('\n')
      })
    } catch (error) {
      message.error(error instanceof Error ? error.message : '抽取失败')
    }
  }

  /** 掷骰子 */
  function rollDice(): void {
    if (!Number.isInteger(diceCount) || diceCount < 1 || diceCount > 10) {
      message.warning('骰子数量需在 1 到 10 之间')
      return
    }
    try {
      const rolls = Array.from({ length: diceCount }, () => randomInt(1, diceSides))
      const total = rolls.reduce((sum, value) => sum + value, 0)
      setResult({
        label: `掷骰（d${diceSides} × ${diceCount}）`,
        text: diceCount === 1 ? `d${diceSides}：${total}` : `${rolls.join(' + ')} = ${total}`
      })
    } catch (error) {
      message.error(error instanceof Error ? error.message : '掷骰失败')
    }
  }

  /** 抛硬币 */
  function flipCoin(): void {
    setResult({
      label: '抛硬币',
      text: randomBelow(2) === 0 ? '正面' : '反面'
    })
  }

  /** 复制结果 */
  function handleCopy(): void {
    if (!result) return
    navigator.clipboard
      .writeText(result.text)
      .then(() => message.success('已复制到剪贴板'))
      .catch(() => message.error('复制失败'))
  }

  /** 发送结果到当前章节 */
  function handleSend(): void {
    if (!result) return
    if (!insertIntoActiveEditor(result.text)) {
      message.warning('请先打开一个小说章节，再发送')
      return
    }
    message.success('已发送到编辑器')
  }

  return (
    <div className='h-full overflow-auto p-3'>
      <div role='tablist' aria-label='随机工具' className='tabs tabs-border mb-3'>
        {(
          [
            { key: 'number', label: '数字' },
            { key: 'list', label: '列表' },
            { key: 'dice', label: '骰子/硬币' }
          ] as const
        ).map((tab, index, tabs) => (
          <button
            key={tab.key}
            type='button'
            role='tab'
            className={`tab ${activeTab === tab.key ? 'tab-active' : ''}`}
            aria-selected={activeTab === tab.key}
            tabIndex={activeTab === tab.key ? 0 : -1}
            onClick={() => setActiveTab(tab.key)}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
              event.preventDefault()
              const next =
                (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
              setActiveTab(tabs[next].key)
              event.currentTarget.parentElement
                ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
                [next]?.focus()
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div role='tabpanel'>
        {activeTab === 'number' && (
          <div className='space-y-2'>
            <div className='grid grid-cols-3 gap-2'>
              <NumberField label='最小值' value={min} fallback={0} onChange={setMin} />
              <NumberField label='最大值' value={max} fallback={0} onChange={setMax} />
              <NumberField
                label='个数'
                value={count}
                fallback={1}
                min={1}
                max={20}
                onChange={setCount}
              />
            </div>
            <div className='flex items-center justify-between'>
              <label className='flex items-center gap-2 text-sm'>
                <input
                  type='checkbox'
                  className='checkbox checkbox-sm'
                  checked={unique}
                  onChange={(e) => setUnique(e.target.checked)}
                />
                结果不重复
              </label>
              <button type='button' className='btn btn-primary btn-sm' onClick={generateNumbers}>
                生成数字
              </button>
            </div>
          </div>
        )}
        {activeTab === 'list' && (
          <div className='space-y-2'>
            <textarea
              className='textarea textarea-bordered h-24 w-full resize-y text-sm'
              placeholder={'每行一个候选，例如：\n林晚\n青云山\n青霜剑'}
              value={listText}
              onChange={(e) => setListText(e.target.value)}
            />
            <div className='grid grid-cols-2 gap-2'>
              <NumberField
                label='抽取个数'
                value={listCount}
                fallback={1}
                min={1}
                max={100}
                disabled={listShuffle}
                onChange={setListCount}
              />
              <div className='flex flex-col justify-end gap-1'>
                <label className='flex items-center gap-2 text-sm'>
                  <input
                    type='checkbox'
                    className='checkbox checkbox-sm'
                    checked={listUnique}
                    disabled={listShuffle}
                    onChange={(e) => setListUnique(e.target.checked)}
                  />
                  不重复
                </label>
                <label className='flex items-center gap-2 text-sm'>
                  <input
                    type='checkbox'
                    className='checkbox checkbox-sm'
                    checked={listShuffle}
                    onChange={(e) => setListShuffle(e.target.checked)}
                  />
                  打乱完整顺序
                </label>
              </div>
            </div>
            <div className='flex items-center justify-between'>
              <span className='badge badge-sm'>按行识别条目</span>
              <button type='button' className='btn btn-primary btn-sm' onClick={generateList}>
                {listShuffle ? '洗牌' : '抽取'}
              </button>
            </div>
          </div>
        )}
        {activeTab === 'dice' && (
          <div className='space-y-3'>
            <div className='grid grid-cols-2 gap-2'>
              <label className='block'>
                <span className='mb-1 block text-xs text-base-content/60'>骰子面数</span>
                <select
                  className='select select-sm w-full'
                  value={diceSides}
                  onChange={(event) => setDiceSides(Number(event.target.value))}
                >
                  {DICE_SIDES.map((sides) => (
                    <option key={sides} value={sides}>
                      d{sides}
                    </option>
                  ))}
                </select>
              </label>
              <NumberField
                label='数量'
                value={diceCount}
                fallback={1}
                min={1}
                max={10}
                onChange={setDiceCount}
              />
            </div>
            <div className='flex items-center gap-2'>
              <button type='button' className='btn btn-primary btn-sm' onClick={rollDice}>
                掷骰子
              </button>
              <button type='button' className='btn btn-sm' onClick={flipCoin}>
                抛硬币
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 结果区：复制或发送到当前小说章节 */}
      {result && (
        <div className='mt-3 rounded-md border border-base-300 bg-base-200 p-2'>
          <div className='mb-1 flex items-center justify-between gap-2'>
            <span className='truncate text-xs text-base-content/60'>{result.label}</span>
            <div className='flex gap-0.5'>
              <button type='button' className='btn btn-ghost btn-sm' onClick={handleCopy}>
                <Icon path={mdiContentCopy} size={0.7} aria-hidden />
                复制
              </button>
              <button type='button' className='btn btn-ghost btn-sm' onClick={handleSend}>
                <Icon path={mdiSend} size={0.7} aria-hidden />
                发送
              </button>
            </div>
          </div>
          <div className='max-h-24 overflow-auto whitespace-pre-wrap break-all text-sm text-base-content'>
            {result.text}
          </div>
        </div>
      )}
    </div>
  )
}

import { JSX, useEffect, useMemo, useState } from 'react'
import {
  Button,
  Card,
  Col,
  Input,
  List,
  Popconfirm,
  Radio,
  Row,
  Select,
  Space,
  Tag,
  message
} from 'antd'
import {
  CopyOutlined,
  DeleteOutlined,
  HeartFilled,
  HeartOutlined,
  ReloadOutlined,
  RobotOutlined,
  SendOutlined,
  StarFilled,
  SyncOutlined
} from '@ant-design/icons'
import { insertIntoActiveEditor } from '../../editor/active-editor'
import { LocalStorageKeys } from '../../utils/LocalStorageKeys'
import { useToolAIWriting } from '../useToolAIWriting'
import {
  chineseSurname,
  commonSingleNames,
  commonDoubleNames,
  femaleSingleNames,
  femaleDoubleNames,
  maleSingleNames,
  maleDoubleNames,
  nameCategories
} from './create-name-data'

/** 性别类型 */
type GenderType = 'male' | 'female' | 'common'

/** 姓名总字数 */
type NameCount = 2 | 3 | 4

/** 收藏的名字 */
interface SavedName {
  name: string
  gender: GenderType
  timestamp: number
}

/** 生成的名字记录 */
interface GeneratedName {
  name: string
  gender: GenderType
}

/** 最近生成保留条数 */
const HISTORY_LIMIT = 50

/** AI 一次生成的数量选项 */
const AI_COUNT_OPTIONS = [
  { label: '5 个', value: 5 },
  { label: '10 个', value: 10 }
]

/** 判断是否为合法性别值，用于读取历史数据 */
function isGender(value: unknown): value is GenderType {
  return value === 'male' || value === 'female' || value === 'common'
}

/** 规范化历史记录：过滤无效项、按名字去重并限制条数 */
function normalizeHistory(raw: unknown): GeneratedName[] {
  if (!Array.isArray(raw)) return []
  const result: GeneratedName[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    const name = typeof item?.name === 'string' ? item.name.trim() : ''
    if (!name || seen.has(name)) continue
    seen.add(name)
    result.push({ name, gender: isGender(item?.gender) ? item.gender : 'common' })
    if (result.length >= HISTORY_LIMIT) break
  }
  return result
}

/** 规范化收藏：兼容旧数据缺少字段的情况 */
function normalizeSaved(raw: unknown): SavedName[] {
  if (!Array.isArray(raw)) return []
  const result: SavedName[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    const name = typeof item?.name === 'string' ? item.name.trim() : ''
    if (!name || seen.has(name)) continue
    seen.add(name)
    result.push({
      name,
      gender: isGender(item?.gender) ? item.gender : 'common',
      timestamp: typeof item?.timestamp === 'number' ? item.timestamp : Date.now()
    })
  }
  return result
}

/**
 * 解析 AI 返回的名字列表。
 * 兼容编号、项目符号、引号包裹等常见格式，并限制为指定总字数。
 */
function parseAINames(text: string, limit: number, totalLength: NameCount): string[] {
  const result: string[] = []
  const seen = new Set<string>()
  for (const line of text.split(/\r?\n/)) {
    let value = line.trim()
    if (!value) continue
    // 去掉行首编号、项目符号与包裹引号
    value = value
      .replace(/^\d+[.、)．]\s*/, '')
      .replace(/^[-*•]\s*/, '')
      .replace(/^["'“”‘’「」『』]+|["'“”‘’「」『』]+$/g, '')
      .trim()
    if (!value || seen.has(value)) continue
    // 只接受纯中文姓名，且总字数符合当前设置
    if (!/^[\u4e00-\u9fa5]{2,6}$/.test(value) || value.length !== totalLength) continue
    seen.add(value)
    result.push(value)
    if (result.length >= limit) break
  }
  return result
}

export const CreateNameTools = (): JSX.Element => {
  // 性别选择
  const [gender, setGender] = useState<GenderType>('common')
  // 姓名总字数
  const [nameCount, setNameCount] = useState<NameCount>(2)
  // 当前生成的名字
  const [currentName, setCurrentName] = useState<GeneratedName | null>(null)
  // 批量/AI 生成的当前结果（临时，不持久化）
  const [batchResults, setBatchResults] = useState<GeneratedName[]>([])
  // 最近生成历史（持久化，上限 HISTORY_LIMIT）
  const [nameHistory, setNameHistory] = useState<GeneratedName[]>([])
  // 收藏的名字
  const [savedNames, setSavedNames] = useState<SavedName[]>([])
  // 姓氏筛选
  const [surnameFilter, setSurnameFilter] = useState('')
  // 名字前缀（只作用于名字部分首字）
  const [prefixFilter, setPrefixFilter] = useState('')
  // AI 起名面板
  const [aiOpen, setAiOpen] = useState(false)
  const [aiStyle, setAiStyle] = useState('')
  const [aiCount, setAiCount] = useState<5 | 10>(5)
  const { streaming, streamText, generate, cancel } = useToolAIWriting()

  // 读取收藏与历史
  useEffect(() => {
    try {
      const saved = localStorage.getItem(LocalStorageKeys.CREATE_NAME_SAVED)
      if (saved) setSavedNames(normalizeSaved(JSON.parse(saved)))
    } catch (error) {
      console.error('读取收藏失败:', error)
    }
    try {
      const history = localStorage.getItem(LocalStorageKeys.CREATE_NAME_HISTORY)
      if (history) setNameHistory(normalizeHistory(JSON.parse(history)))
    } catch (error) {
      console.error('读取起名历史失败:', error)
    }
  }, [])

  /** 保存收藏到本地 */
  const saveFavorites = (names: SavedName[]): void => {
    try {
      localStorage.setItem(LocalStorageKeys.CREATE_NAME_SAVED, JSON.stringify(names))
    } catch (error) {
      console.error('保存收藏失败:', error)
    }
  }

  /** 保存最近生成到本地 */
  const saveHistory = (names: GeneratedName[]): void => {
    try {
      localStorage.setItem(LocalStorageKeys.CREATE_NAME_HISTORY, JSON.stringify(names))
    } catch (error) {
      console.error('保存起名历史失败:', error)
    }
  }

  /** 候选姓氏：按筛选过滤；2 字姓名排除复姓 */
  const filteredSurnames = useMemo(() => {
    const keyword = surnameFilter.trim()
    let surnames = keyword ? chineseSurname.filter((surname) => surname.includes(keyword)) : chineseSurname
    if (nameCount === 2) surnames = surnames.filter((surname) => surname.length === 1)
    return surnames
  }, [surnameFilter, nameCount])

  /** 按性别取名字用字池 */
  const getGivenPools = (): { single: string[]; double: string[] } => {
    switch (gender) {
      case 'male':
        return { single: maleSingleNames, double: maleDoubleNames }
      case 'female':
        return { single: femaleSingleNames, double: femaleDoubleNames }
      default:
        return { single: commonSingleNames, double: commonDoubleNames }
    }
  }

  /** 从数组中随机取一个元素 */
  const randomPick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)]

  /**
   * 生成一个姓名。
   * 姓氏长度由数据决定；名字部分按剩余字数取单字或双字组合。
   * 前缀只替换名字部分首字，长度超过名字部分时跳过并标记。
   */
  const buildName = (
    surnames: string[],
    pools: { single: string[]; double: string[] }
  ): { name: string; prefixIgnored: boolean } | null => {
    if (surnames.length === 0) return null
    const surname = randomPick(surnames)
    const givenLength = nameCount - surname.length
    if (givenLength < 1) return null

    let given: string
    if (givenLength === 1) {
      given = randomPick(pools.single)
    } else if (givenLength === 2) {
      given = randomPick(pools.double)
    } else {
      // 3 字名字部分：双字名 + 单字，保证有常见组合
      given = randomPick(pools.double) + randomPick(pools.single)
    }

    let prefixIgnored = false
    const prefix = prefixFilter.trim()
    if (prefix) {
      if (prefix.length > given.length) {
        // 前缀放不下：保留原名字，稍后统一提示
        prefixIgnored = true
      } else {
        given = prefix[0] + given.slice(1)
      }
    }

    return { name: surname + given, prefixIgnored }
  }

  /**
   * 生成一批去重的名字。
   * 姓氏候选为空时返回空数组并提示；前缀放不下时只提示一次。
   */
  const generateNames = (count: number): GeneratedName[] => {
    if (filteredSurnames.length === 0) {
      if (surnameFilter.trim()) {
        message.warning(
          nameCount === 2
            ? `没有匹配“${surnameFilter.trim()}”的单字姓氏，2 字姓名不支持复姓`
            : `没有匹配“${surnameFilter.trim()}”的姓氏`
        )
      } else {
        message.warning('没有可用的姓氏')
      }
      return []
    }

    const pools = getGivenPools()
    const result: GeneratedName[] = []
    const seen = new Set<string>()
    let prefixIgnored = false
    // 随机生成可能重复，限制尝试次数避免极端情况下死循环
    for (let attempt = 0; attempt < count * 20 && result.length < count; attempt++) {
      const built = buildName(filteredSurnames, pools)
      if (!built) break
      prefixIgnored = prefixIgnored || built.prefixIgnored
      if (seen.has(built.name)) continue
      seen.add(built.name)
      result.push({ name: built.name, gender })
    }

    if (prefixIgnored) {
      message.info('名字前缀长于名字部分，部分结果未应用前缀')
    }
    return result
  }

  /** 写入最近生成历史：新结果置顶、按名字去重、限制条数 */
  const addToHistory = (entries: GeneratedName[]): void => {
    if (entries.length === 0) return
    setNameHistory((prev) => {
      const incoming = new Set(entries.map((entry) => entry.name))
      const next = [...entries, ...prev.filter((item) => !incoming.has(item.name))].slice(
        0,
        HISTORY_LIMIT
      )
      saveHistory(next)
      return next
    })
  }

  /** 生成单个名字并设为当前名字 */
  const handleGenerateOne = (): void => {
    const [entry] = generateNames(1)
    if (!entry) return
    setCurrentName(entry)
    addToHistory([entry])
  }

  /** 批量生成：结果进入临时列表，同时写入历史 */
  const handleGenerateBatch = (count: number): void => {
    const entries = generateNames(count)
    if (entries.length === 0) return
    setBatchResults(entries)
    addToHistory(entries)
  }

  /** 收藏/取消收藏 */
  const toggleSaveName = (name: string): void => {
    const exists = savedNames.some((item) => item.name === name)
    const updated = exists
      ? savedNames.filter((item) => item.name !== name)
      : [...savedNames, { name, gender, timestamp: Date.now() }]
    setSavedNames(updated)
    saveFavorites(updated)
    message.success(exists ? '已取消收藏' : '已收藏')
  }

  /** 删除收藏 */
  const deleteSavedName = (name: string): void => {
    const updated = savedNames.filter((item) => item.name !== name)
    setSavedNames(updated)
    saveFavorites(updated)
    message.success('已删除')
  }

  /** 清空收藏 */
  const clearSavedNames = (): void => {
    setSavedNames([])
    saveFavorites([])
    message.success('已清空收藏')
  }

  /** 清空最近生成 */
  const clearHistory = (): void => {
    setNameHistory([])
    saveHistory([])
    message.success('已清空最近生成')
  }

  /** 复制到剪贴板 */
  const copyToClipboard = (text: string): void => {
    navigator.clipboard
      .writeText(text)
      .then(() => message.success('已复制到剪贴板'))
      .catch(() => message.error('复制失败'))
  }

  /** 发送到当前激活的小说章节 */
  const sendToEditor = (text: string): void => {
    if (!insertIntoActiveEditor(text)) {
      message.warning('请先打开一个小说章节，再发送')
      return
    }
    message.success('已发送到编辑器')
  }

  /** 发起 AI 起名 */
  const handleAIGenerate = async (): Promise<void> => {
    if (streaming) return
    if (filteredSurnames.length === 0) {
      message.warning('当前姓氏筛选没有可用姓氏，请调整后再试')
      return
    }

    // 把当前表单设置转成明确约束，要求模型只输出名字行
    const systemPrompt =
      '你是一位中文小说起名助手。请只输出名字列表，每行一个名字，不要编号、解释、标点、引号或 Markdown。'
    const userPrompt = [
      `请生成 ${aiCount} 个中文姓名。`,
      `性别倾向：${gender === 'male' ? '男性' : gender === 'female' ? '女性' : '不限'}`,
      `姓名总字数：${nameCount} 字`,
      `姓氏要求：${
        surnameFilter.trim()
          ? `姓氏中包含“${surnameFilter.trim()}”`
          : nameCount === 2
            ? '使用常见单字姓氏'
            : '使用常见中文姓氏'
      }`,
      `名字前缀：${prefixFilter.trim() || '无'}`,
      `风格或意境：${aiStyle.trim() || '不限制'}`,
      '要求：每个名字都符合上述总字数；不要重复；只输出名字本身。'
    ].join('\n')

    await generate({
      systemPrompt,
      userPrompt,
      temperature: 1,
      maxTokens: 2048,
      onDone: (text) => {
        const names = parseAINames(text, aiCount, nameCount)
        if (names.length === 0) {
          message.error('AI 未返回有效名字，请重试或调整筛选条件')
          return
        }
        const entries = names.map((name) => ({ name, gender }))
        setBatchResults(entries)
        addToHistory(entries)
        message.success(`AI 已生成 ${entries.length} 个名字`)
      },
      onError: (error) => message.error(error)
    })
  }

  /** 性别标签 */
  const getGenderTag = (value: GenderType): JSX.Element => {
    switch (value) {
      case 'male':
        return <Tag color='blue'>男</Tag>
      case 'female':
        return <Tag color='pink'>女</Tag>
      default:
        return <Tag color='green'>通用</Tag>
    }
  }

  return (
    <div className='h-full flex gap-4 p-4 overflow-hidden'>
      {/* 左侧主操作区：生成、批量结果、历史与说明 */}
      <div className='flex-1 min-w-0 space-y-4 overflow-auto pr-1'>
        <Card title='起名生成器' size='small'>
          {/* 筛选条件 */}
          <Space direction='vertical' className='w-full mb-3'>
            <div>
              <span className='text-gray-600 mr-2'>性别:</span>
              <Radio.Group value={gender} onChange={(e) => setGender(e.target.value)}>
                <Radio.Button value='common'>通用</Radio.Button>
                <Radio.Button value='male'>男</Radio.Button>
                <Radio.Button value='female'>女</Radio.Button>
              </Radio.Group>
            </div>
            <div>
              <span className='text-gray-600 mr-2'>名字字数:</span>
              <Radio.Group
                value={nameCount}
                onChange={(e) => setNameCount(e.target.value as NameCount)}
              >
                <Radio.Button value={2}>2字</Radio.Button>
                <Radio.Button value={3}>3字</Radio.Button>
                <Radio.Button value={4}>4字</Radio.Button>
              </Radio.Group>
            </div>
            <Row gutter={8} className='w-full'>
              <Col span={12}>
                <Input
                  placeholder='姓氏筛选（如：张）'
                  value={surnameFilter}
                  onChange={(e) => setSurnameFilter(e.target.value)}
                  allowClear
                />
              </Col>
              <Col span={12}>
                <Input
                  placeholder='名字前缀（如：欣）'
                  value={prefixFilter}
                  onChange={(e) => setPrefixFilter(e.target.value)}
                  allowClear
                />
              </Col>
            </Row>
          </Space>

          {/* 当前生成的名字 */}
          <div className='text-center py-5 bg-gray-50 rounded-lg mb-3'>
            {currentName ? (
              <div>
                <div className='text-4xl font-bold text-gray-800 mb-2'>{currentName.name}</div>
                <div className='flex justify-center gap-2'>
                  {getGenderTag(currentName.gender)}
                  <Tag color='gold'>{currentName.name.length}字</Tag>
                </div>
              </div>
            ) : (
              <div className='text-gray-400 text-lg'>点击下方按钮生成名字</div>
            )}
          </div>

          {/* 当前名字操作 */}
          <Space className='w-full justify-center' wrap>
            <Button type='primary' icon={<SyncOutlined />} onClick={handleGenerateOne}>
              生成
            </Button>
            <Button
              icon={<CopyOutlined />}
              onClick={() => currentName && copyToClipboard(currentName.name)}
              disabled={!currentName}
            >
              复制
            </Button>
            <Button
              icon={<SendOutlined />}
              onClick={() => currentName && sendToEditor(currentName.name)}
              disabled={!currentName}
            >
              发送
            </Button>
            <Button
              type={savedNames.some((item) => item.name === currentName?.name) ? 'primary' : 'default'}
              danger={savedNames.some((item) => item.name === currentName?.name)}
              icon={
                savedNames.some((item) => item.name === currentName?.name) ? (
                  <HeartFilled />
                ) : (
                  <HeartOutlined />
                )
              }
              onClick={() => currentName && toggleSaveName(currentName.name)}
              disabled={!currentName}
            >
              {savedNames.some((item) => item.name === currentName?.name) ? '已收藏' : '收藏'}
            </Button>
          </Space>

          {/* 批量生成与 AI 起名 */}
          <div className='mt-4 pt-4 border-t border-gray-200'>
            <div className='flex items-center gap-2 flex-wrap'>
              <span className='text-gray-600'>批量生成:</span>
              <Button size='small' onClick={() => handleGenerateBatch(5)}>
                5个
              </Button>
              <Button size='small' onClick={() => handleGenerateBatch(10)}>
                10个
              </Button>
              <Button size='small' onClick={() => handleGenerateBatch(20)}>
                20个
              </Button>
              <Button
                size='small'
                icon={<RobotOutlined />}
                type={aiOpen ? 'primary' : 'default'}
                onClick={() => setAiOpen((value) => !value)}
              >
                AI 起名
              </Button>
            </div>

            {/* AI 起名面板：风格、数量、生成与流式预览 */}
            {aiOpen && (
              <div className='mt-3 space-y-2 rounded-md border border-gray-200 bg-gray-50 p-3'>
                <Input
                  size='small'
                  placeholder='风格或意境（可选，如：清冷、古风、边塞）'
                  value={aiStyle}
                  onChange={(e) => setAiStyle(e.target.value)}
                  allowClear
                />
                <div className='flex items-center gap-2'>
                  <Select
                    size='small'
                    value={aiCount}
                    options={AI_COUNT_OPTIONS}
                    onChange={(value) => setAiCount(value === 10 ? 10 : 5)}
                    className='w-24'
                  />
                  <Button
                    size='small'
                    type='primary'
                    icon={<RobotOutlined />}
                    loading={streaming}
                    onClick={() => void handleAIGenerate()}
                  >
                    开始生成
                  </Button>
                  {streaming && (
                    <Button size='small' onClick={cancel}>
                      取消
                    </Button>
                  )}
                  <span className='text-xs text-gray-400'>使用已配置的 AI 模型</span>
                </div>
                {(streaming || streamText) && (
                  <pre className='max-h-32 overflow-auto whitespace-pre-wrap rounded bg-white p-2 text-xs text-gray-600'>
                    {streamText || '正在生成…'}
                  </pre>
                )}
              </div>
            )}
          </div>
        </Card>

        {/* 批量/AI 结果列表 */}
        <Card
          title='本次生成结果'
          size='small'
          extra={<span className='text-xs text-gray-400'>共 {batchResults.length} 个</span>}
        >
          {batchResults.length === 0 ? (
            <div className='text-center text-gray-400 py-3'>批量或 AI 生成后显示在这里</div>
          ) : (
            <List
              size='small'
              dataSource={batchResults}
              renderItem={(item) => (
                <List.Item
                  actions={[
                    <Button
                      key='copy'
                      type='text'
                      size='small'
                      icon={<CopyOutlined />}
                      onClick={() => copyToClipboard(item.name)}
                    />,
                    <Button
                      key='send'
                      type='text'
                      size='small'
                      icon={<SendOutlined />}
                      onClick={() => sendToEditor(item.name)}
                    />,
                    <Button
                      key='save'
                      type='text'
                      size='small'
                      icon={
                        savedNames.some((saved) => saved.name === item.name) ? (
                          <HeartFilled className='text-red-500' />
                        ) : (
                          <HeartOutlined />
                        )
                      }
                      onClick={() => toggleSaveName(item.name)}
                    />
                  ]}
                >
                  <span
                    className='cursor-pointer text-base'
                    onClick={() => setCurrentName(item)}
                  >
                    {item.name}
                  </span>
                  <span className='ml-2'>{getGenderTag(item.gender)}</span>
                </List.Item>
              )}
            />
          )}
        </Card>

        {/* 最近生成 */}
        <Card
          title={
            <span>
              <ReloadOutlined className='text-blue-500 mr-2' />
              最近生成 ({nameHistory.length})
            </span>
          }
          size='small'
          extra={
            nameHistory.length > 0 && (
              <Popconfirm title='清空最近生成？' onConfirm={clearHistory} okText='清空' cancelText='取消'>
                <Button type='text' size='small' danger>
                  清空
                </Button>
              </Popconfirm>
            )
          }
        >
          <div className='flex flex-wrap gap-2'>
            {nameHistory.map((item) => {
              const isSaved = savedNames.some((saved) => saved.name === item.name)
              return (
                <Tag
                  key={item.name}
                  className='px-3 py-2 text-base cursor-pointer hover:bg-blue-50'
                  onClick={() => copyToClipboard(item.name)}
                >
                  {item.name}
                  {getGenderTag(item.gender)}
                  <Button
                    type='text'
                    size='small'
                    className={`ml-1 ${isSaved ? 'text-red-500' : 'text-gray-400'}`}
                    icon={isSaved ? <HeartFilled /> : <HeartOutlined />}
                    onClick={(event) => {
                      event.stopPropagation()
                      toggleSaveName(item.name)
                    }}
                  />
                </Tag>
              )
            })}
            {nameHistory.length === 0 && (
              <div className='text-gray-400 w-full text-center py-2'>暂无历史记录</div>
            )}
          </div>
        </Card>

        {/* 名字寓意说明 */}
        <Card title='名字寓意分类' size='small'>
          <Space wrap>
            {nameCategories.map((category) => (
              <Tag key={category.name} color='purple'>
                {category.name}：{category.description}
              </Tag>
            ))}
          </Space>
        </Card>
      </div>

      {/* 右侧收藏区 */}
      <div className='w-[340px] shrink-0 overflow-auto'>
        <Card
          title={
            <span>
              <StarFilled className='text-yellow-500 mr-2' />
              我的收藏 ({savedNames.length})
            </span>
          }
          size='small'
          extra={
            savedNames.length > 0 && (
              <Popconfirm title='清空全部收藏？' onConfirm={clearSavedNames} okText='清空' cancelText='取消'>
                <Button type='text' size='small' danger>
                  清空
                </Button>
              </Popconfirm>
            )
          }
        >
          {savedNames.length === 0 ? (
            <div className='text-center text-gray-400 py-8'>暂无收藏的名字</div>
          ) : (
            <List
              size='small'
              dataSource={savedNames}
              renderItem={(item) => (
                <List.Item
                  actions={[
                    <Button
                      key='copy'
                      type='text'
                      size='small'
                      icon={<CopyOutlined />}
                      onClick={() => copyToClipboard(item.name)}
                    />,
                    <Button
                      key='send'
                      type='text'
                      size='small'
                      icon={<SendOutlined />}
                      onClick={() => sendToEditor(item.name)}
                    />,
                    <Button
                      key='delete'
                      type='text'
                      size='small'
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => deleteSavedName(item.name)}
                    />
                  ]}
                >
                  <List.Item.Meta
                    title={<span className='text-lg'>{item.name}</span>}
                    description={getGenderTag(item.gender)}
                  />
                </List.Item>
              )}
            />
          )}
        </Card>
      </div>
    </div>
  )
}

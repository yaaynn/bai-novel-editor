import { JSX, useEffect, useState, useMemo } from 'react'
import { Button, Card, Col, Input, List, Radio, Row, Space, Tag, message } from 'antd'
import { CopyOutlined, DeleteOutlined, HeartFilled, HeartOutlined, ReloadOutlined, SendOutlined, StarFilled, SyncOutlined } from '@ant-design/icons'
import { useCore } from '../../providers/CoreProvider'
import { LocalStorageKeys } from '../../utils/LocalStorageKeys'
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

// 性别类型
type GenderType = 'male' | 'female' | 'common'

// 名字数量
type NameCount = 2 | 3 | 4

// 收藏的名字
interface SavedName {
  name: string
  gender: GenderType
  timestamp: number
}

// 生成的名字记录
interface GeneratedName {
  name: string
  gender: GenderType
}

export const CreateNameTools = (): JSX.Element => {
  const { core } = useCore()

  // 性别选择
  const [gender, setGender] = useState<GenderType>('common')
  // 名字字数
  const [nameCount, setNameCount] = useState<NameCount>(2)
  // 当前生成的名字
  const [currentName, setCurrentName] = useState<GeneratedName | null>(null)
  // 生成的名字历史
  const [nameHistory, setNameHistory] = useState<GeneratedName[]>([])
  // 收藏的名字
  const [savedNames, setSavedNames] = useState<SavedName[]>([])
  // 姓氏筛选
  const [surnameFilter, setSurnameFilter] = useState<string>('')
  // 名字前缀筛选
  const [prefixFilter, setPrefixFilter] = useState<string>('')

  // 读取本地存储的收藏
  useEffect(() => {
    try {
      const saved = localStorage.getItem(LocalStorageKeys.CREATE_NAME_SAVED)
      if (saved) {
        setSavedNames(JSON.parse(saved))
      }
    } catch (e) {
      console.error('读取收藏失败:', e)
    }
  }, [])

  // 保存到本地存储
  const saveToLocal = (names: SavedName[]): void => {
    localStorage.setItem(LocalStorageKeys.CREATE_NAME_SAVED, JSON.stringify(names))
  }

  // 随机选择数组中的一个元素
  const randomPick = <T,>(arr: T[]): T => {
    return arr[Math.floor(Math.random() * arr.length)]
  }

  // 根据条件过滤姓氏
  const filteredSurnames = useMemo(() => {
    if (!surnameFilter.trim()) return chineseSurname
    return chineseSurname.filter(s => s.includes(surnameFilter))
  }, [surnameFilter])

  // 根据性别和字数生成名字
  const generateName = (): void => {
    let surnames = filteredSurnames
    let namePart: string[] = []

    // 如果姓氏筛选后为空，则使用全部姓氏
    if (surnames.length === 0) {
      surnames = chineseSurname
    }

    const surname = randomPick(surnames)

    switch (gender) {
      case 'male':
        if (nameCount === 2) {
          // 优先使用预设的男性双字名
          if (Math.random() > 0.5 && maleDoubleNames.length > 0) {
            const fullName = randomPick(maleDoubleNames)
            setCurrentName({ name: surname + fullName.slice(1), gender })
            addToHistory(surname + fullName.slice(1))
            return
          }
          namePart = maleSingleNames
        } else {
          namePart = maleSingleNames
        }
        break
      case 'female':
        if (nameCount === 2) {
          if (Math.random() > 0.5 && femaleDoubleNames.length > 0) {
            const fullName = randomPick(femaleDoubleNames)
            setCurrentName({ name: surname + fullName.slice(1), gender })
            addToHistory(surname + fullName.slice(1))
            return
          }
          namePart = femaleSingleNames
        } else {
          namePart = femaleSingleNames
        }
        break
      default:
        if (nameCount === 2) {
          if (Math.random() > 0.3 && commonDoubleNames.length > 0) {
            const fullName = randomPick(commonDoubleNames)
            setCurrentName({ name: surname + fullName.slice(1), gender })
            addToHistory(surname + fullName.slice(1))
            return
          }
          namePart = commonSingleNames
        } else {
          namePart = commonSingleNames
        }
    }

    // 生成名字部分
    let name = ''
    for (let i = 0; i < nameCount - 1; i++) {
      name += randomPick(namePart)
    }

    // 应用前缀筛选
    if (prefixFilter.trim() && nameCount > 1) {
      const firstChar = prefixFilter[0]
      if (firstChar) {
        name = firstChar + name.slice(1)
      }
    }

    const fullName = surname + name
    setCurrentName({ name: fullName, gender })
    addToHistory(fullName)
  }

  // 添加到历史记录
  const addToHistory = (name: string): void => {
    const newEntry: GeneratedName = { name, gender }
    setNameHistory(prev => {
      const updated = [newEntry, ...prev.filter(n => n.name !== name)]
      return updated.slice(0, 20) // 保留最近20条
    })
  }

  // 收藏名字
  const toggleSaveName = (name: string): void => {
    const exists = savedNames.find(n => n.name === name)
    if (exists) {
      const updated = savedNames.filter(n => n.name !== name)
      setSavedNames(updated)
      saveToLocal(updated)
      message.success('已取消收藏')
    } else {
      const updated = [...savedNames, { name, gender, timestamp: Date.now() }]
      setSavedNames(updated)
      saveToLocal(updated)
      message.success('已收藏')
    }
  }

  // 删除收藏
  const deleteSavedName = (name: string): void => {
    const updated = savedNames.filter(n => n.name !== name)
    setSavedNames(updated)
    saveToLocal(updated)
    message.success('已删除')
  }

  // 复制到剪贴板
  const copyToClipboard = (text: string): void => {
    navigator.clipboard.writeText(text).then(() => {
      message.success('已复制到剪贴板')
    }).catch(() => {
      message.error('复制失败')
    })
  }

  // 发送到编辑器
  const sendToEditor = (text: string): void => {
    core.bus.emit('editor-activate:append', text)
    message.success('已发送到编辑器')
  }

  // 批量生成
  const generateBatch = (count: number): void => {
    for (let i = 0; i < count; i++) {
      generateName()
    }
  }

  // 获取性别标签颜色
  const getGenderTag = (g: GenderType) => {
    switch (g) {
      case 'male': return <Tag color='blue'>男</Tag>
      case 'female': return <Tag color='pink'>女</Tag>
      default: return <Tag color='green'>通用</Tag>
    }
  }

  return (
    <div className='h-full flex flex-col p-4 overflow-hidden'>
      {/* 主功能区 */}
      <Row gutter={16} className='mb-4'>
        {/* 生成区域 */}
        <Col span={12}>
          <Card title='起名生成器' className='h-full'>
            {/* 筛选条件 */}
            <Space direction='vertical' className='w-full mb-4'>
              <div>
                <span className='text-gray-600 mr-2'>性别:</span>
                <Radio.Group value={gender} onChange={e => setGender(e.target.value)}>
                  <Radio.Button value='common'>通用</Radio.Button>
                  <Radio.Button value='male'>男</Radio.Button>
                  <Radio.Button value='female'>女</Radio.Button>
                </Radio.Group>
              </div>
              <div>
                <span className='text-gray-600 mr-2'>名字字数:</span>
                <Radio.Group value={nameCount} onChange={e => setNameCount(e.target.value)}>
                  <Radio.Button value={2}>2字</Radio.Button>
                  <Radio.Button value={3}>3字</Radio.Button>
                  <Radio.Button value={4}>4字</Radio.Button>
                </Radio.Group>
              </div>
              <Row gutter={8}>
                <Col span={12}>
                  <Input
                    placeholder='姓氏筛选（如：张）'
                    value={surnameFilter}
                    onChange={e => setSurnameFilter(e.target.value)}
                    allowClear
                  />
                </Col>
                <Col span={12}>
                  <Input
                    placeholder='名字前缀（如：欣）'
                    value={prefixFilter}
                    onChange={e => setPrefixFilter(e.target.value)}
                    allowClear
                  />
                </Col>
              </Row>
            </Space>

            {/* 当前生成的名字 */}
            <div className='text-center py-6 bg-gray-50 rounded-lg mb-4'>
              {currentName ? (
                <div>
                  <div className='text-4xl font-bold text-gray-800 mb-2'>
                    {currentName.name}
                  </div>
                  <div className='flex justify-center gap-2'>
                    {getGenderTag(currentName.gender)}
                    <Tag color='gold'>{currentName.name.length}字</Tag>
                  </div>
                </div>
              ) : (
                <div className='text-gray-400 text-lg'>
                  点击下方按钮生成名字
                </div>
              )}
            </div>

            {/* 操作按钮 */}
            <Space className='w-full justify-center'>
              <Button
                type='primary'
                icon={<SyncOutlined spin={false} />}
                onClick={generateName}
                size='large'
              >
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
                type={savedNames.find(n => n.name === currentName?.name) ? 'primary' : 'default'}
                danger={!!savedNames.find(n => n.name === currentName?.name)}
                icon={savedNames.find(n => n.name === currentName?.name) ? <HeartFilled /> : <HeartOutlined />}
                onClick={() => currentName && toggleSaveName(currentName.name)}
                disabled={!currentName}
              >
                {savedNames.find(n => n.name === currentName?.name) ? '已收藏' : '收藏'}
              </Button>
            </Space>

            {/* 批量生成 */}
            <div className='mt-4 pt-4 border-t border-gray-200'>
              <span className='text-gray-600 mr-2'>批量生成:</span>
              <Button onClick={() => generateBatch(5)} size='small'>5个</Button>
              <Button onClick={() => generateBatch(10)} size='small' className='ml-2'>10个</Button>
              <Button onClick={() => generateBatch(20)} size='small' className='ml-2'>20个</Button>
            </div>
          </Card>
        </Col>

        {/* 收藏列表 */}
        <Col span={12}>
          <Card
            title={
              <span>
                <StarFilled className='text-yellow-500 mr-2' />
                我的收藏 ({savedNames.length})
              </span>
            }
            className='h-full'
            bodyStyle={{ maxHeight: 'calc(100% - 60px)', overflow: 'auto' }}
          >
            {savedNames.length === 0 ? (
              <div className='text-center text-gray-400 py-8'>
                暂无收藏的名字
              </div>
            ) : (
              <List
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
        </Col>
      </Row>

      {/* 历史记录 */}
      <Card
        title={
          <span>
            <ReloadOutlined className='text-blue-500 mr-2' />
            最近生成 ({nameHistory.length})
          </span>
        }
        className='flex-1 overflow-hidden'
        bodyStyle={{ maxHeight: 'calc(100% - 60px)', overflow: 'auto' }}
      >
        <div className='flex flex-wrap gap-2'>
          {nameHistory.map((item, index) => {
            const isSaved = savedNames.some(n => n.name === item.name)
            return (
              <Tag
                key={`${item.name}-${index}`}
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
                  onClick={(e) => {
                    e.stopPropagation()
                    toggleSaveName(item.name)
                  }}
                />
              </Tag>
            )
          })}
          {nameHistory.length === 0 && (
            <div className='text-gray-400 w-full text-center py-4'>
              暂无历史记录
            </div>
          )}
        </div>
      </Card>

      {/* 名字寓意说明 */}
      <Card title='名字寓意分类' size='small' className='mt-4'>
        <Space wrap>
          {nameCategories.map(cat => (
            <Tag key={cat.name} color='purple'>
              {cat.name}：{cat.description}
            </Tag>
          ))}
        </Space>
      </Card>
    </div>
  )
}

import { JSX, useEffect, useMemo, useState } from 'react'
import { Button, Empty, Input, Modal, Select, Spin } from 'antd'
import {
  CameraOutlined,
  DeleteOutlined,
  ExclamationCircleOutlined,
  PlusOutlined,
  RobotOutlined,
  SearchOutlined,
  TagsOutlined,
  TeamOutlined,
  ThunderboltOutlined,
  ToolOutlined,
  UserOutlined
} from '@ant-design/icons'
import { useLore } from '../providers/LoreProvider'
import { buildLoreSearchText, matchesLoreQuery } from '../utils/loreSearch'
import { checkLoreConflicts } from '../utils/loreConflicts'
import { LoreCompleteModal } from './LoreCompleteModal'
import {
  createLoreEntity,
  generateLoreTypeKey,
  type LoreEntity,
  type LoreIconKey,
  type LoreType
} from '../../../utils/lore'

/** 打开设定库的请求：type 为空表示全部，nonce 用于重复点击时重新定位 */
export interface LoreOpenRequest {
  type?: string
  nonce: number
}

interface LoreLibraryProps {
  request: LoreOpenRequest
}

/** 类型图标映射：共享数据里只存图标标识，渲染层再映射为具体组件 */
const TYPE_ICONS: Record<LoreIconKey, JSX.Element> = {
  user: <UserOutlined />,
  camera: <CameraOutlined />,
  tool: <ToolOutlined />,
  thunderbolt: <ThunderboltOutlined />,
  team: <TeamOutlined />,
  tag: <TagsOutlined />
}

/** 设定库：工作区共享的设定数据管理界面 */
export const LoreLibrary = ({ request }: LoreLibraryProps): JSX.Element => {
  const { lore, loading, saving, lastSavedAt, updateLore, flushSave } = useLore()

  // 当前筛选的类型（'all' 表示全部）
  const [activeType, setActiveType] = useState<string>(request.type ?? 'all')
  // 搜索关键词（名称/别名/拼音/首字母）
  const [query, setQuery] = useState('')
  // 当前选中的条目
  const [selectedId, setSelectedId] = useState<string | null>(null)
  // 新建类型弹窗
  const [typeModalOpen, setTypeModalOpen] = useState(false)
  const [newTypeLabel, setNewTypeLabel] = useState('')
  const [newTypeColor, setNewTypeColor] = useState('#1890ff')
  // AI 补全弹窗的目标条目 ID（null 表示关闭）
  const [completeTargetId, setCompleteTargetId] = useState<string | null>(null)

  // 外部（菜单/资源管理器）再次定位到某个类型时同步筛选
  useEffect(() => {
    setActiveType(request.type ?? 'all')
    setQuery('')
  }, [request.nonce, request.type])

  // 为每个条目计算一次搜索文本，避免输入时重复转换拼音
  const searchTextMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const entity of lore.entities) {
      map.set(entity.id, buildLoreSearchText(entity))
    }
    return map
  }, [lore.entities])

  // 各类型条目数量，用于左侧分类显示
  const typeCountMap = useMemo(() => {
    const map = new Map<string, number>()
    for (const entity of lore.entities) {
      map.set(entity.type, (map.get(entity.type) ?? 0) + 1)
    }
    return map
  }, [lore.entities])

  // 当前列表：按类型筛选 + 搜索，最近更新的排在前面
  const visibleEntities = useMemo(() => {
    return lore.entities
      .filter((entity) => activeType === 'all' || entity.type === activeType)
      .filter((entity) =>
        matchesLoreQuery(entity, searchTextMap.get(entity.id) ?? '', query)
      )
      .slice()
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }, [lore.entities, activeType, query, searchTextMap])

  // 选中项失效（删除/切换类型）时自动选中列表第一项
  useEffect(() => {
    if (selectedId && visibleEntities.some((entity) => entity.id === selectedId)) return
    setSelectedId(visibleEntities[0]?.id ?? null)
  }, [visibleEntities, selectedId])

  const selectedEntity = useMemo(
    () => lore.entities.find((entity) => entity.id === selectedId) ?? null,
    [lore.entities, selectedId]
  )

  // 当前条目的名称/别名与其它设定的冲突提示（不阻止保存，便于临时重名）
  const entityConflicts = useMemo(() => {
    if (!selectedEntity) return []
    const others = lore.entities.filter((entity) => entity.id !== selectedEntity.id)
    return checkLoreConflicts([selectedEntity], others)[0] ?? []
  }, [selectedEntity, lore.entities])

  // AI 补全目标：按 ID 从最新数据中取，避免弹窗持有过期条目
  const completeTarget = completeTargetId
    ? lore.entities.find((entity) => entity.id === completeTargetId) ?? null
    : null

  /** 获取类型定义，找不到时返回兜底类型 */
  const getType = (typeKey: string): LoreType => {
    return (
      lore.types.find((type) => type.key === typeKey) ?? {
        key: typeKey,
        label: typeKey,
        color: '#8c8c8c',
        iconKey: 'tag',
        fields: []
      }
    )
  }

  /** 更新单个条目 */
  const updateEntity = (id: string, patch: Partial<LoreEntity>): void => {
    updateLore((prev) => ({
      ...prev,
      entities: prev.entities.map((entity) =>
        entity.id === id ? { ...entity, ...patch, updatedAt: Date.now() } : entity
      )
    }))
  }

  /** 更新条目的某个字段值 */
  const updateEntityField = (entity: LoreEntity, fieldKey: string, value: string): void => {
    updateEntity(entity.id, {
      fields: entity.fields.map((field) =>
        field.key === fieldKey ? { ...field, value } : field
      )
    })
  }

  /** 新建条目：当前筛选为“全部”时默认使用第一个类型 */
  const handleCreateEntity = (): void => {
    const typeKey = activeType === 'all' ? lore.types[0]?.key : activeType
    const type = lore.types.find((item) => item.key === typeKey) ?? lore.types[0]
    if (!type) return

    const entity = createLoreEntity(type)
    updateLore((prev) => ({ ...prev, entities: [entity, ...prev.entities] }))
    setQuery('')
    setSelectedId(entity.id)
  }

  /** 删除条目 */
  const handleDeleteEntity = (entity: LoreEntity): void => {
    Modal.confirm({
      title: '删除设定',
      content: `确定删除「${entity.name || '未命名'}」吗？此操作不可撤销。`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: () => {
        // 先确定删除后要选中的下一条，避免界面闪烁
        const nextEntity = visibleEntities.find((item) => item.id !== entity.id) ?? null
        updateLore((prev) => ({
          ...prev,
          entities: prev.entities.filter((item) => item.id !== entity.id)
        }))
        setSelectedId(nextEntity?.id ?? null)
      }
    })
  }

  /** 修改条目类型时补齐新类型的模板字段，保留已有字段值 */
  const handleChangeEntityType = (entity: LoreEntity, typeKey: string): void => {
    const type = getType(typeKey)
    const existingKeys = new Set(entity.fields.map((field) => field.key))
    const mergedFields = [
      ...entity.fields,
      ...type.fields
        .filter((field) => !existingKeys.has(field.key))
        .map((field) => ({ key: field.key, label: field.label, value: '' }))
    ]
    updateEntity(entity.id, { type: typeKey, fields: mergedFields })
  }

  /** 新增自定义字段 */
  const handleAddCustomField = (entity: LoreEntity): void => {
    updateEntity(entity.id, {
      fields: [
        ...entity.fields,
        {
          key: `custom_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          label: '自定义字段',
          value: ''
        }
      ]
    })
  }

  /** 删除字段 */
  const handleRemoveField = (entity: LoreEntity, fieldKey: string): void => {
    updateEntity(entity.id, {
      fields: entity.fields.filter((field) => field.key !== fieldKey)
    })
  }

  /** 创建自定义类型 */
  const handleCreateType = (): void => {
    const label = newTypeLabel.trim()
    if (!label) return
    const type: LoreType = {
      key: generateLoreTypeKey(),
      label,
      color: newTypeColor,
      iconKey: 'tag',
      fields: []
    }
    updateLore((prev) => ({ ...prev, types: [...prev.types, type] }))
    setActiveType(type.key)
    setSelectedId(null)
    setTypeModalOpen(false)
    setNewTypeLabel('')
    setNewTypeColor('#1890ff')
  }

  const saveStatusText = saving
    ? '保存中…'
    : lastSavedAt
      ? `已自动保存 ${new Date(lastSavedAt).toLocaleTimeString()}`
      : '修改后自动保存'

  if (loading) {
    return (
      <div className='h-full flex flex-col items-center justify-center gap-3'>
        <Spin size='large' />
        <div className='text-sm text-gray-500'>正在加载设定库…</div>
      </div>
    )
  }

  return (
    <div className='h-full flex flex-col bg-white'>
      {/* 顶部状态栏 */}
      <div className='px-4 py-2 border-b border-gray-200 flex items-center justify-between shrink-0'>
        <div className='font-medium text-gray-800'>设定库</div>
        <div className='flex items-center gap-3'>
          <span className='text-xs text-gray-400'>{saveStatusText}</span>
          <Button size='small' onClick={() => void flushSave()} disabled={saving}>
            立即保存
          </Button>
        </div>
      </div>

      <div className='flex-1 min-h-0 flex'>
        {/* 左侧：类型筛选与新建 */}
        <div className='w-40 border-r border-gray-200 flex flex-col shrink-0'>
          <div className='p-2'>
            <Button type='primary' block icon={<PlusOutlined />} onClick={handleCreateEntity}>
              新建条目
            </Button>
          </div>
          <div className='flex-1 overflow-auto px-2 pb-2'>
            <button
              type='button'
              className={`w-full flex items-center justify-between px-2 py-1.5 mb-1 rounded text-sm ${
                activeType === 'all' ? 'bg-blue-50 text-blue-600' : 'hover:bg-gray-50'
              }`}
              onClick={() => setActiveType('all')}
            >
              <span>全部</span>
              <span className='text-xs text-gray-400'>{lore.entities.length}</span>
            </button>
            {lore.types.map((type) => (
              <button
                key={type.key}
                type='button'
                className={`w-full flex items-center justify-between px-2 py-1.5 mb-1 rounded text-sm ${
                  activeType === type.key ? 'bg-blue-50 text-blue-600' : 'hover:bg-gray-50'
                }`}
                onClick={() => setActiveType(type.key)}
              >
                <span className='flex items-center gap-1.5 truncate'>
                  <span
                    className='inline-block w-2 h-2 rounded-full shrink-0'
                    style={{ backgroundColor: type.color }}
                  />
                  {TYPE_ICONS[type.iconKey] ?? TYPE_ICONS.tag}
                  <span className='truncate'>{type.label}</span>
                </span>
                <span className='text-xs text-gray-400'>{typeCountMap.get(type.key) ?? 0}</span>
              </button>
            ))}
          </div>
          <div className='p-2 border-t border-gray-200'>
            <Button block type='dashed' onClick={() => setTypeModalOpen(true)}>
              新建类型
            </Button>
          </div>
        </div>

        {/* 中间：搜索与条目列表 */}
        <div className='w-72 border-r border-gray-200 flex flex-col shrink-0'>
          <div className='p-2 border-b border-gray-200'>
            <Input
              allowClear
              prefix={<SearchOutlined className='text-gray-400' />}
              placeholder='名称 / 别名 / 拼音 / 首字母'
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <div className='flex-1 overflow-auto'>
            {visibleEntities.length === 0 ? (
              <div className='h-full flex items-center justify-center p-4'>
                <Empty description={query ? '没有匹配的设定' : '还没有设定'} />
              </div>
            ) : (
              visibleEntities.map((entity) => {
                const type = getType(entity.type)
                return (
                  <button
                    key={entity.id}
                    type='button'
                    className={`w-full text-left px-3 py-2 border-b border-gray-100 ${
                      entity.id === selectedId ? 'bg-blue-50' : 'hover:bg-gray-50'
                    }`}
                    onClick={() => setSelectedId(entity.id)}
                  >
                    <div className='flex items-center gap-1.5'>
                      <span
                        className='inline-block w-2 h-2 rounded-full shrink-0'
                        style={{ backgroundColor: entity.color || type.color }}
                      />
                      <span className='text-sm font-medium truncate'>
                        {entity.name || '未命名'}
                      </span>
                      <span className='ml-auto text-xs text-gray-400 shrink-0'>
                        {type.label}
                      </span>
                    </div>
                    <div className='mt-0.5 text-xs text-gray-400 truncate'>
                      {entity.summary || entity.aliases.join(' / ') || '暂无简介'}
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* 右侧：条目详情 */}
        <div className='flex-1 min-w-0 overflow-auto'>
          {!selectedEntity ? (
            <div className='h-full flex items-center justify-center'>
              <Empty description='选择或新建一个设定' />
            </div>
          ) : (
            <div className='p-4 space-y-4'>
              {/* 基础信息 */}
              <div className='flex items-start gap-3'>
                <Input
                  size='large'
                  placeholder='名称'
                  value={selectedEntity.name}
                  onChange={(event) =>
                    updateEntity(selectedEntity.id, { name: event.target.value })
                  }
                />
                <Select
                  size='large'
                  className='w-32 shrink-0'
                  value={selectedEntity.type}
                  onChange={(value) => handleChangeEntityType(selectedEntity, value)}
                  options={lore.types.map((type) => ({
                    value: type.key,
                    label: type.label
                  }))}
                />
                <Button
                  size='large'
                  icon={<RobotOutlined />}
                  onClick={() => setCompleteTargetId(selectedEntity.id)}
                >
                  AI 补全
                </Button>
                <Button
                  danger
                  size='large'
                  icon={<DeleteOutlined />}
                  onClick={() => handleDeleteEntity(selectedEntity)}
                >
                  删除
                </Button>
              </div>

              {/* 名称/别名冲突提示：仅提醒，不阻止保存 */}
              {entityConflicts.length > 0 && (
                <div className='rounded-md border border-orange-200 bg-orange-50 px-3 py-2 space-y-1'>
                  {entityConflicts.map((conflict) => (
                    <div
                      key={conflict.message}
                      className='flex items-start gap-1 text-xs text-orange-600'
                    >
                      <ExclamationCircleOutlined className='mt-0.5 shrink-0' />
                      <span>{conflict.message}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className='grid grid-cols-2 gap-3'>
                <div>
                  <div className='text-xs text-gray-500 mb-1'>别名 / 称号</div>
                  <Select
                    mode='tags'
                    className='w-full'
                    placeholder='输入后回车添加'
                    tokenSeparators={[',', '，']}
                    value={selectedEntity.aliases}
                    onChange={(values) =>
                      updateEntity(selectedEntity.id, { aliases: values })
                    }
                  />
                </div>
                <div>
                  <div className='text-xs text-gray-500 mb-1'>一句话简介（悬停显示）</div>
                  <Input
                    placeholder='例如：青云宗大弟子，剑法出众'
                    value={selectedEntity.summary}
                    onChange={(event) =>
                      updateEntity(selectedEntity.id, { summary: event.target.value })
                    }
                  />
                </div>
              </div>

              <div className='grid grid-cols-2 gap-3'>
                <div>
                  <div className='text-xs text-gray-500 mb-1'>头像 / 图片路径</div>
                  <Input
                    placeholder='可选，例如 images/hero.png'
                    value={selectedEntity.avatar ?? ''}
                    onChange={(event) =>
                      updateEntity(selectedEntity.id, {
                        avatar: event.target.value || undefined
                      })
                    }
                  />
                </div>
                <div>
                  <div className='text-xs text-gray-500 mb-1'>高亮颜色</div>
                  <div className='flex items-center gap-2'>
                    <input
                      type='color'
                      className='w-9 h-8 p-0 border border-gray-300 rounded cursor-pointer'
                      value={selectedEntity.color || getType(selectedEntity.type).color}
                      onChange={(event) =>
                        updateEntity(selectedEntity.id, { color: event.target.value })
                      }
                    />
                    <Input
                      value={selectedEntity.color ?? ''}
                      placeholder={`默认：${getType(selectedEntity.type).color}`}
                      onChange={(event) =>
                        updateEntity(selectedEntity.id, {
                          color: event.target.value || undefined
                        })
                      }
                    />
                    {selectedEntity.color && (
                      <Button
                        size='small'
                        onClick={() => updateEntity(selectedEntity.id, { color: undefined })}
                      >
                        恢复默认
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              {/* 类型字段 */}
              <div>
                <div className='flex items-center justify-between mb-2'>
                  <div className='text-sm font-medium text-gray-700'>设定字段</div>
                  <Button
                    size='small'
                    type='dashed'
                    icon={<PlusOutlined />}
                    onClick={() => handleAddCustomField(selectedEntity)}
                  >
                    添加字段
                  </Button>
                </div>
                <div className='space-y-2'>
                  {selectedEntity.fields.map((field) => (
                    <div key={field.key} className='flex items-center gap-2'>
                      <Input
                        className='w-32 shrink-0'
                        value={field.label}
                        onChange={(event) => {
                          const label = event.target.value
                          updateEntity(selectedEntity.id, {
                            fields: selectedEntity.fields.map((item) =>
                              item.key === field.key ? { ...item, label } : item
                            )
                          })
                        }}
                      />
                      <Input
                        value={field.value}
                        onChange={(event) =>
                          updateEntityField(selectedEntity, field.key, event.target.value)
                        }
                      />
                      <Button
                        type='text'
                        danger
                        icon={<DeleteOutlined />}
                        onClick={() => handleRemoveField(selectedEntity, field.key)}
                      />
                    </div>
                  ))}
                  {selectedEntity.fields.length === 0 && (
                    <div className='text-xs text-gray-400'>该类型还没有字段，可点击“添加字段”</div>
                  )}
                </div>
              </div>

              {/* 详情 */}
              <div>
                <div className='text-sm font-medium text-gray-700 mb-2'>详情（Markdown）</div>
                <Input.TextArea
                  rows={8}
                  placeholder='详细描述、背景故事、外貌、能力等'
                  value={selectedEntity.description}
                  onChange={(event) =>
                    updateEntity(selectedEntity.id, { description: event.target.value })
                  }
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* AI 补全弹窗：仅在需要时挂载 */}
      {completeTarget && (
        <LoreCompleteModal
          entity={completeTarget}
          type={getType(completeTarget.type)}
          onClose={() => setCompleteTargetId(null)}
        />
      )}

      {/* 新建类型弹窗 */}
      {typeModalOpen && (
        <Modal
          open
          title='新建设定类型'
          okText='创建'
          cancelText='取消'
          onOk={handleCreateType}
          onCancel={() => setTypeModalOpen(false)}
        >
          <div className='space-y-3 py-2'>
            <div>
              <div className='text-xs text-gray-500 mb-1'>类型名称</div>
              <Input
                placeholder='例如：丹药、功法、组织'
                value={newTypeLabel}
                onChange={(event) => setNewTypeLabel(event.target.value)}
              />
            </div>
            <div>
              <div className='text-xs text-gray-500 mb-1'>默认颜色</div>
              <div className='flex items-center gap-2'>
                <input
                  type='color'
                  className='w-9 h-8 p-0 border border-gray-300 rounded cursor-pointer'
                  value={newTypeColor}
                  onChange={(event) => setNewTypeColor(event.target.value)}
                />
                <Input
                  value={newTypeColor}
                  onChange={(event) => setNewTypeColor(event.target.value)}
                />
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

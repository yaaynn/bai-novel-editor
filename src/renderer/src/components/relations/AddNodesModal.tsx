import { useEffect, useMemo, useState, type JSX } from 'react'
import { Button, Checkbox, Empty, Input, Modal, Select } from 'antd'
import { SearchOutlined } from '@ant-design/icons'
import type { LoreEntity, LoreType } from '../../../../utils/lore'

interface AddNodesModalProps {
  open: boolean
  /** 工作区全部设定条目 */
  entities: LoreEntity[]
  /** 设定类型定义 */
  types: LoreType[]
  /** 当前版本已存在的设定条目 id */
  existingEntityIds: Set<string>
  onCancel: () => void
  onConfirm: (entities: LoreEntity[]) => void
}

/**
 * 添加节点弹窗：从设定库选择条目加入当前关系图版本。
 * 已存在的条目自动隐藏，支持按类型筛选与名称/别名搜索。
 */
export const AddNodesModal = (props: AddNodesModalProps): JSX.Element => {
  const { open, entities, types, existingEntityIds, onCancel, onConfirm } = props
  const [query, setQuery] = useState('')
  const [activeType, setActiveType] = useState<string | undefined>()
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  // 每次打开时重置筛选与勾选状态
  useEffect(() => {
    if (!open) return
    setQuery('')
    setActiveType(undefined)
    setSelectedIds(new Set())
  }, [open])

  // 可添加的条目：排除当前版本已有节点，再按类型与关键词过滤
  const available = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return entities.filter((entity) => {
      if (existingEntityIds.has(entity.id)) return false
      if (activeType && entity.type !== activeType) return false
      if (!keyword) return true
      return [entity.name, ...entity.aliases]
        .join(' ')
        .toLowerCase()
        .includes(keyword)
    })
  }, [entities, existingEntityIds, activeType, query])

  // 按类型分组：保持设定库类型顺序
  const groups = useMemo(() => {
    const list: { type: LoreType; items: LoreEntity[] }[] = []
    for (const type of types) {
      const items = available.filter((entity) => entity.type === type.key)
      if (items.length > 0) list.push({ type, items })
    }
    // 没有匹配到已知类型的条目（例如类型已被删除）放在最后
    const unknown = available.filter((entity) => !types.some((type) => type.key === entity.type))
    if (unknown.length > 0) {
      list.push({
        type: { key: '__unknown__', label: '其他', color: '#94a3b8', iconKey: 'tag', fields: [] },
        items: unknown
      })
    }
    return list
  }, [available, types])

  /** 切换单个条目的勾选状态 */
  const toggleEntity = (id: string, checked: boolean): void => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const handleConfirm = (): void => {
    const selected = entities.filter((entity) => selectedIds.has(entity.id))
    if (selected.length === 0) return
    onConfirm(selected)
  }

  return (
    <Modal
      open={open}
      title='添加节点'
      width={720}
      onCancel={onCancel}
      footer={
        <div className='flex items-center justify-between'>
          <span className='text-xs text-gray-400'>已选择 {selectedIds.size} 个条目</span>
          <div className='flex gap-2'>
            <Button onClick={onCancel}>取消</Button>
            <Button type='primary' disabled={selectedIds.size === 0} onClick={handleConfirm}>
              添加
            </Button>
          </div>
        </div>
      }
    >
      {/* 筛选区：类型 + 搜索 */}
      <div className='mb-3 flex items-center gap-2'>
        <Select
          allowClear
          placeholder='全部类型'
          className='w-40'
          value={activeType}
          onChange={(value) => setActiveType(value)}
          options={types.map((type) => ({ value: type.key, label: type.label }))}
        />
        <Input
          allowClear
          prefix={<SearchOutlined className='text-gray-400' />}
          placeholder='搜索名称或别名'
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      <div className='max-h-[55vh] overflow-auto pr-1'>
        {groups.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              entities.length === 0
                ? '设定库还没有条目，请先在设定库中创建人物、场景或装备'
                : '没有可添加的条目'
            }
          />
        ) : (
          groups.map((group) => (
            <div key={group.type.key} className='mb-4'>
              <div className='mb-2 flex items-center gap-2 text-xs font-medium text-gray-500'>
                <span
                  className='inline-block h-2 w-2 rounded-full'
                  style={{ backgroundColor: group.type.color }}
                />
                {group.type.label}
                <span className='text-gray-300'>({group.items.length})</span>
              </div>
              <div className='grid grid-cols-2 gap-x-4 gap-y-1.5'>
                {group.items.map((entity) => (
                  <Checkbox
                    key={entity.id}
                    checked={selectedIds.has(entity.id)}
                    onChange={(event) => toggleEntity(entity.id, event.target.checked)}
                  >
                    <span className='text-sm text-gray-700'>{entity.name}</span>
                    {entity.aliases.length > 0 && (
                      <span className='ml-1 truncate text-xs text-gray-400'>
                        {entity.aliases.slice(0, 2).join('、')}
                      </span>
                    )}
                  </Checkbox>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </Modal>
  )
}

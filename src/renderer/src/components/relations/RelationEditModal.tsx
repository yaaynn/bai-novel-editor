import { useEffect, useState, type JSX } from 'react'
import { Button, Input, Modal, Select, message } from 'antd'
import type { RelationDirection, RelationEdge } from '../../../../utils/relations'

interface RelationEditModalProps {
  open: boolean
  /** 正在编辑的连线；null 表示没有选中 */
  edge: RelationEdge | null
  /** 起点与终点名称，仅用于展示 */
  sourceName: string
  targetName: string
  onCancel: () => void
  onSave: (patch: Pick<RelationEdge, 'label' | 'description' | 'direction'>) => void
  onDelete: () => void
}

/** 方向选项文案 */
const DIRECTION_OPTIONS: { value: RelationDirection; label: string }[] = [
  { value: 'forward', label: '单向：起点 → 终点' },
  { value: 'backward', label: '反向：终点 → 起点' },
  { value: 'both', label: '双向：两端箭头' }
]

/**
 * 关系编辑弹窗：修改关系名称、方向与描述，或删除当前连线。
 */
export const RelationEditModal = (props: RelationEditModalProps): JSX.Element => {
  const { open, edge, sourceName, targetName, onCancel, onSave, onDelete } = props
  const [label, setLabel] = useState('')
  const [description, setDescription] = useState('')
  const [direction, setDirection] = useState<RelationDirection>('forward')

  // 打开或切换连线时回填当前值
  useEffect(() => {
    if (!open || !edge) return
    setLabel(edge.label)
    setDescription(edge.description)
    setDirection(edge.direction)
  }, [open, edge])

  const handleSave = (): void => {
    const value = label.trim()
    if (!value) {
      message.warning('请输入关系名称')
      return
    }
    onSave({ label: value, description: description.trim(), direction })
  }

  return (
    <Modal
      open={open}
      title='编辑关系'
      width={480}
      onCancel={onCancel}
      footer={
        <div className='flex items-center justify-between'>
          <Button danger onClick={onDelete}>
            删除关系
          </Button>
          <div className='flex gap-2'>
            <Button onClick={onCancel}>取消</Button>
            <Button type='primary' onClick={handleSave}>
              保存
            </Button>
          </div>
        </div>
      }
    >
      <div className='space-y-4'>
        <div className='rounded-md bg-gray-50 px-3 py-2 text-xs text-gray-500'>
          <span className='text-gray-700'>{sourceName}</span>
          <span className='mx-2'>→</span>
          <span className='text-gray-700'>{targetName}</span>
        </div>
        <div>
          <div className='mb-1 text-xs text-gray-500'>关系名称</div>
          <Input
            autoFocus
            maxLength={30}
            placeholder='例如：师徒、位于、持有'
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
        </div>
        <div>
          <div className='mb-1 text-xs text-gray-500'>方向</div>
          <Select
            className='w-full'
            value={direction}
            onChange={(value) => setDirection(value)}
            options={DIRECTION_OPTIONS}
          />
        </div>
        <div>
          <div className='mb-1 text-xs text-gray-500'>描述（可选）</div>
          <Input.TextArea
            rows={3}
            maxLength={200}
            showCount
            placeholder='补充这段关系的背景或说明'
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
      </div>
    </Modal>
  )
}

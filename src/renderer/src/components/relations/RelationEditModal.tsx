import { useEffect, useRef, useState, type JSX } from 'react'
import { message } from '../notifications'
import { ModalDialog } from '../ModalDialog'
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
  const labelRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) labelRef.current?.focus()
  }, [open])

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
    <ModalDialog
      open={open}
      title='编辑关系'
      width={480}
      onClose={onCancel}
      footer={
        <div className='flex w-full items-center justify-between'>
          <button type='button' className='btn btn-error btn-outline btn-sm' onClick={onDelete}>
            删除关系
          </button>
          <div className='flex gap-2'>
            <button type='button' className='btn btn-sm' onClick={onCancel}>取消</button>
            <button type='button' className='btn btn-primary btn-sm' onClick={handleSave}>
              保存
            </button>
          </div>
        </div>
      }
    >
      <div className='space-y-4'>
        <div className='rounded-md bg-base-200 px-3 py-2 text-xs text-base-content/60'>
          <span className='text-base-content/80'>{sourceName}</span>
          <span className='mx-2'>→</span>
          <span className='text-base-content/80'>{targetName}</span>
        </div>
        <label className='block'>
          <span className='mb-1 block text-xs text-base-content/60'>关系名称</span>
          <input
            ref={labelRef}
            className='input input-sm w-full'
            maxLength={30}
            placeholder='例如：师徒、位于、持有'
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
        </label>
        <label className='block'>
          <span className='mb-1 block text-xs text-base-content/60'>方向</span>
          <select
            className='select select-sm w-full'
            value={direction}
            onChange={(event) => {
              const option = DIRECTION_OPTIONS.find((item) => item.value === event.target.value)
              if (option) setDirection(option.value)
            }}
          >
            {DIRECTION_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
        <div>
          <label className='block'>
            <span className='mb-1 block text-xs text-base-content/60'>描述（可选）</span>
            <textarea
              className='textarea textarea-sm w-full'
              rows={3}
              maxLength={200}
              placeholder='补充这段关系的背景或说明'
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          <div className='text-right text-xs text-base-content/60'>{description.length} / 200</div>
        </div>
      </div>
    </ModalDialog>
  )
}

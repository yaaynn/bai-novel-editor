import { useEffect, useState, type JSX } from 'react'
import { ModalDialog } from './ModalDialog'
import { message } from './notifications'
import { useLore } from '../providers/LoreProvider'
import { createLoreEntity, type LoreEntity } from '../../../utils/lore'

interface LoreQuickCreateModalProps {
  /** 是否打开弹窗 */
  open: boolean
  /** 编辑器选中文本，用于预填名称、简介与详情 */
  initialText: string
  onClose: () => void
  /** 创建成功后的回调，便于外层做后续定位或提示 */
  onCreated?: (entity: LoreEntity) => void
}

/**
 * 从编辑器选区快速创建资料。
 * 名称取选中文本首行，简介取截断后的全文，详情保留全文，均可继续编辑。
 */
export const LoreQuickCreateModal = ({
  open,
  initialText,
  onClose,
  onCreated
}: LoreQuickCreateModalProps): JSX.Element => {
  const { lore, updateLore } = useLore()

  const [typeKey, setTypeKey] = useState('')
  const [name, setName] = useState('')
  const [summary, setSummary] = useState('')
  const [description, setDescription] = useState('')

  // 每次打开时根据选中文本重置表单，类型默认取第一个设定类型
  useEffect(() => {
    if (!open) return
    const text = initialText.trim()
    const firstLine =
      text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find(Boolean) ?? ''
    setTypeKey(lore.types[0]?.key ?? '')
    setName((firstLine || '新设定').slice(0, 40))
    setSummary(text.slice(0, 200))
    setDescription(text)
  }, [open, initialText, lore.types])

  const type = lore.types.find((item) => item.key === typeKey) ?? lore.types[0]
  // 同类型下重名会破坏设定库可读性，创建前直接提示
  const duplicate = Boolean(
    name.trim() &&
      lore.entities.some(
        (entity) => entity.type === typeKey && entity.name.trim() === name.trim()
      )
  )

  /** 校验并写入设定库；保存沿用 LoreProvider 的防抖写盘 */
  const handleCreate = (): void => {
    if (!type) {
      message.warning('请先创建资料类型')
      return
    }
    const trimmedName = name.trim()
    if (!trimmedName) {
      message.warning('请填写资料名称')
      return
    }
    if (duplicate) {
      message.warning(`已存在同名${type.label}「${trimmedName}」`)
      return
    }

    const entity = createLoreEntity(type, trimmedName)
    const next: LoreEntity = {
      ...entity,
      summary: summary.trim(),
      description: description.trim()
    }
    updateLore((prev) => ({ ...prev, entities: [next, ...prev.entities] }))
    message.success(`已创建${type.label}「${next.name}」`)
    onCreated?.(next)
    onClose()
  }

  return (
    <ModalDialog
      open={open}
      title='创建资料'
      width={520}
      onClose={onClose}
      footer={
        <div className='flex justify-end gap-2'>
          <button type='button' className='btn btn-sm' onClick={onClose}>取消</button>
          <button type='button' className='btn btn-primary btn-sm' onClick={handleCreate}>创建</button>
        </div>
      }
    >
      <div className='space-y-3 pt-1'>
        <label className='block space-y-1'>
          <span className='block text-xs text-base-content/60'>类型</span>
          <select
            className='select select-sm w-full'
            value={typeKey}
            onChange={(event) => setTypeKey(event.target.value)}
          >
            {lore.types.length === 0 && <option value=''>暂无资料类型</option>}
            {lore.types.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
          </select>
        </label>
        <div className='space-y-1'>
          <label className='block space-y-1'>
            <span className='block text-xs text-base-content/60'>名称</span>
            <input
              className='input input-sm w-full'
              value={name}
              maxLength={40}
              placeholder='资料名称'
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <div className='text-right text-xs text-base-content/60'>{name.length} / 40</div>
          {duplicate && (
            <div className='text-xs text-amber-500'>
              已存在同名{type?.label ?? '资料'}，请修改名称
            </div>
          )}
        </div>
        <div className='space-y-1'>
          <label className='block space-y-1'>
            <span className='block text-xs text-base-content/60'>简介</span>
            <textarea
              className='textarea textarea-sm w-full'
              value={summary}
              rows={2}
              maxLength={200}
              placeholder='悬停卡片展示的一句话简介'
              onChange={(event) => setSummary(event.target.value)}
            />
          </label>
          <div className='text-right text-xs text-base-content/60'>{summary.length} / 200</div>
        </div>
        <label className='block space-y-1'>
          <span className='block text-xs text-base-content/60'>详情</span>
          <textarea
            className='textarea textarea-sm w-full'
            value={description}
            rows={5}
            placeholder='Markdown 详情，可继续编辑'
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
      </div>
    </ModalDialog>
  )
}

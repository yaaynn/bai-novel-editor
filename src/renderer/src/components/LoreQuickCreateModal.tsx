import { useEffect, useState, type JSX } from 'react'
import { Input, Modal, Select, message } from 'antd'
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
    if (!type) return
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
    <Modal
      open={open}
      title='创建资料'
      okText='创建'
      cancelText='取消'
      width={520}
      destroyOnHidden
      onOk={handleCreate}
      onCancel={onClose}
    >
      <div className='space-y-3 pt-1'>
        <div className='space-y-1'>
          <div className='text-xs text-gray-500'>类型</div>
          <Select
            className='w-full'
            value={typeKey}
            onChange={(value: string) => setTypeKey(value)}
            options={lore.types.map((item) => ({ value: item.key, label: item.label }))}
          />
        </div>
        <div className='space-y-1'>
          <div className='text-xs text-gray-500'>名称</div>
          <Input
            value={name}
            maxLength={40}
            showCount
            placeholder='资料名称'
            onChange={(event) => setName(event.target.value)}
          />
          {duplicate && (
            <div className='text-xs text-amber-500'>
              已存在同名{type?.label ?? '资料'}，请修改名称
            </div>
          )}
        </div>
        <div className='space-y-1'>
          <div className='text-xs text-gray-500'>简介</div>
          <Input.TextArea
            value={summary}
            rows={2}
            maxLength={200}
            showCount
            placeholder='悬停卡片展示的一句话简介'
            onChange={(event) => setSummary(event.target.value)}
          />
        </div>
        <div className='space-y-1'>
          <div className='text-xs text-gray-500'>详情</div>
          <Input.TextArea
            value={description}
            rows={5}
            placeholder='Markdown 详情，可继续编辑'
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
      </div>
    </Modal>
  )
}

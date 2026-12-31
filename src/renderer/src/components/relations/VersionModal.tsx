import { useEffect, useRef, useState, type JSX } from 'react'
import { message } from '../notifications'
import { ModalDialog } from '../ModalDialog'
import type { ChapterInfo } from '../../types/novel'

interface VersionModalProps {
  open: boolean
  /** create：复制当前版本新建；edit：修改名称与绑定章节 */
  mode: 'create' | 'edit'
  /** 小说全部章节（按顺序） */
  chapters: ChapterInfo[]
  /** 已绑定章节 id → 版本名称，用于提示重复绑定 */
  chapterVersionNames: Map<string, string>
  /** 打开时的默认值 */
  defaultName: string
  defaultChapterId?: string
  onCancel: () => void
  onConfirm: (payload: { name: string; chapterId?: string }) => void
}

/**
 * 关系图版本弹窗：新建版本或修改版本的名称与绑定章节。
 */
export const VersionModal = (props: VersionModalProps): JSX.Element => {
  const {
    open,
    mode,
    chapters,
    chapterVersionNames,
    defaultName,
    defaultChapterId,
    onCancel,
    onConfirm
  } = props

  const [name, setName] = useState('')
  const [chapterId, setChapterId] = useState<string | undefined>()
  const nameRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) nameRef.current?.focus()
  }, [open])

  // 每次打开时使用最新默认值
  useEffect(() => {
    if (!open) return
    setName(defaultName)
    setChapterId(defaultChapterId)
  }, [open, defaultName, defaultChapterId])

  const handleConfirm = (): void => {
    const value = name.trim()
    if (!value) {
      message.warning('请输入版本名称')
      return
    }
    onConfirm({ name: value, chapterId })
  }

  const boundVersionName = chapterId ? chapterVersionNames.get(chapterId) : undefined

  return (
    <ModalDialog
      open={open}
      title={mode === 'create' ? '新建关系图版本' : '编辑关系图版本'}
      width={440}
      onClose={onCancel}
      footer={
        <div className='flex justify-end gap-2'>
          <button type='button' className='btn btn-sm' onClick={onCancel}>取消</button>
          <button type='button' className='btn btn-primary btn-sm' onClick={handleConfirm}>
            {mode === 'create' ? '创建' : '保存'}
          </button>
        </div>
      }
    >
      <div className='space-y-4'>
        {mode === 'create' && (
          <div className='rounded-md bg-info/10 px-3 py-2 text-xs text-info'>
            新版本会复制当前版本的节点与连线，之后可独立编辑，不影响旧版本。
          </div>
        )}
        <label className='block'>
          <span className='mb-1 block text-xs text-base-content/60'>版本名称</span>
          <input
            ref={nameRef}
            className='input input-sm w-full'
            maxLength={40}
            placeholder='例如：第一章关系'
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <div>
          <label className='block'>
            <span className='mb-1 block text-xs text-base-content/60'>绑定章节（可选）</span>
            <select
              className='select select-sm w-full'
              value={chapterId ?? ''}
              onChange={(event) => setChapterId(event.target.value || undefined)}
            >
              <option value=''>不绑定章节（通用版本）</option>
              {chapters.map((chapter) => (
                <option key={chapter.id} value={chapter.id}>
                  {chapterVersionNames.has(chapter.id)
                    ? `${chapter.title}（已有版本：${chapterVersionNames.get(chapter.id)}）`
                    : chapter.title}
                </option>
              ))}
            </select>
          </label>
          {boundVersionName && (
            <div className='mt-1 text-xs text-amber-500'>
              该章节已绑定版本「{boundVersionName}」，从章节打开时将优先显示最近更新的版本。
            </div>
          )}
        </div>
      </div>
    </ModalDialog>
  )
}

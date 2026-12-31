import { useEffect, useMemo, useState, type JSX } from 'react'
import { ModalDialog } from './ModalDialog'
import type { LoreEntity, LoreType } from '../../../utils/lore'
import { loadLoreAvatar } from '../utils/loreAvatar'

interface LoreDetailModalProps {
  /** 是否显示 */
  open: boolean
  /** 当前查看的设定条目 */
  entity: LoreEntity | null
  /** 设定类型：用于显示分类名称与颜色 */
  types: LoreType[]
  /** 全部设定条目：用于解析关系目标名称 */
  entities: LoreEntity[]
  /** 工作区根路径：用于加载头像 */
  workspacePath: string
  /** 关闭弹窗 */
  onClose: () => void
}

/**
 * 设定详情弹窗：只读展示完整字段、关系与详情正文。
 * 从正文悬停卡的“查看详情”进入，不打断当前章节。
 */
export const LoreDetailModal = (props: LoreDetailModalProps): JSX.Element => {
  const { open, entity, types, entities, workspacePath, onClose } = props
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)

  // 打开或切换条目时重新加载头像；关闭时释放地址
  useEffect(() => {
    setAvatarUrl(null)
    if (!open || !entity?.avatar || !workspacePath) return
    let cancelled = false
    void loadLoreAvatar(workspacePath, entity.avatar).then((url) => {
      if (!cancelled) setAvatarUrl(url)
    })
    return () => {
      cancelled = true
    }
  }, [open, entity?.id, entity?.avatar, workspacePath])

  const type = useMemo(
    () => types.find((item) => item.key === entity?.type),
    [types, entity?.type]
  )

  // 关系目标可能已被删除，未找到时显示占位
  const relations = useMemo(() => {
    if (!entity) return []
    return entity.relations.map((relation) => ({
      label: relation.label || '关联',
      target: entities.find((item) => item.id === relation.entityId)?.name ?? '未知条目'
    }))
  }, [entity, entities])

  const aliases = entity?.aliases.filter((alias) => alias.trim() && alias !== entity.name) ?? []
  const fields = entity?.fields.filter((field) => field.value.trim()) ?? []
  const hasMore = fields.length > 0 || relations.length > 0 || Boolean(entity?.description.trim())

  return (
    <ModalDialog
      open={open}
      title={entity?.name ?? '设定详情'}
      onClose={onClose}
      footer={
        <button type='button' className='btn btn-primary btn-sm' onClick={onClose}>
          关闭
        </button>
      }
      width={560}
    >
      {!entity ? (
        <div className='py-8 text-center text-sm text-base-content/60'>暂无设定信息</div>
      ) : (
        <div className='max-h-[65vh] overflow-auto pr-1'>
          {/* 头部：头像、名称、分类与别名 */}
          <div className='flex items-start gap-3'>
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={entity.name}
                className='h-14 w-14 flex-none rounded-lg object-cover bg-base-200'
              />
            ) : (
              <div className='flex h-14 w-14 flex-none items-center justify-center rounded-lg bg-base-200 text-lg text-base-content/60'>
                {entity.name.slice(0, 1)}
              </div>
            )}
            <div className='min-w-0 flex-1'>
              <div className='flex flex-wrap items-center gap-2'>
                <span className='text-base font-semibold text-base-content'>{entity.name}</span>
                <span
                  className='rounded-full border px-2 py-0.5 text-[11px]'
                  style={{
                    borderColor: entity.color || type?.color || '#94a3b8',
                    color: entity.color || type?.color || '#94a3b8'
                  }}
                >
                  {type?.label ?? '未分类'}
                </span>
              </div>
              {aliases.length > 0 && (
                <div className='mt-1 text-xs text-base-content/60'>别名：{aliases.join('、')}</div>
              )}
              {entity.summary.trim() && (
                <div className='mt-1 text-sm text-base-content/70'>{entity.summary.trim()}</div>
              )}
            </div>
          </div>

          {/* 资料字段 */}
          {fields.length > 0 && (
            <div className='mt-4'>
              <div className='mb-2 text-xs font-medium text-base-content/60'>资料</div>
              <div className='grid grid-cols-[76px_1fr] gap-x-3 gap-y-1.5 text-sm'>
                {fields.map((field) => (
                  <div key={`${field.key}-${field.label}`} className='contents'>
                    <span className='text-base-content/60'>{field.label}</span>
                    <span className='whitespace-pre-wrap break-words text-base-content/80'>
                      {field.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 关联关系 */}
          {relations.length > 0 && (
            <div className='mt-4'>
              <div className='mb-2 text-xs font-medium text-base-content/60'>关系</div>
              <div className='grid grid-cols-[76px_1fr] gap-x-3 gap-y-1.5 text-sm'>
                {relations.map((relation, index) => (
                  <div key={`${relation.label}-${index}`} className='contents'>
                    <span className='text-base-content/60'>{relation.label}</span>
                    <span className='break-words text-base-content/80'>{relation.target}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 详情正文：保留换行，旧版角色时间线会显示在这里 */}
          {entity.description.trim() && (
            <div className='mt-4'>
              <div className='mb-2 text-xs font-medium text-base-content/60'>详情</div>
              <div className='whitespace-pre-wrap break-words text-sm leading-6 text-base-content/80'>
                {entity.description.trim()}
              </div>
            </div>
          )}

          {!hasMore && (
            <div className='mt-4 text-sm text-base-content/60'>暂无更多资料，可在设定库中补充。</div>
          )}
        </div>
      )}
    </ModalDialog>
  )
}

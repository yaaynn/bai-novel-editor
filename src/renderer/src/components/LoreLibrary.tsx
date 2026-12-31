import { JSX, useEffect, useMemo, useState } from 'react'
import { ModalDialog } from './ModalDialog'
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
  user: <span className="mdi mdi-account-outline" aria-hidden="true" />,
  camera: <span className="mdi mdi-camera-outline" aria-hidden="true" />,
  tool: <span className="mdi mdi-tools" aria-hidden="true" />,
  thunderbolt: <span className="mdi mdi-lightning-bolt" aria-hidden="true" />,
  team: <span className="mdi mdi-account-group-outline" aria-hidden="true" />,
  tag: <span className="mdi mdi-tag-outline" aria-hidden="true" />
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
  const [aliasDraft, setAliasDraft] = useState('')
  // 新建类型弹窗
  const [typeModalOpen, setTypeModalOpen] = useState(false)
  const [newTypeLabel, setNewTypeLabel] = useState('')
  const [newTypeColor, setNewTypeColor] = useState('#1890ff')
  const [deleteTarget, setDeleteTarget] = useState<LoreEntity | null>(null)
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
      .filter((entity) => matchesLoreQuery(entity, searchTextMap.get(entity.id) ?? '', query))
      .slice()
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }, [lore.entities, activeType, query, searchTextMap])

  // 选中项失效（删除/切换类型）时自动选中列表第一项
  useEffect(() => {
    if (selectedId && visibleEntities.some((entity) => entity.id === selectedId)) return
    setSelectedId(visibleEntities[0]?.id ?? null)
  }, [visibleEntities, selectedId])

  useEffect(() => {
    setAliasDraft('')
  }, [selectedId])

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
    ? (lore.entities.find((entity) => entity.id === completeTargetId) ?? null)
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
      fields: entity.fields.map((field) => (field.key === fieldKey ? { ...field, value } : field))
    })
  }

  const commitAliasDraft = (entity: LoreEntity): void => {
    const additions = aliasDraft
      .split(/[、,，]/)
      .map((alias) => alias.trim())
      .filter(Boolean)
    if (additions.length === 0) return
    updateEntity(entity.id, {
      aliases: Array.from(new Set([...entity.aliases, ...additions]))
    })
    setAliasDraft('')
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
    setDeleteTarget(entity)
  }

  const confirmDeleteEntity = (): void => {
    if (!deleteTarget) return
    // 先确定删除后要选中的下一条，避免界面闪烁
    const nextEntity = visibleEntities.find((item) => item.id !== deleteTarget.id) ?? null
    updateLore((prev) => ({
      ...prev,
      entities: prev.entities.filter((item) => item.id !== deleteTarget.id)
    }))
    setSelectedId(nextEntity?.id ?? null)
    setDeleteTarget(null)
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
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <span className="loading loading-spinner loading-lg" />
        <div className="text-sm text-ai-muted">正在加载设定库…</div>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col bg-ai-surface text-base-content">
      {/* 顶部状态栏 */}
      <div className="flex shrink-0 items-center justify-between border-b border-ai-border px-4 py-2">
        <div className="font-medium text-ai-text-strong">设定库</div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-ai-muted">{saveStatusText}</span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void flushSave()}
            disabled={saving}
          >
            立即保存
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* 左侧：类型筛选与新建 */}
        <div className="flex w-40 shrink-0 flex-col border-r border-ai-border">
          <div className="p-2">
            <button
              type="button"
              className="btn btn-primary btn-sm w-full"
              onClick={handleCreateEntity}
            >
              <span className="mdi mdi-plus" aria-hidden="true" />
              新建条目
            </button>
          </div>
          <div className="flex-1 overflow-auto px-2 pb-2">
            <button
              type="button"
              className={`mb-1 flex w-full items-center justify-between rounded px-2 py-1.5 text-sm ${
                activeType === 'all' ? 'bg-primary/10 text-primary' : 'hover:bg-base-200'
              }`}
              onClick={() => setActiveType('all')}
            >
              <span>全部</span>
              <span className="text-xs text-ai-muted">{lore.entities.length}</span>
            </button>
            {lore.types.map((type) => (
              <button
                key={type.key}
                type="button"
                className={`mb-1 flex w-full items-center justify-between rounded px-2 py-1.5 text-sm ${
                  activeType === type.key ? 'bg-primary/10 text-primary' : 'hover:bg-base-200'
                }`}
                onClick={() => setActiveType(type.key)}
              >
                <span className="flex items-center gap-1.5 truncate">
                  <span
                    className="inline-block h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: type.color }}
                  />
                  {TYPE_ICONS[type.iconKey] ?? TYPE_ICONS.tag}
                  <span className="truncate">{type.label}</span>
                </span>
                <span className="text-xs text-ai-muted">{typeCountMap.get(type.key) ?? 0}</span>
              </button>
            ))}
          </div>
          <div className="border-t border-ai-border p-2">
            <button
              type="button"
              className="btn btn-outline btn-sm w-full"
              onClick={() => setTypeModalOpen(true)}
            >
              新建类型
            </button>
          </div>
        </div>

        {/* 中间：搜索与条目列表 */}
        <div className="flex w-72 shrink-0 flex-col border-r border-ai-border">
          <div className="join border-b border-ai-border p-2">
            <span className="btn btn-sm join-item pointer-events-none">
              <span className="mdi mdi-magnify text-ai-muted" aria-hidden="true" />
            </span>
            <input
              className="input input-sm join-item min-w-0 flex-1"
              aria-label="搜索设定"
              placeholder="名称 / 别名 / 拼音 / 首字母"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {query && (
              <button
                type="button"
                className="btn btn-sm join-item"
                aria-label="清空搜索"
                onClick={() => setQuery('')}
              >
                <span className="mdi mdi-close" aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="flex-1 overflow-auto">
            {visibleEntities.length === 0 ? (
              <div className="flex h-full items-center justify-center p-4 text-sm text-ai-muted">
                {query ? '没有匹配的设定' : '还没有设定'}
              </div>
            ) : (
              visibleEntities.map((entity) => {
                const type = getType(entity.type)
                return (
                  <button
                    key={entity.id}
                    type="button"
                    className={`w-full border-b border-ai-border px-3 py-2 text-left ${
                      entity.id === selectedId ? 'bg-primary/10' : 'hover:bg-base-200'
                    }`}
                    onClick={() => setSelectedId(entity.id)}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="inline-block w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: entity.color || type.color }}
                      />
                      <span className="truncate text-sm font-medium text-ai-text-strong">
                        {entity.name || '未命名'}
                      </span>
                      <span className="ml-auto shrink-0 text-xs text-ai-muted">{type.label}</span>
                    </div>
                    <div className="mt-0.5 truncate text-xs text-ai-muted">
                      {entity.summary || entity.aliases.join(' / ') || '暂无简介'}
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* 右侧：条目详情 */}
        <div className="flex-1 min-w-0 overflow-auto">
          {!selectedEntity ? (
            <div className="flex h-full items-center justify-center text-sm text-ai-muted">
              选择或新建一个设定
            </div>
          ) : (
            <div className="space-y-4 p-4">
              {/* 基础信息 */}
              <div className="flex items-start gap-3">
                <input
                  className="input input-sm min-w-0 flex-1"
                  aria-label="设定名称"
                  placeholder="名称"
                  value={selectedEntity.name}
                  onChange={(event) =>
                    updateEntity(selectedEntity.id, { name: event.target.value })
                  }
                />
                <select
                  className="select select-sm w-32 shrink-0"
                  aria-label="设定类型"
                  value={selectedEntity.type}
                  onChange={(event) => handleChangeEntityType(selectedEntity, event.target.value)}
                >
                  {lore.types.map((type) => (
                    <option key={type.key} value={type.key}>
                      {type.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setCompleteTargetId(selectedEntity.id)}
                >
                  <span className="mdi mdi-robot-outline" aria-hidden="true" />
                  AI 补全
                </button>
                <button
                  type="button"
                  className="btn btn-error btn-outline btn-sm"
                  onClick={() => handleDeleteEntity(selectedEntity)}
                >
                  <span className="mdi mdi-delete-outline" aria-hidden="true" />
                  删除
                </button>
              </div>

              {/* 名称/别名冲突提示：仅提醒，不阻止保存 */}
              {entityConflicts.length > 0 && (
                <div role="status" className="alert alert-warning py-2">
                  <div className="space-y-1">
                    {entityConflicts.map((conflict) => (
                      <div key={conflict.message} className="flex items-start gap-1 text-xs">
                        <span className="mdi mdi-alert-circle mt-0.5 shrink-0" aria-hidden="true" />
                        <span>{conflict.message}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="mb-1 text-xs text-ai-muted">别名 / 称号</div>
                  <div className="flex min-h-9 flex-wrap items-center gap-1 rounded border border-ai-border bg-ai-surface px-2 py-1">
                    {selectedEntity.aliases.map((alias) => (
                      <span key={alias} className="badge badge-ghost gap-1">
                        {alias}
                        <button
                          type="button"
                          className="text-ai-muted hover:text-error"
                          aria-label={`删除别名 ${alias}`}
                          onClick={() =>
                            updateEntity(selectedEntity.id, {
                              aliases: selectedEntity.aliases.filter((item) => item !== alias)
                            })
                          }
                        >
                          ×
                        </button>
                      </span>
                    ))}
                    <input
                      className="min-w-24 flex-1 bg-transparent text-sm outline-none"
                      aria-label="新增别名"
                      placeholder="输入后回车添加"
                      value={aliasDraft}
                      onChange={(event) => setAliasDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          commitAliasDraft(selectedEntity)
                        }
                      }}
                      onBlur={() => commitAliasDraft(selectedEntity)}
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-ai-muted">一句话简介（悬停显示）</label>
                  <input
                    className="input input-sm w-full"
                    placeholder="例如：青云宗大弟子，剑法出众"
                    aria-label="一句话简介"
                    value={selectedEntity.summary}
                    onChange={(event) =>
                      updateEntity(selectedEntity.id, { summary: event.target.value })
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-ai-muted">头像 / 图片路径</label>
                  <input
                    className="input input-sm w-full"
                    aria-label="头像 / 图片路径"
                    placeholder="可选，例如 images/hero.png"
                    value={selectedEntity.avatar ?? ''}
                    onChange={(event) =>
                      updateEntity(selectedEntity.id, {
                        avatar: event.target.value || undefined
                      })
                    }
                  />
                </div>
                <div>
                  <div className="mb-1 text-xs text-ai-muted">高亮颜色</div>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      className="h-8 w-9 cursor-pointer rounded border border-ai-border p-0"
                      value={selectedEntity.color || getType(selectedEntity.type).color}
                      onChange={(event) =>
                        updateEntity(selectedEntity.id, { color: event.target.value })
                      }
                    />
                    <input
                      className="input input-sm min-w-0 flex-1"
                      aria-label="高亮颜色值"
                      value={selectedEntity.color ?? ''}
                      placeholder={`默认：${getType(selectedEntity.type).color}`}
                      onChange={(event) =>
                        updateEntity(selectedEntity.id, {
                          color: event.target.value || undefined
                        })
                      }
                    />
                    {selectedEntity.color && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => updateEntity(selectedEntity.id, { color: undefined })}
                      >
                        恢复默认
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* 类型字段 */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <div className="text-sm font-medium text-ai-text-strong">设定字段</div>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => handleAddCustomField(selectedEntity)}
                  >
                    <span className="mdi mdi-plus" aria-hidden="true" />
                    添加字段
                  </button>
                </div>
                <div className="space-y-2">
                  {selectedEntity.fields.map((field) => (
                    <div key={field.key} className="flex items-center gap-2">
                      <input
                        className="input input-sm w-32 shrink-0"
                        aria-label="字段名称"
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
                      <input
                        className="input input-sm min-w-0 flex-1"
                        aria-label={`${field.label}字段值`}
                        value={field.value}
                        onChange={(event) =>
                          updateEntityField(selectedEntity, field.key, event.target.value)
                        }
                      />
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm btn-square text-error"
                        aria-label={`删除字段 ${field.label}`}
                        onClick={() => handleRemoveField(selectedEntity, field.key)}
                      >
                        <span className="mdi mdi-delete-outline" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                  {selectedEntity.fields.length === 0 && (
                    <div className="text-xs text-ai-muted">该类型还没有字段，可点击“添加字段”</div>
                  )}
                </div>
              </div>

              {/* 详情 */}
              <div>
                <div className="mb-2 text-sm font-medium text-ai-text-strong">详情（Markdown）</div>
                <textarea
                  className="textarea textarea-sm w-full"
                  aria-label="详情（Markdown）"
                  rows={8}
                  placeholder="详细描述、背景故事、外貌、能力等"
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
      <ModalDialog
        open={typeModalOpen}
        title="新建设定类型"
        onClose={() => setTypeModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setTypeModalOpen(false)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleCreateType}
              disabled={!newTypeLabel.trim()}
            >
              创建
            </button>
          </>
        }
      >
        <div className="space-y-3 py-2">
          <div>
            <label className="mb-1 block text-xs text-ai-muted">类型名称</label>
            <input
              className="input input-sm w-full"
              aria-label="类型名称"
              placeholder="例如：丹药、功法、组织"
              value={newTypeLabel}
              onChange={(event) => setNewTypeLabel(event.target.value)}
            />
          </div>
          <div>
            <div className="mb-1 text-xs text-ai-muted">默认颜色</div>
            <div className="flex items-center gap-2">
              <input
                type="color"
                className="h-8 w-9 cursor-pointer rounded border border-ai-border p-0"
                value={newTypeColor}
                onChange={(event) => setNewTypeColor(event.target.value)}
              />
              <input
                className="input input-sm flex-1"
                aria-label="类型颜色值"
                value={newTypeColor}
                onChange={(event) => setNewTypeColor(event.target.value)}
              />
            </div>
          </div>
        </div>
      </ModalDialog>
      <ModalDialog
        open={deleteTarget !== null}
        title="删除设定"
        onClose={() => setDeleteTarget(null)}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setDeleteTarget(null)}>
              取消
            </button>
            <button type="button" className="btn btn-error btn-sm" onClick={confirmDeleteEntity}>
              删除
            </button>
          </>
        }
      >
        <p>确定删除「{deleteTarget?.name || '未命名'}」吗？此操作不可撤销。</p>
      </ModalDialog>
    </div>
  )
}

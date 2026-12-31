import { JSX, useMemo, useState } from 'react'

/** 说话人来源：手动添加 / 设定库 / 旧版角色库 */
export type SpeakerSource = 'manual' | 'lore' | 'role'

/** 说话人分类 Tab */
export type SpeakerTabKey = 'all' | 'chapter' | 'character' | 'custom'

/** 说话人列表项 */
export interface SpeakerListItem {
  name: string
  source: SpeakerSource
  /** 是否出现在当前章节正文中 */
  inChapter: boolean
}

export interface NameHandlePaneProps {
  /** 已排序的说话人列表 */
  speakers: SpeakerListItem[]
  /** 新增说话人；成功新增时返回 true，用于自动切换到“自定义” */
  onAddName: (name: string) => boolean
  onDeleteName: (name: string) => void
  onUseName: (name: string) => void
  /** 重命名；父组件校验失败时返回 false，界面保持编辑态 */
  onRenameName: (oldName: string, newName: string) => boolean
}

/** 各分类的空状态提示 */
const EMPTY_TEXTS: Record<SpeakerTabKey, string> = {
  all: '暂无说话人，先添加',
  chapter: '本章暂未出现说话人',
  character: '暂无设定库/角色库人物',
  custom: '暂无自定义说话人'
}

/**
 * 说话人管理面板。
 * 点击整行使用说话人；设定库/角色库人物只读，手动添加的可以重命名和删除。
 */
export const NameHandlePaneComponent = (props: NameHandlePaneProps): JSX.Element => {
  // 新说话人输入
  const [newName, setNewName] = useState('')
  // 当前分类
  const [activeTab, setActiveTab] = useState<SpeakerTabKey>('all')
  // 正在重命名的说话人及临时值
  const [editingName, setEditingName] = useState<string | null>(null)
  const [editingValue, setEditingValue] = useState('')

  // 各分类数量：章节与其他分类存在交叉，因此单独统计
  const counts = useMemo(
    () => ({
      all: props.speakers.length,
      chapter: props.speakers.filter((item) => item.inChapter).length,
      character: props.speakers.filter((item) => item.source !== 'manual').length,
      custom: props.speakers.filter((item) => item.source === 'manual').length
    }),
    [props.speakers]
  )

  // 按当前分类筛选；顺序保持父组件传入的顺序
  const filteredSpeakers = useMemo(() => {
    if (activeTab === 'chapter') return props.speakers.filter((item) => item.inChapter)
    if (activeTab === 'character') return props.speakers.filter((item) => item.source !== 'manual')
    if (activeTab === 'custom') return props.speakers.filter((item) => item.source === 'manual')
    return props.speakers
  }, [activeTab, props.speakers])

  /** 提交新增；新增成功后切换到“自定义”方便查看 */
  const handleAddName = (): void => {
    const added = props.onAddName(newName)
    setNewName('')
    if (added) setActiveTab('custom')
  }

  /** 进入重命名编辑态 */
  const startRename = (name: string): void => {
    setEditingName(name)
    setEditingValue(name)
  }

  /** 取消重命名 */
  const cancelRename = (): void => {
    setEditingName(null)
    setEditingValue('')
  }

  /** 提交重命名；父组件返回 false 时保持编辑态 */
  const confirmRename = (): void => {
    if (!editingName) return
    if (props.onRenameName(editingName, editingValue)) cancelRename()
  }

  /** 来源图标与颜色：设定库蓝色、角色库紫色 */
  const renderSourceIcon = (source: SpeakerSource): JSX.Element | null => {
    if (source === 'lore')
      return (
        <span className="mdi mdi-book-open-page-variant shrink-0 text-primary" aria-hidden="true" />
      )
    if (source === 'role')
      return (
        <span
          className="mdi mdi-account-group-outline shrink-0 text-secondary"
          aria-hidden="true"
        />
      )
    return null
  }

  return (
    <div className="flex h-full flex-col">
      {/* 标题与操作提示 */}
      <div className="mb-1 flex items-center justify-between">
        <span className="text-sm font-medium text-ai-text-strong">
          说话人（{props.speakers.length}）
        </span>
      </div>
      <div className="mb-2 text-[11px] text-ai-muted">
        点击整行使用；设定库/角色库人物不可编辑删除
      </div>

      {/* 分类 Tab：全部 / 章节 / 角色 / 自定义 */}
      <div role="tablist" className="tabs tabs-bordered mb-1">
        {(
          [
            ['all', '全部', counts.all],
            ['chapter', '章节', counts.chapter],
            ['character', '角色', counts.character],
            ['custom', '自定义', counts.custom]
          ] as const
        ).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={activeTab === key}
            className={`tab ${activeTab === key ? 'tab-active' : ''}`}
            onClick={() => setActiveTab(key)}
          >
            {label} {count}
          </button>
        ))}
      </div>

      {/* 新增说话人 */}
      <div className="join w-full">
        <input
          className="input input-sm join-item min-w-0 flex-1"
          aria-label="新增说话人"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="输入新名称，回车添加"
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleAddName()
          }}
        />
        {newName && (
          <button
            type="button"
            className="btn btn-sm join-item"
            aria-label="清空新名称"
            onClick={() => setNewName('')}
          >
            <span className="mdi mdi-close" aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          className="btn btn-sm join-item"
          aria-label="添加说话人"
          onClick={handleAddName}
        >
          <span className="mdi mdi-plus" aria-hidden="true" />
        </button>
      </div>

      {/* 说话人列表：点击整行使用，操作按钮阻止冒泡 */}
      <div className="mt-2 flex-1 overflow-auto">
        {filteredSpeakers.length === 0 ? (
          <div className="py-6 text-center text-sm text-ai-muted">{EMPTY_TEXTS[activeTab]}</div>
        ) : (
          <div className="divide-y divide-ai-border">
            {filteredSpeakers.map((item) => (
              <div
                key={item.name}
                className="flex w-full cursor-pointer items-center justify-between gap-2 py-1 hover:bg-base-200"
                onClick={() => props.onUseName(item.name)}
              >
                {editingName === item.name ? (
                  // 编辑态：阻止点击冒泡，避免误触整行使用
                  <div
                    className="flex w-full items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      className="input input-xs min-w-0 flex-1"
                      aria-label="重命名说话人"
                      autoFocus
                      value={editingValue}
                      onChange={(e) => setEditingValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') confirmRename()
                        if (e.key === 'Escape') cancelRename()
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs btn-square text-success"
                      aria-label="确认重命名"
                      onClick={confirmRename}
                    >
                      <span className="mdi mdi-check" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs btn-square"
                      aria-label="取消重命名"
                      onClick={cancelRename}
                    >
                      <span className="mdi mdi-close" aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      {renderSourceIcon(item.source)}
                      <span
                        className={`min-w-0 truncate ${
                          item.source === 'lore'
                            ? 'font-medium text-primary'
                            : item.source === 'role'
                              ? 'font-medium text-secondary'
                              : 'text-ai-text-strong'
                        }`}
                      >
                        {item.name}
                      </span>
                      {item.source === 'lore' && (
                        <span className="badge badge-primary badge-sm shrink-0">设定</span>
                      )}
                      {item.source === 'role' && (
                        <span className="badge badge-secondary badge-sm shrink-0">角色</span>
                      )}
                      {item.inChapter && (
                        <span className="badge badge-success badge-sm shrink-0">本章</span>
                      )}
                    </div>
                    <div className="shrink-0">
                      {/* 手动添加的说话人才允许重命名与删除 */}
                      {item.source === 'manual' && (
                        <>
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs btn-square"
                            aria-label="重命名"
                            title="重命名"
                            onClick={(event) => {
                              event.stopPropagation()
                              startRename(item.name)
                            }}
                          >
                            <span className="mdi mdi-pencil-outline" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs btn-square text-error"
                            aria-label="删除说话人"
                            title="删除"
                            onClick={(event) => {
                              event.stopPropagation()
                              props.onDeleteName(item.name)
                            }}
                          >
                            <span className="mdi mdi-delete-outline" aria-hidden="true" />
                          </button>
                        </>
                      )}
                      {/* 使用按钮固定放在最后 */}
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs btn-square text-primary"
                        aria-label="使用该说话人"
                        title="使用该说话人"
                        onClick={(event) => {
                          event.stopPropagation()
                          props.onUseName(item.name)
                        }}
                      >
                        <span className="mdi mdi-login" aria-hidden="true" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

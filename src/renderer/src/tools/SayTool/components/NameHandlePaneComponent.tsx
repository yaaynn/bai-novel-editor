import { JSX, useMemo, useState } from 'react'
import { Button, Input, List, Space, Tabs, Tag, Tooltip } from 'antd'
import {
  BookOutlined,
  CheckOutlined,
  CloseOutlined,
  DeleteOutlined,
  EditOutlined,
  LoginOutlined,
  PlusOutlined,
  TeamOutlined
} from '@ant-design/icons'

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
    if (source === 'lore') return <BookOutlined className='shrink-0 text-blue-500' />
    if (source === 'role') return <TeamOutlined className='shrink-0 text-purple-500' />
    return null
  }

  return (
    <div className='flex h-full flex-col'>
      {/* 标题与操作提示 */}
      <div className='mb-1 flex items-center justify-between'>
        <span className='text-sm font-medium text-gray-700'>说话人（{props.speakers.length}）</span>
      </div>
      <div className='mb-2 text-[11px] text-gray-400'>点击整行使用；设定库/角色库人物不可编辑删除</div>

      {/* 分类 Tab：全部 / 章节 / 角色 / 自定义 */}
      <Tabs
        size='small'
        activeKey={activeTab}
        onChange={(key) => setActiveTab(key as SpeakerTabKey)}
        tabBarStyle={{ marginBottom: 4 }}
        items={[
          { key: 'all', label: `全部 ${counts.all}` },
          { key: 'chapter', label: `章节 ${counts.chapter}` },
          { key: 'character', label: `角色 ${counts.character}` },
          { key: 'custom', label: `自定义 ${counts.custom}` }
        ]}
      />

      {/* 新增说话人 */}
      <Space.Compact style={{ width: '100%' }}>
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder='输入新名称，回车添加'
          allowClear
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleAddName()
          }}
        />
        <Button icon={<PlusOutlined />} onClick={handleAddName} />
      </Space.Compact>

      {/* 说话人列表：点击整行使用，操作按钮阻止冒泡 */}
      <div className='mt-2 flex-1 overflow-auto'>
        <List
          dataSource={filteredSpeakers}
          // 空列表按当前分类显示提示，避免显示 antd 默认的 No data
          locale={{ emptyText: EMPTY_TEXTS[activeTab] }}
          renderItem={(item) => (
            <List.Item
              key={item.name}
              className='!w-full !cursor-pointer !py-1 hover:bg-blue-50'
              onClick={() => props.onUseName(item.name)}
            >
              {editingName === item.name ? (
                // 编辑态：阻止点击冒泡，避免误触整行使用
                <div className='flex w-full items-center gap-1' onClick={(e) => e.stopPropagation()}>
                  <Input
                    size='small'
                    autoFocus
                    value={editingValue}
                    onChange={(e) => setEditingValue(e.target.value)}
                    onPressEnter={confirmRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') cancelRename()
                    }}
                  />
                  <Button
                    type='text'
                    size='small'
                    icon={<CheckOutlined className='text-green-600' />}
                    onClick={confirmRename}
                  />
                  <Button
                    type='text'
                    size='small'
                    icon={<CloseOutlined />}
                    onClick={cancelRename}
                  />
                </div>
              ) : (
                <>
                  <div className='flex min-w-0 flex-1 items-center gap-1.5'>
                    {renderSourceIcon(item.source)}
                    <span
                      className={`min-w-0 truncate ${
                        item.source === 'lore'
                          ? 'font-medium text-blue-700'
                          : item.source === 'role'
                            ? 'font-medium text-purple-700'
                            : 'text-gray-800'
                      }`}
                    >
                      {item.name}
                    </span>
                    {item.source === 'lore' && (
                      <Tag color='blue' className='!m-0 shrink-0'>
                        设定
                      </Tag>
                    )}
                    {item.source === 'role' && (
                      <Tag color='purple' className='!m-0 shrink-0'>
                        角色
                      </Tag>
                    )}
                    {item.inChapter && (
                      <Tag color='green' className='!m-0 shrink-0'>
                        本章
                      </Tag>
                    )}
                  </div>
                  <div className='shrink-0'>
                    {/* 手动添加的说话人才允许重命名与删除 */}
                    {item.source === 'manual' && (
                      <>
                        <Tooltip title='重命名'>
                          <Button
                            type='text'
                            size='small'
                            icon={<EditOutlined />}
                            onClick={(event) => {
                              event.stopPropagation()
                              startRename(item.name)
                            }}
                          />
                        </Tooltip>
                        <Tooltip title='删除'>
                          <Button
                            type='text'
                            size='small'
                            icon={<DeleteOutlined className='text-red-500' />}
                            onClick={(event) => {
                              event.stopPropagation()
                              props.onDeleteName(item.name)
                            }}
                          />
                        </Tooltip>
                      </>
                    )}
                    {/* 使用按钮固定放在最后 */}
                    <Tooltip title='使用该说话人'>
                      <Button
                        type='text'
                        size='small'
                        icon={<LoginOutlined className='text-blue-500' />}
                        onClick={(event) => {
                          event.stopPropagation()
                          props.onUseName(item.name)
                        }}
                      />
                    </Tooltip>
                  </div>
                </>
              )}
            </List.Item>
          )}
        />
      </div>
    </div>
  )
}

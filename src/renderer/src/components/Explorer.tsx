import {
  DownOutlined,
  FolderOutlined,
  FolderOpenOutlined,
  LoadingOutlined,
  SwapOutlined,
  UserOutlined,
  CameraOutlined,
  ToolOutlined,
  ThunderboltOutlined,
  TeamOutlined,
  FileTextOutlined,
  BookOutlined,
  ReloadOutlined
} from '@ant-design/icons'
import Tree from 'antd/es/tree/Tree'
import { JSX, useEffect, useState } from 'react'
import { Spin, TreeDataNode, Tooltip, message, Modal, Input, TreeProps } from 'antd'
import { useCore } from '../providers/CoreProvider'
import { ContextMenu } from './ContextMenu'
import { ThemeToggle } from './ThemeToggle'
import { ContextMenuItem } from './ContextMenu/ContextMenuItem'
import { NovelSettings } from './NovelSettings'

// 文件类型配置
export const FILE_TYPES = {
  role: { icon: <UserOutlined />, color: '#1890ff', label: '角色' },
  scene: { icon: <CameraOutlined />, color: '#52c41a', label: '场景' },
  item: { icon: <ToolOutlined />, color: '#fa8c16', label: '装备' },
  skill: { icon: <ThunderboltOutlined />, color: '#722ed1', label: '技能' },
  faction: { icon: <TeamOutlined />, color: '#eb2f96', label: '势力' },
  novel: { icon: <BookOutlined />, color: '#13c2c2', label: '小说' }
} as const

export type FileType = keyof typeof FILE_TYPES

/** 文件类型与设定库类型的对应关系；点击图例时打开对应分类 */
const LORE_TYPE_BY_FILE_TYPE: Partial<Record<FileType, string>> = {
  role: 'character',
  scene: 'scene',
  item: 'equipment',
  skill: 'skill',
  faction: 'faction'
}

// 系统文件和文件夹列表（会被过滤不显示）
const SYSTEM_FILES = new Set([
  // macOS
  '.DS_Store',
  '.Spotlight-V100',
  '.Trashes',
  '.fseventsd',
  '.TemporaryItems',
  '.VolumeIcon.icns',
  '.AppleDouble',
  '.LSOverride',
  '.com.apple.timemachine.donotpresent',
  '.AppleDB',
  '.AppleDesktop',
  // Windows
  'Thumbs.db',
  'desktop.ini',
  '$RECYCLE.BIN',
  'System Volume Information',
  '.ioby',
  // Linux
  '.Trash-1000',
  '.Trash',
  '.gvfs',
  'lost+found',
  // 其他常见
  '.git',
  '.svn',
  '.hg',
  '__pycache__',
  'node_modules',
  '.npm',
  '.yarn'
])

// 检查是否为系统文件
export function isSystemFile(name: string): boolean {
  return SYSTEM_FILES.has(name)
}

// 获取文件类型
export function getFileType(filename: string): FileType | 'folder' | 'other' {
  const ext = filename.split('.').pop()?.toLowerCase()
  if (ext === 'role') return 'role'
  if (ext === 'scene') return 'scene'
  if (ext === 'item') return 'item'
  if (ext === 'skill') return 'skill'
  if (ext === 'faction') return 'faction'
  if (ext === 'chapter') return 'novel'
  return 'other'
}

// 自定义树节点数据
export interface ExplorerTreeNode extends TreeDataNode {
  isLeaf?: boolean
  title?: string | JSX.Element
  isChapterFolder?: boolean
  isNovel?: boolean
}

// 右键菜单状态
interface ContextMenuState {
  visible: boolean
  position: { x: number; y: number }
  targetNode: ExplorerTreeNode | null
}

// 新建类型弹窗状态
interface NewFileModalState {
  visible: boolean
  type: 'file' | 'folder' | 'novel' | 'role'
}

// 右键菜单项配置（title 为 '-' 时渲染为分隔线）
interface ExplorerMenuItem {
  key: string
  icon: JSX.Element
  title: string
  onClick: () => void
  danger?: boolean
}

export interface ExplorerProps {
  fileTreeDataNode: TreeDataNode[]
  workspacePath?: string
  onChangeWorkspace?: () => void
  onRefresh?: () => void
  onOpenNovel?: (folderPath: string) => void
  onCreateNovel?: () => void
  onNovelSettings?: (folderPath: string, chapterFilePath: string) => void
}

export const Explorer = (props: ExplorerProps): JSX.Element => {
  const { core } = useCore()
  const [contextMenu, setContextMenu] = useState<ContextMenuState>({
    visible: false,
    position: { x: 0, y: 0 },
    targetNode: null
  })
  const [newFileModal, setNewFileModal] = useState<NewFileModalState>({
    visible: false,
    type: 'file'
  })
  const [newFileName, setNewFileName] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  // 当前展开的文件夹 key：用于在打开/收起时切换文件夹图标
  const [expandedKeys, setExpandedKeys] = useState<string[]>([])

  // 顶部菜单“文件 > 新建小说”：没有右键目标时默认在工作区根目录创建
  useEffect(() => {
    const handleMenuNewNovel = (): void => {
      if (!props.workspacePath) {
        message.warning('请先打开工作区')
        return
      }

      // 复用右键菜单的新建流程，把目标节点指向工作区根目录
      setContextMenu({
        visible: false,
        position: { x: 0, y: 0 },
        targetNode: { key: props.workspacePath, title: '工作区', isLeaf: false }
      })
      setNewFileModal({ visible: true, type: 'novel' })
      setNewFileName('')
    }

    core.bus.on('menu:new-novel', handleMenuNewNovel)
    return (): void => {
      core.bus.off('menu:new-novel', handleMenuNewNovel)
    }
  }, [core, props.workspacePath])

  // 获取目标路径（如果是文件则用父目录，如果是文件夹则用该目录）
  const getTargetPath = (node: ExplorerTreeNode): string => {
    const key = node.key as string
    if (node.isLeaf) {
      // 文件，取父目录
      return key.substring(0, key.lastIndexOf('/'))
    }
    return key
  }

  // 点击节点
  const handleSelect: TreeProps['onSelect'] = (_, info) => {
    const node = info.node as ExplorerTreeNode
    const nodeKey = String(node.key)

    // 点击普通文件夹名称也切换展开/收起；章节文件夹、小说保持点击打开
    if (!node.isLeaf && !node.isNovel && !node.isChapterFolder) {
      setExpandedKeys((keys) =>
        keys.includes(nodeKey)
          ? keys.filter((key) => key !== nodeKey)
          : [...keys, nodeKey]
      )
    }

    if (info.selected) {
      const nodeTitle = node.title as string

      // 检查是否为章节文件夹
      if (node.isChapterFolder || node.isNovel) {
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        core.bus.emit('explorer:open-novel', node.key as string)
        return
      }
      // 检查是否为 .role 文件（叶子节点且文件类型为 role）
      if (node.isLeaf && getFileType(nodeTitle) === 'role') {
        // 直接传递 .role 文件路径
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        core.bus.emit('explorer:open-role', node.key as string)
        return
      }
      if (node.isLeaf) {
        core.bus.emit('explorer:file:click', node)
      } else {
        core.bus.emit('explorer:directory:click', node)
      }
    }
  }

  // 右键点击
  const handleRightClick: TreeProps['onRightClick'] = (info) => {
    info.event.preventDefault()
    const node = info.node as ExplorerTreeNode
    setContextMenu({
      visible: true,
      position: { x: info.event.clientX, y: info.event.clientY },
      targetNode: node
    })
  }

  // 关闭右键菜单
  function closeContextMenu(): void {
    setContextMenu((prev) => ({ ...prev, visible: false }))
  }

  // 打开新建文件/文件夹弹窗
  const openNewItemModal = (type: 'file' | 'folder' | 'novel' | 'role'): void => {
    closeContextMenu()
    setNewFileModal({ visible: true, type })
    setNewFileName('')
  }

  // 确认新建
  const confirmNewItem = async (): Promise<void> => {
    if (!contextMenu.targetNode || !newFileName.trim()) {
      message.warning('请输入名称')
      return
    }

    const targetPath = getTargetPath(contextMenu.targetNode)
    const name = newFileName.trim()

    setIsLoading(true)
    try {
      if (newFileModal.type === 'novel') {
        // 创建新小说
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        const result = await window.api.createNovel(targetPath, name)
        if (result) {
          message.success('小说创建成功')
          props.onRefresh?.()
          // 可选：自动打开新创建的小说
          props.onOpenNovel?.(result)
        } else {
          message.error('小说已存在或创建失败')
        }
      } else if (newFileModal.type === 'role') {
        // 创建新的 .role 文件
        // 确保文件名以 .role 结尾
        const fileName = name.endsWith('.role') ? name : `${name}.role`
        const roleFileContent = JSON.stringify({
          name: name.replace(/\.role$/, ''),
          description: '',
          attributes: ['身高:cm', '体重:kg', '血型:', '星座:', '民族:', '籍贯:', '职业:', '爱好:'],
          roles: [],
          currentRoleId: undefined
        }, null, 2)
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        const fileResult = await window.api.createFile(targetPath, fileName, roleFileContent)
        if (fileResult) {
          message.success('角色文件创建成功')
          props.onRefresh?.()
          // 自动打开新创建的角色
          // eslint-disable-next-line @typescript-eslint/ban-ts-comment
          // @ts-ignore
          core.bus.emit('explorer:open-role', fileResult)
        } else {
          message.error('角色文件已存在或创建失败')
        }
      } else if (newFileModal.type === 'file') {
        // 添加扩展名
        const fileName = name.includes('.') ? name : `${name}.role`
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        const result = await window.api.createFile(targetPath, fileName)
        if (result) {
          message.success('文件创建成功')
          props.onRefresh?.()
        } else {
          message.error('文件已存在或创建失败')
        }
      } else {
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        const result = await window.api.createDirectory(targetPath, name)
        if (result) {
          message.success('文件夹创建成功')
          props.onRefresh?.()
        } else {
          message.error('文件夹已存在或创建失败')
        }
      }
    } finally {
      setIsLoading(false)
      setNewFileModal((prev) => ({ ...prev, visible: false }))
      setNewFileName('')
    }
  }

  // 删除
  const handleDelete = async (): Promise<void> => {
    if (!contextMenu.targetNode) return
    const name = contextMenu.targetNode.title?.toString() || '文件'
    const key = contextMenu.targetNode.key as string

    Modal.confirm({
      title: '确认删除',
      content: `确定要删除 "${name}" 吗？${contextMenu.targetNode.isLeaf ? '' : '（文件夹内的所有内容也会被删除）'}`,
      okText: '删除',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        setIsLoading(true)
        try {
          // eslint-disable-next-line @typescript-eslint/ban-ts-comment
          // @ts-ignore
          const result = await window.api.deletePath(key)
          if (result) {
            message.success('删除成功')
            props.onRefresh?.()
          } else {
            message.error('删除失败')
          }
        } finally {
          setIsLoading(false)
          closeContextMenu()
        }
      },
      onCancel: () => {
        closeContextMenu()
      }
    })
  }

  // 重命名
  const [renameModal, setRenameModal] = useState<{ visible: boolean; oldName: string }>({
    visible: false,
    oldName: ''
  })
  const [renameValue, setRenameValue] = useState('')
  const [settingsModal, setSettingsModal] = useState<{ visible: boolean; folderPath: string }>({
    visible: false,
    folderPath: ''
  })

  const handleRename = async (): Promise<void> => {
    if (!contextMenu.targetNode) return
    const oldName = contextMenu.targetNode.title?.toString() || ''
    closeContextMenu()
    setRenameModal({ visible: true, oldName })
    setRenameValue(oldName)
  }

  const confirmRename = async (): Promise<void> => {
    if (!contextMenu.targetNode || !renameValue.trim()) {
      message.warning('请输入新名称')
      return
    }

    const key = contextMenu.targetNode.key as string
    setIsLoading(true)
    try {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const result = await window.api.renamePath(key, renameValue.trim())
      if (result) {
        message.success('重命名成功')
        props.onRefresh?.()
      } else {
        message.error('重命名失败，新名称可能已存在')
      }
    } finally {
      setIsLoading(false)
      setRenameModal({ visible: false, oldName: '' })
      setRenameValue('')
    }
  }

  // 在文件资源管理器中打开
  const handleOpenInExplorer = (): void => {
    closeContextMenu()
    const targetPath = contextMenu.targetNode
      ? getTargetPath(contextMenu.targetNode)
      : props.workspacePath
    if (targetPath) {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      window.api.openPath(targetPath)
    }
  }

  // 打开小说设置
  const handleOpenSettings = (): void => {
    closeContextMenu()
    if (contextMenu.targetNode) {
      const folderPath = contextMenu.targetNode.key as string
      setSettingsModal({ visible: true, folderPath })
      props.onNovelSettings?.(folderPath, `${folderPath}/.chapter`)
    }
  }

  // 自定义树节点渲染 - 添加图标
  const customTitleRender: TreeProps['titleRender'] = (nodeData) => {
    const node = nodeData as ExplorerTreeNode
    const title = node.title as string
    const isFolder = !nodeData.isLeaf

    if (isFolder) {
      // 检查是否为章节文件夹（通过 isChapterFolder 属性）
      if (node.isChapterFolder) {
        return (
          <div className='flex items-center gap-2'>
            <BookOutlined className='text-cyan-500' />
            <span className='font-medium text-cyan-600'>{title}</span>
          </div>
        )
      }
      const isExpanded = expandedKeys.includes(String(nodeData.key))
      return (
        <div className='flex items-center gap-2'>
          {isExpanded ? (
            <FolderOpenOutlined className='text-yellow-500' />
          ) : (
            <FolderOutlined className='text-yellow-500' />
          )}
          <span>{title}</span>
        </div>
      )
    }

    // 根据文件类型显示图标
    const fileType = getFileType(title)
    if (fileType === 'other') {
      return (
        <div className='flex items-center gap-2'>
          <FileTextOutlined className='text-gray-400' />
          <span>{title}</span>
        </div>
      )
    }

    const config = FILE_TYPES[fileType]
    return (
      <div className='flex items-center gap-2'>
        <span style={{ color: config.color }}>{config.icon}</span>
        <span>{title}</span>
      </div>
    )
  }

  // 右键菜单项
  const getMenuItems = (): ExplorerMenuItem[] => {
    const isFolder = contextMenu.targetNode && !contextMenu.targetNode.isLeaf
    const isChapterFolder = contextMenu.targetNode?.isChapterFolder
    const nodeTitle = contextMenu.targetNode?.title as string
    const isRoleFile = nodeTitle?.endsWith('.role')
    const items: ExplorerMenuItem[] = []

    if (isFolder && !isChapterFolder) {
      // 普通文件夹
      items.push(
        { key: 'newFile', icon: <FileTextOutlined />, title: '新建文件', onClick: () => openNewItemModal('file') },
        { key: 'newFolder', icon: <FolderOpenOutlined />, title: '新建文件夹', onClick: () => openNewItemModal('folder') },
        { key: 'newNovel', icon: <BookOutlined />, title: '新建小说', onClick: () => openNewItemModal('novel') },
        { key: 'newRole', icon: <UserOutlined />, title: '新建角色文件', onClick: () => openNewItemModal('role') }
      )
      items.push({ key: 'sep1', icon: <></>, title: '-', onClick: () => {} })
    }

    if (isChapterFolder) {
      // 章节文件夹
      items.push(
        { key: 'openNovel', icon: <BookOutlined />, title: '打开小说', onClick: () => props.onOpenNovel?.(contextMenu.targetNode!.key as string) },
        { key: 'novelSettings', icon: <FileTextOutlined />, title: '小说设置', onClick: handleOpenSettings }
      )
      items.push({ key: 'sep1', icon: <></>, title: '-', onClick: () => {} })
    }

    if (isRoleFile) {
      // .role 文件
      items.push(
        { key: 'openRole', icon: <UserOutlined />, title: '打开角色', onClick: () => {
          // eslint-disable-next-line @typescript-eslint/ban-ts-comment
          // @ts-ignore
          core.bus.emit('explorer:open-role', contextMenu.targetNode!.key as string)
        }}
      )
      items.push({ key: 'sep1', icon: <></>, title: '-', onClick: () => {} })
    }

    items.push(
      { key: 'rename', icon: <FileTextOutlined />, title: '重命名', onClick: handleRename },
      { key: 'delete', icon: <FileTextOutlined />, title: '删除', onClick: handleDelete, danger: true }
    )
    items.push({ key: 'sep2', icon: <></>, title: '-', onClick: () => {} })
    items.push({ key: 'openInExplorer', icon: <FolderOpenOutlined />, title: '在文件资源管理器中打开', onClick: handleOpenInExplorer })

    return items
  }

  return (
    <div
      data-testid='resource-explorer'
      className='h-full w-full relative box-border flex flex-col bg-base-100'
    >
      {/* 右键菜单 */}
      <ContextMenu
        visible={contextMenu.visible}
        position={contextMenu.position}
        onClose={closeContextMenu}
      >
        {getMenuItems().map((item) =>
          item.title === '-' ? (
            <ContextMenuItem key={item.key} type='line' />
          ) : (
            <ContextMenuItem
              key={item.key}
              icon={item.icon}
              title={item.title}
              onClick={item.onClick}
            />
          )
        )}
      </ContextMenu>

      {/* 工作区头部 */}
      <div className='h-11 pl-3 pr-2 border-b border-base-300 bg-base-100 flex items-center justify-between gap-2 shrink-0'>
        <div className='flex min-w-0 items-center overflow-hidden'>
          <span className='font-semibold text-base-content shrink-0'>资源管理器</span>
          {props.workspacePath && (
            <span
              className='ml-2 text-xs text-base-content/60 truncate max-w-[150px]'
              title={props.workspacePath}
            >
              {props.workspacePath.split(/[/\\]/).pop()}
            </span>
          )}
        </div>
        <div className='flex shrink-0 items-center'>
          {/* macOS 没有顶部菜单，主题切换放在资源管理器头部 */}
          <ThemeToggle />
          {props.onRefresh && (
            <Tooltip title='刷新资源'>
              <button
                type='button'
                className='btn btn-ghost btn-sm btn-circle text-base-content/60'
                aria-label='刷新资源'
                onClick={() => props.onRefresh?.()}
              >
                <ReloadOutlined />
              </button>
            </Tooltip>
          )}
          <Tooltip title='切换工作区'>
            <SwapOutlined
              className='mr-1 cursor-pointer text-base-content/60 hover:text-primary transition-colors'
              onClick={() => props.onChangeWorkspace?.()}
            />
          </Tooltip>
        </div>
      </div>

      {/* 设定类型入口：只保留可点击进入设定库的类型，不再展示小说/文件夹图例 */}
      <div className='px-2 py-1.5 border-b border-base-300 bg-base-200/40 flex flex-wrap gap-1 text-xs shrink-0'>
        {Object.entries(FILE_TYPES).map(([type, config]) => {
          const loreType = LORE_TYPE_BY_FILE_TYPE[type as FileType]
          // 小说类型没有对应的设定库分类，不再作为入口展示
          if (!loreType) return null
          return (
            <Tooltip key={type} title={`打开设定库 · ${config.label}`}>
              <button
                type='button'
                className='flex h-7 items-center gap-1.5 rounded-md px-2 text-base-content/60 hover:bg-base-100 hover:text-primary hover:shadow-sm transition-all'
                onClick={() => core.bus.emit('lore:open', { type: loreType })}
              >
                <span style={{ color: config.color }}>{config.icon}</span>
                <span>{config.label}</span>
              </button>
            </Tooltip>
          )
        })}
      </div>

      {/* 文件树：使用 flex 自适应剩余高度，图例换行时自动下移，避免遮挡 */}
      <div className={'flex-1 min-h-0 box-border pt-1 pb-1 overflow-auto'}>
        {!props.fileTreeDataNode || props.fileTreeDataNode.length == 0 ? (
          <div className='h-full w-full flex justify-center items-center bg-base-100'>
            <Spin indicator={<LoadingOutlined spin />} size='large' />
          </div>
        ) : (
          <Tree
            className={'w-full'}
            showLine
            // 展开时箭头向下，收起时向右，避免图标状态不变
            switcherIcon={({ expanded }) => <DownOutlined rotate={expanded ? 0 : -90} />}
            treeData={props.fileTreeDataNode}
            // 受控展开：点击文件夹名称与箭头都能展开/收起
            expandedKeys={expandedKeys}
            onSelect={handleSelect}
            onRightClick={handleRightClick}
            onExpand={(keys) => setExpandedKeys(keys.map(String))}
            titleRender={customTitleRender}
          />
        )}
      </div>

      {/* 新建文件/文件夹弹窗 */}
      <Modal
        title={
          newFileModal.type === 'file'
            ? '新建文件'
            : newFileModal.type === 'novel'
            ? '新建小说'
            : newFileModal.type === 'role'
            ? '新建角色库'
            : '新建文件夹'
        }
        open={newFileModal.visible}
        onOk={confirmNewItem}
        onCancel={() => {
          setNewFileModal((prev) => ({ ...prev, visible: false }))
          setNewFileName('')
        }}
        confirmLoading={isLoading}
        okText='创建'
        cancelText='取消'
      >
        <div className='py-4'>
          <Input
            placeholder={
              newFileModal.type === 'file'
                ? '请输入文件名（默认 .role）'
                : newFileModal.type === 'novel'
                ? '请输入小说名称'
                : newFileModal.type === 'role'
                ? '请输入角色库名称'
                : '请输入文件夹名称'
            }
            value={newFileName}
            onChange={(e) => setNewFileName(e.target.value)}
            onPressEnter={confirmNewItem}
            autoFocus
          />
          {newFileModal.type === 'novel' && (
            <p className='mt-2 text-sm text-gray-500'>
              小说文件夹会包含 .chapter 文件用于记录章节信息
            </p>
          )}
          {newFileModal.type === 'role' && (
            <p className='mt-2 text-sm text-gray-500'>
              角色库文件夹会包含 .role 文件用于记录角色信息
            </p>
          )}
        </div>
      </Modal>

      {/* 重命名弹窗 */}
      <Modal
        title='重命名'
        open={renameModal.visible}
        onOk={confirmRename}
        onCancel={() => {
          setRenameModal({ visible: false, oldName: '' })
          setRenameValue('')
        }}
        confirmLoading={isLoading}
        okText='确定'
        cancelText='取消'
      >
        <div className='py-4'>
          <Input
            placeholder='请输入新名称'
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onPressEnter={confirmRename}
            autoFocus
          />
        </div>
      </Modal>

      {/* 小说设置弹窗 */}
      <NovelSettings
        open={settingsModal.visible}
        chapterFilePath={`${settingsModal.folderPath}/.chapter`}
        onClose={() => setSettingsModal({ visible: false, folderPath: '' })}
        onSave={async (data) => {
          try {
            // eslint-disable-next-line @typescript-eslint/ban-ts-comment
            // @ts-ignore
            const chapterFilePath = `${settingsModal.folderPath}/.chapter`
            const success = await window.api.updateChapterFile(
              chapterFilePath,
              JSON.stringify(data, null, 2)
            )
            if (success) {
              core.bus.emit('novel-settings:saved', {
                chapterFilePath,
                data
              })
            }
            return success
          } catch (error) {
            console.error('保存小说设置失败:', error)
            return false
          }
        }}
      />
    </div>
  )
}

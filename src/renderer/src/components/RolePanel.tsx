import { JSX, useEffect, useState } from 'react'
import { ModalDialog } from './ModalDialog'
import { message } from './notifications'
import { Role, RoleFile, createDefaultRole } from '../types/role'
import { RoleCard } from './RoleCard'

interface RolePanelProps {
  roleFilePath: string
  currentRoleId?: string
  onSelectRole: (roleId: string) => void
  onClose: () => void
  onOpenSettings: () => void
}

export const RolePanel = (props: RolePanelProps): JSX.Element => {
  const [roleData, setRoleData] = useState<RoleFile | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [newRoleName, setNewRoleName] = useState('')
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null)
  const [editingRoleName, setEditingRoleName] = useState('')
  const [rolePath, setRolePath] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<Role | null>(null)
  const [contextMenu, setContextMenu] = useState<{ roleId: string; x: number; y: number } | null>(
    null
  )

  // 加载角色数据
  useEffect(() => {
    loadRoleData()
  }, [props.roleFilePath])

  const loadRoleData = async (): Promise<void> => {
    setIsLoading(true)
    try {
      const path = props.roleFilePath.replace('/.role', '')
      setRolePath(path)

      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const content = await window.api.readFile(props.roleFilePath)
      const data = JSON.parse(content) as RoleFile
      setRoleData(data)
    } catch (error) {
      message.error('加载角色信息失败')
      console.error(error)
    } finally {
      setIsLoading(false)
    }
  }

  // 保存角色数据
  const saveRoleData = async (data: RoleFile): Promise<boolean> => {
    try {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const success = await window.api.updateChapterFile(
        props.roleFilePath,
        JSON.stringify(data, null, 2)
      )
      if (success) {
        setRoleData(data)
      }
      return success
    } catch (error) {
      console.error('保存角色信息失败:', error)
      return false
    }
  }

  // 添加角色
  const handleAddRole = async (): Promise<void> => {
    if (!newRoleName.trim() || !roleData) return

    const newRole = createDefaultRole(newRoleName.trim())
    const updatedData = {
      ...roleData,
      roles: [...roleData.roles, newRole]
    }

    const success = await saveRoleData(updatedData)
    if (success) {
      message.success('角色添加成功')
      setIsAddModalOpen(false)
      setNewRoleName('')
      props.onSelectRole(newRole.id)
    }
  }

  // 删除角色
  const handleDeleteRole = async (roleId: string): Promise<void> => {
    const role = roleData?.roles.find((r) => r.id === roleId)
    if (!role) return
    setDeleteTarget(role)
  }

  const confirmDeleteRole = async (): Promise<void> => {
    if (!deleteTarget || !roleData) return
    const updatedData = {
      ...roleData,
      roles: roleData.roles.filter((role) => role.id !== deleteTarget.id)
    }
    const success = await saveRoleData(updatedData)
    if (success) message.success('角色删除成功')
    setDeleteTarget(null)
  }

  // 重命名角色
  const handleRenameRole = (roleId: string): void => {
    const role = roleData?.roles.find((r) => r.id === roleId)
    if (!role) return
    setEditingRoleId(roleId)
    setEditingRoleName(role.name)
  }

  const confirmRename = async (): Promise<void> => {
    if (!editingRoleId || !roleData || !editingRoleName.trim()) return

    const updatedData = {
      ...roleData,
      roles: roleData.roles.map((r) =>
        r.id === editingRoleId ? { ...r, name: editingRoleName.trim() } : r
      )
    }

    const success = await saveRoleData(updatedData)
    if (success) {
      setEditingRoleId(null)
      setEditingRoleName('')
      message.success('角色重命名成功')
    }
  }

  // 渲染角色项
  const renderRoleItem = (role: Role): JSX.Element => {
    const isSelected = role.id === props.currentRoleId
    const isEditing = role.id === editingRoleId

    if (isEditing) {
      return (
        <div key={role.id} className="p-2 border-b border-gray-100">
          <input
            className="input input-sm w-full"
            aria-label="重命名角色"
            value={editingRoleName}
            onChange={(e) => setEditingRoleName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void confirmRename()
              if (e.key === 'Escape') {
                setEditingRoleId(null)
                setEditingRoleName('')
              }
            }}
            onBlur={confirmRename}
            autoFocus
          />
        </div>
      )
    }

    return (
      <div
        key={role.id}
        className="px-2 py-1"
        onContextMenu={(event) => {
          event.preventDefault()
          setContextMenu({ roleId: role.id, x: event.clientX, y: event.clientY })
        }}
        onClick={() => setContextMenu(null)}
      >
        <RoleCard
          role={role}
          novelPath={rolePath}
          isSelected={isSelected}
          onClick={() => props.onSelectRole(role.id)}
        />
      </div>
    )
  }

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center bg-ai-surface">
        <span className="loading loading-spinner loading-md" />
      </div>
    )
  }

  return (
    <div className="relative flex h-full flex-col border-l border-ai-border bg-ai-surface">
      {/* 头部 */}
      <div className="flex items-center justify-between border-b border-ai-border bg-ai-surface-muted p-3">
        <div className="flex items-center gap-2">
          <span className="mdi mdi-account-group-outline text-secondary" aria-hidden="true" />
          <span className="font-semibold text-ai-text-strong">{roleData?.name || '角色库'}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-square"
            aria-label="角色设置"
            title="角色设置"
            onClick={props.onOpenSettings}
          >
            <span className="mdi mdi-cog-outline" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-square"
            aria-label="刷新角色库"
            title="刷新"
            onClick={loadRoleData}
          >
            <span className="mdi mdi-refresh" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-square"
            aria-label="关闭角色库"
            title="关闭"
            onClick={props.onClose}
          >
            <span className="mdi mdi-close" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* 角色信息 */}
      <div className="border-b border-ai-border px-3 py-2 text-sm text-ai-muted">
        <p className="truncate">描述：{roleData?.description || '暂无描述'}</p>
        <p>角色数：{roleData?.roles.length || 0}</p>
      </div>

      {/* 工具栏 */}
      <div className="flex items-center gap-2 border-b border-ai-border px-3 py-2">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => setIsAddModalOpen(true)}
        >
          <span className="mdi mdi-plus" aria-hidden="true" />
          添加角色
        </button>
      </div>

      {/* 角色列表 */}
      <div className="flex-1 overflow-auto">
        {!roleData?.roles || roleData.roles.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-ai-muted">
            <span className="mdi mdi-account-outline text-5xl" aria-hidden="true" />
            <p className="mt-4">暂无角色</p>
            <button
              type="button"
              className="btn btn-link btn-sm"
              onClick={() => setIsAddModalOpen(true)}
            >
              点击添加第一个角色
            </button>
          </div>
        ) : (
          <div className="py-2">{roleData.roles.map(renderRoleItem)}</div>
        )}
      </div>

      {/* 添加角色弹窗 */}
      {contextMenu && (
        <>
          <button
            type="button"
            className="fixed inset-0 z-40 cursor-default"
            aria-label="关闭角色菜单"
            onClick={() => setContextMenu(null)}
            onContextMenu={(event) => {
              event.preventDefault()
              setContextMenu(null)
            }}
          />
          <div
            className="fixed z-50 min-w-36 rounded-box border border-ai-border bg-base-100 p-1 shadow-lg"
            style={{ left: contextMenu.x, top: contextMenu.y }}
          >
            <button
              type="button"
              className="btn btn-ghost btn-sm w-full justify-start"
              onClick={() => {
                handleRenameRole(contextMenu.roleId)
                setContextMenu(null)
              }}
            >
              <span className="mdi mdi-pencil-outline" aria-hidden="true" />
              重命名
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm w-full justify-start text-error"
              onClick={() => {
                void handleDeleteRole(contextMenu.roleId)
                setContextMenu(null)
              }}
            >
              <span className="mdi mdi-delete-outline" aria-hidden="true" />
              删除
            </button>
          </div>
        </>
      )}

      <ModalDialog
        title="添加角色"
        open={isAddModalOpen}
        onClose={() => {
          setIsAddModalOpen(false)
          setNewRoleName('')
        }}
        footer={
          <>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setIsAddModalOpen(false)
                setNewRoleName('')
              }}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void handleAddRole()}
            >
              添加
            </button>
          </>
        }
      >
        <div className="py-4">
          <input
            className="input input-sm w-full"
            aria-label="角色名称"
            placeholder="请输入角色名称"
            value={newRoleName}
            onChange={(e) => setNewRoleName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleAddRole()
            }}
            autoFocus
          />
        </div>
      </ModalDialog>
      <ModalDialog
        title="确认删除"
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        footer={
          <>
            <button type="button" className="btn btn-sm" onClick={() => setDeleteTarget(null)}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-error btn-sm"
              onClick={() => void confirmDeleteRole()}
            >
              删除
            </button>
          </>
        }
      >
        <p>确定要删除角色 “{deleteTarget?.name}” 吗？</p>
      </ModalDialog>
    </div>
  )
}

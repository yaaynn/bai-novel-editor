import { useEffect, useState } from 'react'
import {
  TeamOutlined,
  PlusOutlined,
  DeleteOutlined,
  EditOutlined,
  SettingOutlined,
  ReloadOutlined,
  CloseOutlined,
  UserOutlined
} from '@ant-design/icons'
import { Button, Tooltip, message, Input, Modal, Empty, Dropdown } from 'antd'
import type { MenuProps } from 'antd'
import { Role, RoleFile, createDefaultRole, generateRoleId } from '../types/role'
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
      const success = await window.api.updateChapterFile(props.roleFilePath, JSON.stringify(data, null, 2))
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
    const role = roleData?.roles.find(r => r.id === roleId)
    if (!role) return

    Modal.confirm({
      title: '确认删除',
      content: `确定要删除角色 "${role.name}" 吗？`,
      okText: '删除',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        if (!roleData) return
        const updatedData = {
          ...roleData,
          roles: roleData.roles.filter(r => r.id !== roleId)
        }
        const success = await saveRoleData(updatedData)
        if (success) {
          message.success('角色删除成功')
        }
      }
    })
  }

  // 重命名角色
  const handleRenameRole = async (roleId: string): void => {
    const role = roleData?.roles.find(r => r.id === roleId)
    if (!role) return
    setEditingRoleId(roleId)
    setEditingRoleName(role.name)
  }

  const confirmRename = async (): Promise<void> => {
    if (!editingRoleId || !roleData || !editingRoleName.trim()) return

    const updatedData = {
      ...roleData,
      roles: roleData.roles.map(r =>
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

  // 获取角色右键菜单
  const getRoleMenuItems = (roleId: string): MenuProps['items'] => [
    {
      key: 'rename',
      icon: <EditOutlined />,
      label: '重命名',
      onClick: () => handleRenameRole(roleId)
    },
    { type: 'divider' },
    {
      key: 'delete',
      icon: <DeleteOutlined />,
      label: '删除',
      danger: true,
      onClick: () => handleDeleteRole(roleId)
    }
  ]

  // 渲染角色项
  const renderRoleItem = (role: Role): JSX.Element => {
    const isSelected = role.id === props.currentRoleId
    const isEditing = role.id === editingRoleId

    if (isEditing) {
      return (
        <div key={role.id} className='p-2 border-b border-gray-100'>
          <Input
            value={editingRoleName}
            onChange={(e) => setEditingRoleName(e.target.value)}
            onPressEnter={confirmRename}
            onBlur={confirmRename}
            autoFocus
            size='small'
          />
        </div>
      )
    }

    return (
      <Dropdown
        key={role.id}
        menu={{ items: getRoleMenuItems(role.id) }}
        trigger={['contextMenu']}
      >
        <div className='px-2 py-1'>
          <RoleCard
            role={role}
            novelPath={rolePath}
            isSelected={isSelected}
            onClick={() => props.onSelectRole(role.id)}
          />
        </div>
      </Dropdown>
    )
  }

  if (isLoading) {
    return (
      <div className='h-full flex items-center justify-center bg-gray-50'>
        <UserOutlined spin style={{ fontSize: 24 }} />
      </div>
    )
  }

  return (
    <div className='h-full flex flex-col bg-white border-l border-gray-200'>
      {/* 头部 */}
      <div className='flex items-center justify-between p-3 border-b border-gray-200 bg-gray-50'>
        <div className='flex items-center gap-2'>
          <TeamOutlined className='text-purple-500' />
          <span className='font-semibold'>{roleData?.name || '角色库'}</span>
        </div>
        <div className='flex items-center gap-1'>
          <Tooltip title='角色设置'>
            <Button type='text' size='small' icon={<SettingOutlined />} onClick={props.onOpenSettings} />
          </Tooltip>
          <Tooltip title='刷新'>
            <Button type='text' size='small' icon={<ReloadOutlined />} onClick={loadRoleData} />
          </Tooltip>
          <Tooltip title='关闭'>
            <Button type='text' size='small' icon={<CloseOutlined />} onClick={props.onClose} />
          </Tooltip>
        </div>
      </div>

      {/* 角色信息 */}
      <div className='px-3 py-2 border-b border-gray-100 text-sm text-gray-600'>
        <p className='truncate'>描述：{roleData?.description || '暂无描述'}</p>
        <p>角色数：{roleData?.roles.length || 0}</p>
      </div>

      {/* 工具栏 */}
      <div className='flex items-center gap-2 px-3 py-2 border-b border-gray-100'>
        <Button
          type='primary'
          icon={<PlusOutlined />}
          size='small'
          onClick={() => setIsAddModalOpen(true)}
        >
          添加角色
        </Button>
      </div>

      {/* 角色列表 */}
      <div className='flex-1 overflow-auto'>
        {!roleData?.roles || roleData.roles.length === 0 ? (
          <div className='flex flex-col items-center justify-center h-full text-gray-400'>
            <UserOutlined style={{ fontSize: 48 }} />
            <p className='mt-4'>暂无角色</p>
            <Button type='link' onClick={() => setIsAddModalOpen(true)}>
              点击添加第一个角色
            </Button>
          </div>
        ) : (
          <div className='py-2'>
            {roleData.roles.map(renderRoleItem)}
          </div>
        )}
      </div>

      {/* 添加角色弹窗 */}
      <Modal
        title='添加角色'
        open={isAddModalOpen}
        onOk={handleAddRole}
        onCancel={() => {
          setIsAddModalOpen(false)
          setNewRoleName('')
        }}
        okText='添加'
        cancelText='取消'
      >
        <div className='py-4'>
          <Input
            placeholder='请输入角色名称'
            value={newRoleName}
            onChange={(e) => setNewRoleName(e.target.value)}
            onPressEnter={handleAddRole}
            autoFocus
          />
        </div>
      </Modal>
    </div>
  )
}

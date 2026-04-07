import { useEffect, useState } from 'react'
import { Modal, Form, Input, Button, Space, List, message, Card, Typography } from 'antd'
import { PlusOutlined, DeleteOutlined, EditOutlined } from '@ant-design/icons'
import { RoleFile, DEFAULT_ATTRIBUTES } from '../types/role'

const { Text } = Typography

interface RoleSettingsProps {
  open: boolean
  roleFilePath: string
  onClose: () => void
  onSave: (roleFile: RoleFile) => Promise<boolean>
}

export const RoleSettings = (props: RoleSettingsProps): JSX.Element => {
  const [roleData, setRoleData] = useState<RoleFile | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [newAttribute, setNewAttribute] = useState('')
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [editingValue, setEditingValue] = useState('')
  const [rolePath, setRolePath] = useState('')

  useEffect(() => {
    if (props.open) {
      loadRoleData()
    }
  }, [props.open, props.roleFilePath])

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
      message.error('加载角色设置失败')
      console.error(error)
    } finally {
      setIsLoading(false)
    }
  }

  const handleSave = async (): Promise<void> => {
    if (!roleData) return
    setIsSaving(true)
    try {
      const success = await props.onSave(roleData)
      if (success) {
        message.success('保存成功')
        props.onClose()
      } else {
        message.error('保存失败')
      }
    } finally {
      setIsSaving(false)
    }
  }

  // 添加属性
  const handleAddAttribute = (): void => {
    if (!roleData || !newAttribute.trim()) return

    const attr = newAttribute.trim()
    // 验证格式
    if (!attr.includes(':')) {
      // 自动添加空单位
      const updatedData = {
        ...roleData,
        attributes: [...(roleData.attributes || []), `${attr}:`]
      }
      setRoleData(updatedData)
    } else {
      const updatedData = {
        ...roleData,
        attributes: [...(roleData.attributes || []), attr]
      }
      setRoleData(updatedData)
    }
    setNewAttribute('')
  }

  // 删除属性
  const handleDeleteAttribute = (index: number): void => {
    if (!roleData) return
    const updatedData = {
      ...roleData,
      attributes: roleData.attributes.filter((_, i) => i !== index)
    }
    setRoleData(updatedData)
  }

  // 开始编辑
  const handleStartEdit = (index: number): void => {
    if (!roleData) return
    setEditingIndex(index)
    setEditingValue(roleData.attributes[index])
  }

  // 保存编辑
  const handleSaveEdit = (): void => {
    if (editingIndex === null || !roleData) return

    const updatedData = {
      ...roleData,
      attributes: roleData.attributes.map((attr, i) =>
        i === editingIndex ? editingValue : attr
      )
    }
    setRoleData(updatedData)
    setEditingIndex(null)
    setEditingValue('')
  }

  // 恢复默认属性
  const handleRestoreDefaults = (): void => {
    if (!roleData) return
    const updatedData = {
      ...roleData,
      attributes: [...DEFAULT_ATTRIBUTES]
    }
    setRoleData(updatedData)
    message.success('已恢复默认属性')
  }

  // 应用到所有角色
  const handleApplyToAllRoles = async (): Promise<void> => {
    if (!roleData) return

    const updatedRoles = roleData.roles.map(role => {
      // 保留已有属性，更新值
      const newAttributes = role.attributes.filter(attr =>
        roleData.attributes.some(def => def.startsWith(attr.name + ':') || def === attr.name + ':')
      )
      return { ...role, attributes: newAttributes }
    })

    const updatedData = {
      ...roleData,
      roles: updatedRoles
    }
    setRoleData(updatedData)
    message.success('已应用到所有角色')
  }

  return (
    <Modal
      title='角色设置'
      open={props.open}
      onCancel={props.onClose}
      width={600}
      footer={
        <Space>
          <Button onClick={props.onClose}>取消</Button>
          <Button type='primary' onClick={handleSave} loading={isSaving}>
            保存
          </Button>
        </Space>
      }
    >
      <div className='py-4'>
        {/* 说明 */}
        <Card size='small' className='mb-4 bg-gray-50'>
          <Text type='secondary'>
            属性格式：<code>属性名:单位</code>，如 <code>身高:cm</code>。
            <br />
            如果没有单位，保留冒号后为空，如 <code>血型:</code>。
            <br />
            没有单位的属性会显示为 "未知"。
          </Text>
        </Card>

        {/* 添加新属性 */}
        <div className='flex gap-2 mb-4'>
          <Input
            placeholder='属性名:单位 (如: 身高:cm)'
            value={newAttribute}
            onChange={(e) => setNewAttribute(e.target.value)}
            onPressEnter={handleAddAttribute}
            style={{ flex: 1 }}
          />
          <Button type='primary' icon={<PlusOutlined />} onClick={handleAddAttribute}>
            添加
          </Button>
        </div>

        {/* 属性列表 */}
        <List
          size='small'
          header={<div className='font-medium'>属性列表 ({roleData?.attributes?.length || 0})</div>}
          bordered
          dataSource={roleData?.attributes || []}
          renderItem={(attr, index) => (
            <List.Item
              actions={[
                <Button
                  key='edit'
                  type='text'
                  size='small'
                  icon={<EditOutlined />}
                  onClick={() => handleStartEdit(index)}
                />,
                <Button
                  key='delete'
                  type='text'
                  size='small'
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => handleDeleteAttribute(index)}
                />
              ]}
            >
              {editingIndex === index ? (
                <div className='flex gap-2 flex-1'>
                  <Input
                    value={editingValue}
                    onChange={(e) => setEditingValue(e.target.value)}
                    onPressEnter={handleSaveEdit}
                    onBlur={handleSaveEdit}
                    autoFocus
                    style={{ flex: 1 }}
                  />
                </div>
              ) : (
                <div className='flex items-center gap-2 flex-1'>
                  <code className='bg-gray-100 px-2 py-1 rounded text-sm'>{attr}</code>
                  {attr.endsWith(':') && (
                    <Text type='secondary' className='text-xs'>(无单位)</Text>
                  )}
                </div>
              )}
            </List.Item>
          )}
          locale={{ emptyText: '暂无属性，请添加' }}
        />

        {/* 操作按钮 */}
        <div className='flex gap-2 mt-4'>
          <Button onClick={handleRestoreDefaults}>
            恢复默认属性
          </Button>
          <Button onClick={handleApplyToAllRoles}>
            应用到所有角色
          </Button>
        </div>
      </div>
    </Modal>
  )
}

import { JSX, useEffect, useState } from 'react'
import Icon from '@mdi/react'
import { mdiDeleteOutline, mdiPencilOutline, mdiPlus } from '@mdi/js'
import { ModalDialog } from './ModalDialog'
import { message } from './notifications'
import { RoleFile, DEFAULT_ATTRIBUTES } from '../types/role'

interface RoleSettingsProps {
  open: boolean
  roleFilePath: string
  onClose: () => void
  onSave: (roleFile: RoleFile) => Promise<boolean>
}

export const RoleSettings = (props: RoleSettingsProps): JSX.Element => {
  const [roleData, setRoleData] = useState<RoleFile | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [newAttribute, setNewAttribute] = useState('')
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [editingValue, setEditingValue] = useState('')

  useEffect(() => {
    if (props.open) {
      loadRoleData()
    }
  }, [props.open, props.roleFilePath])

  const loadRoleData = async (): Promise<void> => {
    try {
      const content = await window.api.readFile(props.roleFilePath)
      const data = JSON.parse(content) as RoleFile
      setRoleData(data)
    } catch (error) {
      message.error('加载角色设置失败')
      console.error(error)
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
    } catch (error) {
      console.error('保存角色设置失败', error)
      message.error('保存失败')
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
    <ModalDialog
      title='角色设置'
      open={props.open}
      onClose={props.onClose}
      width={600}
      footer={
        <div className='flex gap-2'>
          <button type='button' className='btn btn-sm' onClick={props.onClose}>取消</button>
          <button type='button' className='btn btn-primary btn-sm' onClick={() => void handleSave()} disabled={isSaving}>
            {isSaving && <span className='loading loading-spinner loading-xs' />}
            保存
          </button>
        </div>
      }
    >
      <div className='py-4'>
        {/* 说明 */}
        <div className='mb-4 rounded-lg bg-base-200 p-3 text-sm text-base-content/60'>
            属性格式：<code>属性名:单位</code>，如 <code>身高:cm</code>。
            <br />
            如果没有单位，保留冒号后为空，如 <code>血型:</code>。
            <br />
            没有单位的属性会显示为“未知”。
        </div>

        {/* 添加新属性 */}
        <div className='flex gap-2 mb-4'>
          <input
            aria-label='新属性'
            className='input input-sm min-w-0 flex-1'
            placeholder='属性名:单位 (如: 身高:cm)'
            value={newAttribute}
            onChange={(e) => setNewAttribute(e.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) handleAddAttribute()
            }}
          />
          <button type='button' className='btn btn-primary btn-sm' onClick={handleAddAttribute}>
            <Icon path={mdiPlus} size={0.65} aria-hidden />
            添加
          </button>
        </div>

        {/* 属性列表 */}
        <div className='rounded-lg border border-base-300'>
          <div className='border-b border-base-300 px-3 py-2 font-medium'>属性列表 ({roleData?.attributes?.length || 0})</div>
          {(roleData?.attributes ?? []).length === 0 && (
            <div className='px-3 py-4 text-center text-sm text-base-content/60'>暂无属性，请添加</div>
          )}
          {roleData?.attributes.map((attr, index) => (
            <div key={index} className='flex items-center gap-2 border-b border-base-300 px-3 py-2 last:border-b-0'>
              {editingIndex === index ? (
                <div className='flex gap-2 flex-1'>
                  <input
                    aria-label='编辑属性'
                    className='input input-sm min-w-0 flex-1'
                    value={editingValue}
                    onChange={(e) => setEditingValue(e.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.nativeEvent.isComposing) handleSaveEdit()
                    }}
                    onBlur={handleSaveEdit}
                    autoFocus
                  />
                </div>
              ) : (
                <div className='flex items-center gap-2 flex-1'>
                  <code className='bg-base-200 px-2 py-1 rounded text-sm'>{attr}</code>
                  {attr.endsWith(':') && (
                    <span className='text-xs text-base-content/60'>(无单位)</span>
                  )}
                </div>
              )}
              <button type='button' className='btn btn-ghost btn-xs' aria-label={`编辑属性 ${attr}`} onClick={() => handleStartEdit(index)}>
                <Icon path={mdiPencilOutline} size={0.65} aria-hidden />
              </button>
              <button type='button' className='btn btn-ghost btn-xs text-error' aria-label={`删除属性 ${attr}`} onClick={() => handleDeleteAttribute(index)}>
                <Icon path={mdiDeleteOutline} size={0.65} aria-hidden />
              </button>
            </div>
          ))}
        </div>

        {/* 操作按钮 */}
        <div className='flex gap-2 mt-4'>
          <button type='button' className='btn btn-sm' onClick={handleRestoreDefaults}>
            恢复默认属性
          </button>
          <button type='button' className='btn btn-sm' onClick={() => void handleApplyToAllRoles()}>
            应用到所有角色
          </button>
        </div>
      </div>
    </ModalDialog>
  )
}

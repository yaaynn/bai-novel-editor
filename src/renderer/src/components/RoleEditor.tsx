import { JSX, useState, useEffect, useMemo } from 'react'
import { message } from './notifications'
import {
  SaveOutlined,
  PlusOutlined,
  DeleteOutlined,
  UploadOutlined,
  EditOutlined,
  CalendarOutlined,
  UserOutlined,
  SearchOutlined,
  SettingOutlined
} from './icons'
import {
  Role,
  RoleFile,
  RoleAttribute,
  RoleImage,
  TimelineEvent,
  generateImageId,
  generateEventId,
  getAttributeDisplayValue
} from '../types/role'
import { Avatar } from './Avatar'
import { ModalDialog } from './ModalDialog'

interface RoleEditorProps {
  role: Role
  roleFile: RoleFile
  rolePath: string
  onSave: (role: Role) => Promise<boolean>
  onUpdateRoleFile: (roleFile: RoleFile) => Promise<boolean>
  onSelectRole?: (role: Role) => void // 选择其他角色
  onOpenSettings?: () => void // 打开角色设置
  onAddRole?: () => void // 添加新角色
}

export const RoleEditor = (props: RoleEditorProps): JSX.Element => {
  const [role, setRole] = useState<Role>(props.role)
  const [formValues, setFormValues] = useState({
    name: props.role.name,
    code: props.role.code,
    gender: props.role.gender,
    birthday: props.role.birthday
  })
  const [isSaving, setIsSaving] = useState(false)
  const [editingAttributeIndex, setEditingAttributeIndex] = useState<number | null>(null)
  const [newAttributeName, setNewAttributeName] = useState('')
  const [newAttributeValue, setNewAttributeValue] = useState('')
  const [editingEventId, setEditingEventId] = useState<string | null>(null)
  const [editingEventDate, setEditingEventDate] = useState('')
  const [editingEventDesc, setEditingEventDesc] = useState('')
  const [searchText, setSearchText] = useState('')
  const [previewImage, setPreviewImage] = useState<string | null>(null)

  // 同步外部角色变化
  useEffect(() => {
    setRole(props.role)
    setFormValues({
      name: props.role.name,
      code: props.role.code,
      gender: props.role.gender,
      birthday: props.role.birthday
    })
  }, [props.role])

  // 过滤角色列表
  const filteredRoles = useMemo(() => {
    if (!searchText.trim()) {
      return props.roleFile.roles
    }
    const lowerSearch = searchText.toLowerCase()
    return props.roleFile.roles.filter(
      (r) =>
        r.name.toLowerCase().includes(lowerSearch) || r.code.toLowerCase().includes(lowerSearch)
    )
  }, [props.roleFile.roles, searchText])

  // 选择角色
  const handleSelectRole = (selectedRole: Role): void => {
    props.onSelectRole?.(selectedRole)
  }

  // 保存角色
  const handleSave = async (): Promise<void> => {
    setIsSaving(true)
    try {
      const updatedRole: Role = {
        ...role,
        name: formValues.name,
        code: formValues.code || '',
        gender: formValues.gender || '',
        birthday: formValues.birthday || ''
      }

      const success = await props.onSave(updatedRole)
      if (success) {
        setRole(updatedRole)
        message.success('保存成功')
      } else {
        message.error('保存失败')
      }
    } finally {
      setIsSaving(false)
    }
  }

  // 更新角色属性
  const handleUpdateAttributes = async (newAttributes: RoleAttribute[]): Promise<void> => {
    const updatedRole = { ...role, attributes: newAttributes }
    const success = await props.onSave(updatedRole)
    if (success) {
      setRole(updatedRole)
    }
  }

  // 添加属性
  const handleAddAttribute = async (name: string, value: string): Promise<void> => {
    if (!name.trim()) return

    // 解析属性名和单位
    const parts = name.trim().split(':')
    const attrName = parts[0]
    const unit = parts[1] || ''

    const newAttribute: RoleAttribute = {
      name: attrName,
      unit,
      value: value || ''
    }

    await handleUpdateAttributes([...role.attributes, newAttribute])
    setNewAttributeName('')
    setNewAttributeValue('')
  }

  // 更新属性值
  const handleUpdateAttributeValue = async (index: number, value: string): Promise<void> => {
    const newAttributes = [...role.attributes]
    newAttributes[index] = { ...newAttributes[index], value }
    await handleUpdateAttributes(newAttributes)
  }

  // 上传角色图片
  const handleUploadImage = async (file: File): Promise<void> => {
    if (!file.type.startsWith('image/')) {
      message.error('只能上传图片文件！')
      return
    }

    const ext = file.name.split('.').pop() || 'png'
    const fileName = `${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${ext}`
    try {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const result = await window.api.uploadCover(props.rolePath, fileName, file)
      if (!result) return

      const newImage: RoleImage = {
        id: generateImageId(),
        name: file.name.replace(/\.[^.]+$/, ''),
        path: result
      }
      const updatedRole = { ...role, images: [...role.images, newImage] }
      const success = await props.onSave(updatedRole)
      if (success) {
        setRole(updatedRole)
        message.success('图片上传成功')
      }
    } catch (error) {
      message.error('图片上传失败')
      console.error(error)
    }
  }

  // 删除角色图片
  const handleDeleteImage = async (imageId: string): Promise<void> => {
    const updatedRole = { ...role, images: role.images.filter((img) => img.id !== imageId) }
    const success = await props.onSave(updatedRole)
    if (success) {
      setRole(updatedRole)
      message.success('图片已删除')
    }
  }

  // 添加时间线事件
  const handleAddTimelineEvent = async (): Promise<void> => {
    const newEvent: TimelineEvent = {
      id: generateEventId(),
      date: '',
      description: ''
    }
    const updatedRole = { ...role, timeline: [...role.timeline, newEvent] }
    const success = await props.onSave(updatedRole)
    if (success) {
      setRole(updatedRole)
      setEditingEventId(newEvent.id)
      setEditingEventDate('')
      setEditingEventDesc('')
    }
  }

  // 更新时间线事件
  const handleUpdateEvent = async (
    eventId: string,
    date: string,
    description: string
  ): Promise<void> => {
    const updatedTimeline = role.timeline.map((evt) =>
      evt.id === eventId ? { ...evt, date, description } : evt
    )
    const updatedRole = { ...role, timeline: updatedTimeline }
    const success = await props.onSave(updatedRole)
    if (success) {
      setRole(updatedRole)
      setEditingEventId(null)
    }
  }

  // 删除时间线事件
  const handleDeleteEvent = async (eventId: string): Promise<void> => {
    const updatedRole = { ...role, timeline: role.timeline.filter((evt) => evt.id !== eventId) }
    const success = await props.onSave(updatedRole)
    if (success) {
      setRole(updatedRole)
    }
  }

  // 全局属性定义（从 roleFile 获取）
  const globalAttributes = props.roleFile.attributes || []

  // 渲染角色列表项
  const renderRoleItem = (itemRole: Role): JSX.Element => {
    const isActive = itemRole.id === role.id
    return (
      <div
        key={itemRole.id}
        className={`
          flex items-center gap-2 p-2 cursor-pointer rounded transition-colors
          ${isActive ? 'bg-primary/10 border border-primary/30' : 'hover:bg-base-200'}
        `}
        onClick={() => handleSelectRole(itemRole)}
      >
        <div className="w-8 h-8 bg-base-300 rounded-full flex items-center justify-center overflow-hidden">
          {itemRole.avatar ? (
            <img
              src={`file://${props.rolePath}/${itemRole.avatar.replace('./', '')}`}
              alt={itemRole.name}
              className="w-full h-full object-cover"
            />
          ) : (
            <UserOutlined className="text-base-content/60" />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-medium text-sm truncate">{itemRole.name}</div>
          {itemRole.code && (
            <div className="text-xs text-base-content/60 truncate">{itemRole.code}</div>
          )}
        </div>
        <ModalDialog
          open={previewImage !== null}
          title="角色图片预览"
          onClose={() => setPreviewImage(null)}
          boxClassName="max-w-5xl"
        >
          {previewImage && (
            <img
              src={previewImage}
              alt="角色图片预览"
              className="max-h-[75vh] w-full object-contain"
            />
          )}
        </ModalDialog>
      </div>
    )
  }

  return (
    <div className="h-full flex bg-base-200" style={{ height: '100%', overflow: 'hidden' }}>
      {/* 左侧角色列表 */}
      <div className="w-64 border-r border-base-300 flex flex-col bg-base-100">
        {/* 顶部按钮区 */}
        <div className="p-2 border-b border-base-300 flex gap-2">
          <button
            type="button"
            className="btn btn-primary btn-sm flex-1"
            onClick={() => props.onAddRole?.()}
          >
            <PlusOutlined />
            添加角色
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label="setting"
            onClick={() => props.onOpenSettings?.()}
          >
            <SettingOutlined />
          </button>
        </div>

        {/* 搜索框 */}
        <div className="p-2 border-b border-base-300">
          <label className="input input-bordered input-sm flex items-center gap-2">
            <SearchOutlined className="text-base-content/40" />
            <input
              type="search"
              className="grow"
              placeholder="搜索角色..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
          </label>
        </div>

        {/* 角色列表 */}
        <div className="flex-1 overflow-auto">
          {filteredRoles.length === 0 ? (
            <div className="mt-8 text-center text-sm text-base-content/50">
              {searchText ? '未找到匹配的角色' : '暂无角色'}
            </div>
          ) : (
            <div className="p-2 space-y-1">{filteredRoles.map(renderRoleItem)}</div>
          )}
        </div>

        {/* 角色数量 */}
        <div className="p-2 border-t border-base-300 text-xs text-base-content/50 text-center">
          共 {props.roleFile.roles.length} 个角色
        </div>
      </div>

      {/* 右侧编辑区：宽度随窗口自适应，不再固定限宽居中 */}
      <div className="flex-1 min-w-0 overflow-y-auto max-h-full">
        <div className="w-full p-4 xl:p-6">
          <div className="w-full">
            {/* 简历样式头部：宽屏左右排列，窄屏自动改为上下排列 */}
            <section className="card mb-4 bg-base-100 border border-base-300 shadow-sm">
              <div className="card-body p-4">
                <div className="flex flex-col gap-4 xl:flex-row xl:gap-6">
                  {/* 头像 */}
                  <Avatar
                    novelPath={props.rolePath}
                    avatarPath={role.avatar}
                    onChange={async (path) => {
                      const updatedRole = { ...role, avatar: path }
                      const success = await props.onSave(updatedRole)
                      if (success) setRole(updatedRole)
                    }}
                    size={140}
                  />

                  {/* 基本信息 */}
                  <div className="flex-1">
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_10rem]">
                      <label className="form-control min-w-0">
                        <span className="label-text mb-1">姓名</span>
                        <input
                          className="input input-bordered input-lg"
                          placeholder="请输入角色姓名"
                          value={formValues.name}
                          onChange={(event) =>
                            setFormValues((values) => ({ ...values, name: event.target.value }))
                          }
                        />
                      </label>
                      <label className="form-control">
                        <span className="label-text mb-1">编码</span>
                        <input
                          className="input input-bordered"
                          placeholder="自定义编码"
                          value={formValues.code}
                          onChange={(event) =>
                            setFormValues((values) => ({ ...values, code: event.target.value }))
                          }
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[8rem_minmax(0,1fr)]">
                      <label className="form-control">
                        <span className="label-text mb-1">性别</span>
                        <select
                          className="select select-bordered"
                          value={formValues.gender}
                          onChange={(event) =>
                            setFormValues((values) => ({ ...values, gender: event.target.value }))
                          }
                        >
                          <option value="">选择性别</option>
                          <option value="男">男</option>
                          <option value="女">女</option>
                          <option value="其他">其他</option>
                        </select>
                      </label>
                      <label className="form-control min-w-0">
                        <span className="label-text mb-1">生日</span>
                        <input
                          className="input input-bordered"
                          placeholder="如: 1999-01-01 或 1999年1月"
                          value={formValues.birthday}
                          onChange={(event) =>
                            setFormValues((values) => ({ ...values, birthday: event.target.value }))
                          }
                        />
                      </label>
                    </div>

                    {/* 保存按钮 */}
                    <div className="mt-2">
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={handleSave}
                        disabled={isSaving || !formValues.name.trim()}
                      >
                        <SaveOutlined />
                        {isSaving ? '保存中…' : '保存基本信息'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* 属性列表 */}
            <section className="card mb-4 bg-base-100 border border-base-300 shadow-sm">
              <div className="card-body p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="card-title text-base">
                    <UserOutlined />
                    属性信息
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      className="input input-bordered input-sm w-36"
                      placeholder="属性名:单位"
                      value={newAttributeName}
                      onChange={(e) => setNewAttributeName(e.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter')
                          void handleAddAttribute(newAttributeName, newAttributeValue)
                      }}
                    />
                    <input
                      className="input input-bordered input-sm w-32"
                      placeholder="属性值"
                      value={newAttributeValue}
                      onChange={(e) => setNewAttributeValue(e.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter')
                          void handleAddAttribute(newAttributeName, newAttributeValue)
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handleAddAttribute(newAttributeName, newAttributeValue)}
                    >
                      <PlusOutlined />
                      添加
                    </button>
                  </div>
                </div>
                {globalAttributes.length === 0 ? (
                  <div className="text-gray-400 text-center py-8">
                    请在角色设置中配置全局属性列表
                  </div>
                ) : (
                  // 属性网格：宽屏两列，窄屏一列，避免固定列数被挤压
                  <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                    {globalAttributes.map((attrDef, index) => {
                      const attrName = attrDef.split(':')[0]
                      const attrUnit = attrDef.split(':')[1] || ''
                      const roleAttr = role.attributes.find((a) => a.name === attrName)

                      return (
                        <div
                          key={index}
                          className="flex items-center gap-2 p-2 bg-base-200 rounded"
                        >
                          <span className="font-medium w-20">{attrName}</span>
                          {editingAttributeIndex === index ? (
                            <input
                              className="input input-bordered input-sm flex-1"
                              value={roleAttr?.value || ''}
                              onChange={(e) =>
                                handleUpdateAttributeValue(
                                  role.attributes.findIndex((a) => a.name === attrName),
                                  e.target.value
                                )
                              }
                              onBlur={() => setEditingAttributeIndex(null)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') setEditingAttributeIndex(null)
                              }}
                              autoFocus
                            />
                          ) : (
                            <input
                              className="input input-bordered input-sm flex-1 cursor-pointer"
                              value={getAttributeDisplayValue({
                                name: attrName,
                                unit: attrUnit,
                                value: roleAttr?.value
                              })}
                              readOnly
                              onClick={() => setEditingAttributeIndex(index)}
                            />
                          )}
                          {attrUnit && (
                            <span className="text-base-content/50 text-sm">{attrUnit}</span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </section>

            {/* 角色图片 */}
            <section className="card mb-4 bg-base-100 border border-base-300 shadow-sm">
              <div className="card-body p-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="card-title text-base">角色图片</h2>
                  <label className="btn btn-primary btn-sm">
                    <UploadOutlined />
                    上传图片
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(event) => {
                        const file = event.target.files?.[0]
                        if (file) void handleUploadImage(file)
                        event.target.value = ''
                      }}
                    />
                  </label>
                </div>
                {role.images.length === 0 ? (
                  <div className="text-base-content/50 text-center py-8">
                    暂无图片，点击上方按钮上传
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-4">
                    {role.images.map((img) => (
                      <div key={img.id} className="relative group">
                        <img
                          src={`file://${props.rolePath}/${img.path.replace('./', '')}`}
                          alt={img.name}
                          className="w-[150px] h-[200px] object-cover rounded cursor-zoom-in"
                          onClick={() =>
                            setPreviewImage(
                              `file://${props.rolePath}/${img.path.replace('./', '')}`
                            )
                          }
                        />
                        <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center rounded">
                          <span className="text-white text-sm mb-2">{img.name}</span>
                          <button
                            type="button"
                            className="btn btn-error btn-sm"
                            onClick={() => {
                              if (window.confirm('确定删除这张图片?'))
                                void handleDeleteImage(img.id)
                            }}
                          >
                            <DeleteOutlined />
                            删除
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* 时间线 */}
            <section className="card mb-4 bg-base-100 border border-base-300 shadow-sm">
              <div className="card-body p-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="card-title text-base">
                    <CalendarOutlined />
                    时间线
                  </h2>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleAddTimelineEvent}
                  >
                    <PlusOutlined />
                    添加事件
                  </button>
                </div>
                {role.timeline.length === 0 ? (
                  <div className="text-base-content/50 text-center py-8">暂无时间线事件</div>
                ) : (
                  <ol className="relative ml-2 border-s border-base-300">
                    {role.timeline.map((evt) => (
                      <li key={evt.id} className="mb-6 ms-6 last:mb-0">
                        <span className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full bg-primary ring-4 ring-base-100" />
                        {editingEventId === evt.id ? (
                          <div className="flex flex-col gap-2">
                            <input
                              className="input input-bordered input-sm max-w-xs"
                              placeholder="时间 (如: 1999 或 1999-01-01 12:00:00)"
                              value={editingEventDate}
                              onChange={(e) => setEditingEventDate(e.target.value)}
                            />
                            <textarea
                              className="textarea textarea-bordered textarea-sm"
                              placeholder="事件描述"
                              value={editingEventDesc}
                              onChange={(e) => setEditingEventDesc(e.target.value)}
                              rows={2}
                            />
                            <div className="flex gap-2">
                              <button
                                type="button"
                                className="btn btn-primary btn-xs"
                                onClick={() =>
                                  handleUpdateEvent(evt.id, editingEventDate, editingEventDesc)
                                }
                              >
                                保存
                              </button>
                              <button
                                type="button"
                                className="btn btn-xs"
                                onClick={() => setEditingEventId(null)}
                              >
                                取消
                              </button>
                              <button
                                type="button"
                                className="btn btn-error btn-xs"
                                onClick={() => handleDeleteEvent(evt.id)}
                              >
                                <DeleteOutlined />
                                删除
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-primary">
                                {evt.date || '时间待定'}
                              </span>
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                title="编辑"
                                aria-label="编辑时间线事件"
                                onClick={() => {
                                  setEditingEventId(evt.id)
                                  setEditingEventDate(evt.date)
                                  setEditingEventDesc(evt.description)
                                }}
                              >
                                <EditOutlined />
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs text-error"
                                title="删除"
                                aria-label="删除时间线事件"
                                onClick={() => handleDeleteEvent(evt.id)}
                              >
                                <DeleteOutlined />
                              </button>
                            </div>
                            <div className="text-base-content/70 mt-1">{evt.description}</div>
                          </div>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  )
}

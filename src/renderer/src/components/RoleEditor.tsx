import { JSX, useState, useEffect, useMemo } from 'react'
import {
  Form,
  Input,
  Button,
  Card,
  Space,
  Timeline,
  Image,
  Upload,
  message,
  Select,
  Popconfirm,
  Tooltip,
  Empty
} from 'antd'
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
} from '@ant-design/icons'
import type { UploadProps } from 'antd'
import { Role, RoleFile, RoleAttribute, RoleImage, TimelineEvent, generateImageId, generateEventId, getAttributeDisplayValue } from '../types/role'
import { Avatar } from './Avatar'

interface RoleEditorProps {
  role: Role
  roleFile: RoleFile
  rolePath: string
  onSave: (role: Role) => Promise<boolean>
  onUpdateRoleFile: (roleFile: RoleFile) => Promise<boolean>
  onSelectRole?: (role: Role) => void  // 选择其他角色
  onOpenSettings?: () => void  // 打开角色设置
  onAddRole?: () => void  // 添加新角色
}

export const RoleEditor = (props: RoleEditorProps): JSX.Element => {
  const [form] = Form.useForm()
  const [role, setRole] = useState<Role>(props.role)
  const [isSaving, setIsSaving] = useState(false)
  const [editingAttributeIndex, setEditingAttributeIndex] = useState<number | null>(null)
  const [newAttributeName, setNewAttributeName] = useState('')
  const [newAttributeValue, setNewAttributeValue] = useState('')
  const [editingEventId, setEditingEventId] = useState<string | null>(null)
  const [editingEventDate, setEditingEventDate] = useState('')
  const [editingEventDesc, setEditingEventDesc] = useState('')
  const [searchText, setSearchText] = useState('')

  // 同步外部角色变化
  useEffect(() => {
    setRole(props.role)
    form.setFieldsValue({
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
    return props.roleFile.roles.filter(r =>
      r.name.toLowerCase().includes(lowerSearch) ||
      r.code.toLowerCase().includes(lowerSearch)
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
      const values = form.getFieldsValue()
      const updatedRole: Role = {
        ...role,
        name: values.name,
        code: values.code || '',
        gender: values.gender || '',
        birthday: values.birthday || ''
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
  const uploadImage: UploadProps = {
    name: 'file',
    showUploadList: false,
    beforeUpload: async (file) => {
      const isImage = file.type.startsWith('image/')
      if (!isImage) {
        message.error('只能上传图片文件！')
        return false
      }

      const ext = file.name.split('.').pop() || 'png'
      const fileName = `${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${ext}`

      try {
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        const result = await window.api.uploadCover(props.rolePath, fileName, file)
        if (result) {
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
        }
      } catch (error) {
        message.error('图片上传失败')
        console.error(error)
      }

      return false
    }
  }

  // 删除角色图片
  const handleDeleteImage = async (imageId: string): Promise<void> => {
    const updatedRole = { ...role, images: role.images.filter(img => img.id !== imageId) }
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
  const handleUpdateEvent = async (eventId: string, date: string, description: string): Promise<void> => {
    const updatedTimeline = role.timeline.map(evt =>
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
    const updatedRole = { ...role, timeline: role.timeline.filter(evt => evt.id !== eventId) }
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
          ${isActive ? 'bg-blue-100 border border-blue-300' : 'hover:bg-gray-100'}
        `}
        onClick={() => handleSelectRole(itemRole)}
      >
        <div className='w-8 h-8 bg-gray-300 rounded-full flex items-center justify-center overflow-hidden'>
          {itemRole.avatar ? (
            <img
              src={`file://${props.rolePath}/${itemRole.avatar.replace('./', '')}`}
              alt={itemRole.name}
              className='w-full h-full object-cover'
            />
          ) : (
            <UserOutlined className='text-gray-500' />
          )}
        </div>
        <div className='flex-1 min-w-0'>
          <div className='font-medium text-sm truncate'>{itemRole.name}</div>
          {itemRole.code && (
            <div className='text-xs text-gray-500 truncate'>{itemRole.code}</div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className='h-full flex bg-gray-50' style={{ height: '100%', overflow: 'hidden' }}>
      {/* 左侧角色列表 */}
      <div className='w-64 border-r border-gray-200 flex flex-col bg-white'>
        {/* 顶部按钮区 */}
        <div className='p-2 border-b border-gray-200 flex gap-2'>
          <Button
            type='primary'
            size='small'
            icon={<PlusOutlined />}
            onClick={() => props.onAddRole?.()}
            className='flex-1'
          >
            添加角色
          </Button>
          <Button
            size='small'
            icon={<SettingOutlined />}
            onClick={() => props.onOpenSettings?.()}
          />
        </div>

        {/* 搜索框 */}
        <div className='p-2 border-b border-gray-200'>
          <Input
            placeholder='搜索角色...'
            prefix={<SearchOutlined className='text-gray-400' />}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            allowClear
          />
        </div>

        {/* 角色列表 */}
        <div className='flex-1 overflow-auto'>
          {filteredRoles.length === 0 ? (
            <Empty
              description={searchText ? '未找到匹配的角色' : '暂无角色'}
              className='mt-8'
              image={Empty.PRESENTED_IMAGE_SIMPLE}
            />
          ) : (
            <div className='p-2 space-y-1'>
              {filteredRoles.map(renderRoleItem)}
            </div>
          )}
        </div>

        {/* 角色数量 */}
        <div className='p-2 border-t border-gray-200 text-xs text-gray-500 text-center'>
          共 {props.roleFile.roles.length} 个角色
        </div>
      </div>

      {/* 右侧编辑区：宽度随窗口自适应，不再固定限宽居中 */}
      <div className='flex-1 min-w-0 overflow-y-auto max-h-full'>
        <div className='w-full p-4 xl:p-6'>
          <div className='w-full'>
            {/* 简历样式头部：宽屏左右排列，窄屏自动改为上下排列 */}
            <Card className='mb-4 shadow-sm'>
              <div className='flex flex-col gap-4 xl:flex-row xl:gap-6'>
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
                <div className='flex-1'>
                  <Form form={form} layout='vertical' className='mb-0'>
                    {/* 姓名/编码：窄屏上下堆叠，宽屏左右排列 */}
                    <div className='grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_10rem]'>
                      <Form.Item name='name' label='姓名' className='mb-2 min-w-0' rules={[{ required: true }]}>
                        <Input placeholder='请输入角色姓名' size='large' />
                      </Form.Item>
                      <Form.Item name='code' label='编码' className='mb-2'>
                        <Input placeholder='自定义编码' />
                      </Form.Item>
                    </div>

                    {/* 性别/生日：同样按可用宽度自动换列 */}
                    <div className='grid grid-cols-1 gap-4 lg:grid-cols-[8rem_minmax(0,1fr)]'>
                      <Form.Item name='gender' label='性别' className='mb-2'>
                        <Select
                          placeholder='选择性别'
                          allowClear
                          options={[
                            { label: '男', value: '男' },
                            { label: '女', value: '女' },
                            { label: '其他', value: '其他' }
                          ]}
                        />
                      </Form.Item>
                      <Form.Item name='birthday' label='生日' className='mb-2 min-w-0'>
                        <Input placeholder='如: 1999-01-01 或 1999年1月' />
                      </Form.Item>
                    </div>
                  </Form>

                  {/* 保存按钮 */}
                  <div className='mt-2'>
                    <Button
                      type='primary'
                      icon={<SaveOutlined />}
                      onClick={handleSave}
                      loading={isSaving}
                    >
                      保存基本信息
                    </Button>
                  </div>
                </div>
              </div>
            </Card>

            {/* 属性列表 */}
            <Card
              title={
                <span>
                  <UserOutlined className='mr-2' />
                  属性信息
                </span>
              }
              className='mb-4 shadow-sm'
              extra={
                <Space>
                  <Input
                    placeholder='属性名:单位'
                    value={newAttributeName}
                    onChange={(e) => setNewAttributeName(e.target.value)}
                    onPressEnter={() => handleAddAttribute(newAttributeName, newAttributeValue)}
                    style={{ width: 150 }}
                    size='small'
                  />
                  <Input
                    placeholder='属性值'
                    value={newAttributeValue}
                    onChange={(e) => setNewAttributeValue(e.target.value)}
                    onPressEnter={() => handleAddAttribute(newAttributeName, newAttributeValue)}
                    style={{ width: 120 }}
                    size='small'
                  />
                  <Button
                    type='primary'
                    size='small'
                    icon={<PlusOutlined />}
                    onClick={() => handleAddAttribute(newAttributeName, newAttributeValue)}
                  >
                    添加
                  </Button>
                </Space>
              }
            >
              {globalAttributes.length === 0 ? (
                <div className='text-gray-400 text-center py-8'>
                  请在角色设置中配置全局属性列表
                </div>
              ) : (
                // 属性网格：宽屏两列，窄屏一列，避免固定列数被挤压
                <div className='grid grid-cols-1 gap-4 xl:grid-cols-2'>
                  {globalAttributes.map((attrDef, index) => {
                    const attrName = attrDef.split(':')[0]
                    const attrUnit = attrDef.split(':')[1] || ''
                    const roleAttr = role.attributes.find(a => a.name === attrName)

                    return (
                      <div key={index} className='flex items-center gap-2 p-2 bg-gray-50 rounded'>
                        <span className='font-medium w-20'>{attrName}</span>
                        {editingAttributeIndex === index ? (
                          <Input
                            value={roleAttr?.value || ''}
                            onChange={(e) => handleUpdateAttributeValue(
                              role.attributes.findIndex(a => a.name === attrName),
                              e.target.value
                            )}
                            onBlur={() => setEditingAttributeIndex(null)}
                            onPressEnter={() => setEditingAttributeIndex(null)}
                            autoFocus
                            size='small'
                            style={{ flex: 1 }}
                          />
                        ) : (
                          <Input
                            value={getAttributeDisplayValue({ name: attrName, unit: attrUnit, value: roleAttr?.value })}
                            readOnly
                            onClick={() => setEditingAttributeIndex(index)}
                            style={{ flex: 1 }}
                            size='small'
                            className='cursor-pointer'
                          />
                        )}
                        {attrUnit && <span className='text-gray-400 text-sm'>{attrUnit}</span>}
                      </div>
                    )
                  })}
                </div>
              )}
            </Card>

            {/* 角色图片 */}
            <Card
              title='角色图片'
              className='mb-4 shadow-sm'
              extra={
                <Upload {...uploadImage}>
                  <Button type='primary' size='small' icon={<UploadOutlined />}>
                    上传图片
                  </Button>
                </Upload>
              }
            >
              {role.images.length === 0 ? (
                <div className='text-gray-400 text-center py-8'>
                  暂无图片，点击上方按钮上传
                </div>
              ) : (
                <div className='flex flex-wrap gap-4'>
                  {role.images.map(img => (
                    <div key={img.id} className='relative group'>
                      <Image
                        src={`file://${props.rolePath}/${img.path.replace('./', '')}`}
                        alt={img.name}
                        width={150}
                        height={200}
                        className='object-cover rounded'
                        style={{ objectFit: 'cover' }}
                      />
                      <div className='absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center rounded'>
                        <span className='text-white text-sm mb-2'>{img.name}</span>
                        <Popconfirm
                          title='确定删除这张图片?'
                          onConfirm={() => handleDeleteImage(img.id)}
                          okText='删除'
                          cancelText='取消'
                        >
                          <Button size='small' danger icon={<DeleteOutlined />}>
                            删除
                          </Button>
                        </Popconfirm>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* 时间线 */}
            <Card
              title={
                <span>
                  <CalendarOutlined className='mr-2' />
                  时间线
                </span>
              }
              className='mb-4 shadow-sm'
              extra={
                <Button type='primary' size='small' icon={<PlusOutlined />} onClick={handleAddTimelineEvent}>
                  添加事件
                </Button>
              }
            >
              {role.timeline.length === 0 ? (
                <div className='text-gray-400 text-center py-8'>
                  暂无时间线事件
                </div>
              ) : (
                <Timeline
                  items={role.timeline.map(evt => ({
                    key: evt.id,
                    color: 'blue',
                    children: (
                      <div className='flex items-start gap-2'>
                        {editingEventId === evt.id ? (
                          <div className='flex flex-col gap-2'>
                            <Input
                              placeholder='时间 (如: 1999 或 1999-01-01 12:00:00)'
                              value={editingEventDate}
                              onChange={(e) => setEditingEventDate(e.target.value)}
                              style={{ width: 200 }}
                              size='small'
                            />
                            <Input.TextArea
                              placeholder='事件描述'
                              value={editingEventDesc}
                              onChange={(e) => setEditingEventDesc(e.target.value)}
                              rows={2}
                              size='small'
                            />
                            <Space>
                              <Button size='small' type='primary' onClick={() => handleUpdateEvent(evt.id, editingEventDate, editingEventDesc)}>
                                保存
                              </Button>
                              <Button size='small' onClick={() => setEditingEventId(null)}>
                                取消
                              </Button>
                              <Button size='small' danger icon={<DeleteOutlined />} onClick={() => handleDeleteEvent(evt.id)}>
                                删除
                              </Button>
                            </Space>
                          </div>
                        ) : (
                          <>
                            <Space>
                              <span className='font-medium text-blue-600'>{evt.date || '时间待定'}</span>
                              <Tooltip title='编辑'>
                                <Button size='small' icon={<EditOutlined />} onClick={() => {
                                  setEditingEventId(evt.id)
                                  setEditingEventDate(evt.date)
                                  setEditingEventDesc(evt.description)
                                }} />
                              </Tooltip>
                              <Tooltip title='删除'>
                                <Button size='small' danger icon={<DeleteOutlined />} onClick={() => handleDeleteEvent(evt.id)} />
                              </Tooltip>
                            </Space>
                            <div className='text-gray-600 mt-1'>{evt.description}</div>
                          </>
                        )}
                      </div>
                    )
                  }))}
                />
              )}
            </Card>
          </div>
        </div>
      </div>
    </div>
  )
}

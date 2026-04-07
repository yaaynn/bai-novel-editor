// 角色属性定义
export interface RoleAttribute {
  name: string // 属性名
  unit?: string // 单位
  value?: string // 属性值
}

// 角色图片
export interface RoleImage {
  id: string
  name: string
  path: string // 相对路径
}

// 时间线事件
export interface TimelineEvent {
  id: string
  date: string // 支持模糊到精确，如 "1999", "1999-01", "1999-01-01", "1999-01-01 12:00:00"
  description: string
}

// 单个角色
export interface Role {
  id: string
  code: string // 用户自定义编码
  name: string
  gender?: string
  birthday?: string
  avatar?: string // 头像路径
  attributes: RoleAttribute[]
  images: RoleImage[]
  timeline: TimelineEvent[]
}

// .role 文件格式
export interface RoleFile {
  name: string
  description: string
  attributes: string[] // 全局属性定义列表，格式 "属性名:单位"
  roles: Role[]
  currentRoleId?: string // 当前编辑的角色 ID
}

// 默认属性列表
export const DEFAULT_ATTRIBUTES = [
  '身高:cm',
  '体重:kg',
  '血型:',
  '星座:',
  '民族:',
  '籍贯:',
  '职业:',
  '爱好:'
]

// 生成角色 ID
export function generateRoleId(): string {
  return `role_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`
}

// 生成图片 ID
export function generateImageId(): string {
  return `img_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`
}

// 生成时间线事件 ID
export function generateEventId(): string {
  return `evt_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`
}

// 创建默认角色
export function createDefaultRole(name: string = '新角色'): Role {
  return {
    id: generateRoleId(),
    code: '',
    name,
    gender: '',
    birthday: '',
    avatar: '',
    attributes: [],
    images: [],
    timeline: []
  }
}

// 创建默认 RoleFile
export function createDefaultRoleFile(name: string = '角色库'): RoleFile {
  return {
    name,
    description: '',
    attributes: [...DEFAULT_ATTRIBUTES],
    roles: [],
    currentRoleId: undefined
  }
}

// 根据属性名获取显示值
export function getAttributeDisplayValue(attribute: RoleAttribute): string {
  return attribute.value || '未知'
}

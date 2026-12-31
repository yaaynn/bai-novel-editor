import { JSX, useEffect, useState } from 'react'
import Icon from '@mdi/react'
import { mdiAccountOutline, mdiGenderMale, mdiGenderFemale, mdiHelp } from '@mdi/js'
import { Role } from '../types/role'

interface RoleCardProps {
  role: Role
  novelPath: string
  isSelected?: boolean
  onClick?: () => void
}

export const RoleCard = (props: RoleCardProps): JSX.Element => {
  const { role, isSelected, onClick } = props
  const [avatarUrl, setAvatarUrl] = useState<string>('')

  useEffect(() => {
    loadAvatar()
  }, [role.avatar, props.novelPath])

  const loadAvatar = async (): Promise<void> => {
    if (!role.avatar) {
      setAvatarUrl('')
      return
    }

    try {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const base64 = await window.api.readImageBase64(props.novelPath, role.avatar)
      if (base64) {
        setAvatarUrl(base64)
      }
    } catch (error) {
      console.error('加载头像失败:', error)
    }
  }

  // 性别图标
  const renderGenderIcon = (): JSX.Element => {
    if (role.gender === '男') {
      return <Icon path={mdiGenderMale} size={0.65} className="text-info" aria-hidden />
    } else if (role.gender === '女') {
      return <Icon path={mdiGenderFemale} size={0.65} className="text-secondary" aria-hidden />
    }
    return <Icon path={mdiHelp} size={0.65} className="text-ai-muted" aria-hidden />
  }

  return (
    <div
      className={`flex gap-3 p-3 border rounded-lg cursor-pointer transition-colors ${
        isSelected
          ? 'border-primary bg-primary/10'
          : 'border-ai-border bg-ai-surface hover:border-primary/40 hover:bg-ai-surface-muted'
      }`}
      onClick={onClick}
    >
      {/* 头像 */}
      <div className="shrink-0">
        <div className="flex h-20 w-16 items-center justify-center overflow-hidden rounded border border-ai-border bg-ai-surface-muted">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt="头像"
              className="w-full h-full object-cover"
              width={64}
              height={80}
            />
          ) : (
            <Icon path={mdiAccountOutline} size={1} className="text-ai-muted" aria-hidden />
          )}
        </div>
      </div>

      {/* 信息 */}
      <div className="flex-1 min-w-0">
        {/* 姓名 */}
        <div className="truncate font-medium text-ai-text-strong">{role.name || '未命名'}</div>

        {/* 性别 */}
        <div className="mt-1 flex items-center gap-1 text-sm text-ai-muted">
          {renderGenderIcon()}
          <span>{role.gender || '未知'}</span>
        </div>

        {/* 生日 */}
        <div className="mt-1 text-sm text-ai-muted">生日: {role.birthday || '未知'}</div>

        {/* 编码 */}
        {role.code && <div className="mt-1 font-mono text-xs text-ai-muted">#{role.code}</div>}
      </div>
    </div>
  )
}

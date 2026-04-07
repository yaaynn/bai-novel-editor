import { useEffect, useState } from 'react'
import { Image } from 'antd'
import { UserOutlined, ManOutlined, WomanOutlined, QuestionOutlined } from '@ant-design/icons'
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
      return <ManOutlined className='text-blue-500' />
    } else if (role.gender === '女') {
      return <WomanOutlined className='text-pink-500' />
    }
    return <QuestionOutlined className='text-gray-400' />
  }

  return (
    <div
      className={`flex gap-3 p-3 border rounded-lg cursor-pointer transition-colors ${
        isSelected
          ? 'border-cyan-500 bg-cyan-50'
          : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50'
      }`}
      onClick={onClick}
    >
      {/* 头像 */}
      <div className='flex-shrink-0'>
        <div className='w-16 h-20 border border-gray-200 rounded overflow-hidden bg-gray-50 flex items-center justify-center'>
          {avatarUrl ? (
            <Image
              src={avatarUrl}
              alt='头像'
              className='w-full h-full object-cover'
              preview={false}
              width={64}
              height={80}
            />
          ) : (
            <UserOutlined style={{ fontSize: 24 }} className='text-gray-300' />
          )}
        </div>
      </div>

      {/* 信息 */}
      <div className='flex-1 min-w-0'>
        {/* 姓名 */}
        <div className='font-medium text-gray-800 truncate'>{role.name || '未命名'}</div>

        {/* 性别 */}
        <div className='flex items-center gap-1 text-sm text-gray-600 mt-1'>
          {renderGenderIcon()}
          <span>{role.gender || '未知'}</span>
        </div>

        {/* 生日 */}
        <div className='text-sm text-gray-500 mt-1'>
          生日: {role.birthday || '未知'}
        </div>

        {/* 编码 */}
        {role.code && (
          <div className='text-xs text-gray-400 mt-1 font-mono'>
            #{role.code}
          </div>
        )}
      </div>
    </div>
  )
}

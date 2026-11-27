import { JSX, useEffect, useState } from 'react'
import { Upload, Button, message, Image } from 'antd'
import { UploadOutlined, DeleteOutlined } from '@ant-design/icons'
import type { UploadProps } from 'antd'

interface AvatarProps {
  novelPath: string
  avatarPath?: string
  onChange: (path: string) => void
  size?: number
}

export const Avatar = (props: AvatarProps): JSX.Element => {
  const [avatarUrl, setAvatarUrl] = useState<string>('')
  const size = props.size || 120

  // 加载头像
  useEffect(() => {
    loadAvatar()
  }, [props.avatarPath, props.novelPath])

  const loadAvatar = async (): Promise<void> => {
    if (!props.avatarPath) {
      setAvatarUrl('')
      return
    }

    try {
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const base64 = await window.api.readImageBase64(props.novelPath, props.avatarPath)
      if (base64) {
        setAvatarUrl(base64)
      } else {
        setAvatarUrl('')
      }
    } catch (error) {
      console.error('加载头像失败:', error)
      setAvatarUrl('')
    }
  }

  // 上传头像
  const uploadProps: UploadProps = {
    name: 'file',
    showUploadList: false,
    beforeUpload: async (file) => {
      const isImage = file.type.startsWith('image/')
      if (!isImage) {
        message.error('只能上传图片文件！')
        return false
      }

      const fileSizeMB = file.size / 1024 / 1024
      if (fileSizeMB > 5) {
        message.warning(`图片大小为 ${fileSizeMB.toFixed(2)} MB，建议不超过 5MB`)
      }

      const ext = file.name.split('.').pop() || 'png'
      const fileName = `avatar.${ext}`

      try {
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        const result = await window.api.uploadCover(props.novelPath, fileName, file)
        if (result) {
          props.onChange(result)
          message.success('头像上传成功')
        } else {
          message.error('头像上传失败')
        }
      } catch (error) {
        message.error('头像上传失败')
        console.error(error)
      }

      return false
    }
  }

  // 删除头像
  const handleDelete = (): void => {
    props.onChange('')
    setAvatarUrl('')
  }

  return (
    <div className='flex flex-col items-center gap-2'>
      <div
        className='border border-gray-200 rounded overflow-hidden bg-gray-50 flex items-center justify-center'
        style={{ width: size, height: size * 1.3 }}
      >
        {avatarUrl ? (
          <Image
            src={avatarUrl}
            alt='头像'
            className='w-full h-full object-cover'
            preview={{ mask: <span>点击查看</span> }}
          />
        ) : (
          <span className='text-gray-400 text-sm text-center px-2'>暂无头像</span>
        )}
      </div>
      <div className='flex gap-1'>
        <Upload {...uploadProps}>
          <Button size='small' icon={<UploadOutlined />}>
            {avatarUrl ? '更换' : '上传'}
          </Button>
        </Upload>
        {avatarUrl && (
          <Button size='small' danger icon={<DeleteOutlined />} onClick={handleDelete}>
            删除
          </Button>
        )}
      </div>
    </div>
  )
}

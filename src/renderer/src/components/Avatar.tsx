import { JSX, useEffect, useRef, useState } from 'react'
import { ModalDialog } from './ModalDialog'
import { message } from './notifications'

interface AvatarProps {
  novelPath: string
  avatarPath?: string
  onChange: (path: string) => void
  size?: number
}

export const Avatar = (props: AvatarProps): JSX.Element => {
  const [avatarUrl, setAvatarUrl] = useState<string>('')
  const [previewOpen, setPreviewOpen] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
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
  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    if (!file.type.startsWith('image/')) {
      message.error('只能上传图片文件！')
      return
    }

    const fileSizeMB = file.size / 1024 / 1024
    if (fileSizeMB > 5) {
      message.warning(`图片大小为 ${fileSizeMB.toFixed(2)} MB，建议不超过 5MB`)
    }

    const ext = file.name.split('.').pop() || 'png'
    const fileName = `avatar.${ext}`

    try {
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
  }

  // 删除头像
  const handleDelete = (): void => {
    props.onChange('')
    setAvatarUrl('')
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <div
        className="flex items-center justify-center overflow-hidden rounded border border-ai-border bg-ai-surface"
        style={{ width: size, height: size * 1.3 }}
      >
        {avatarUrl ? (
          <button
            type="button"
            className="group relative h-full w-full cursor-zoom-in"
            onClick={() => setPreviewOpen(true)}
            aria-label="预览头像"
          >
            <img src={avatarUrl} alt="头像" className="h-full w-full object-cover" />
            <span className="absolute inset-0 flex items-center justify-center bg-black/0 text-sm text-white opacity-0 transition group-hover:bg-black/40 group-hover:opacity-100">
              点击查看
            </span>
          </button>
        ) : (
          <span className="px-2 text-center text-sm text-ai-muted">暂无头像</span>
        )}
      </div>
      <div className="flex gap-1">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          aria-label="上传头像文件"
          onChange={(event) => void handleFileChange(event)}
        />
        <button type="button" className="btn btn-sm" onClick={() => fileInputRef.current?.click()}>
          <span className="mdi mdi-upload" aria-hidden="true" />
          {avatarUrl ? '更换' : '上传'}
        </button>
        {avatarUrl && (
          <button type="button" className="btn btn-error btn-outline btn-sm" onClick={handleDelete}>
            <span className="mdi mdi-delete" aria-hidden="true" />
            删除
          </button>
        )}
      </div>
      <ModalDialog open={previewOpen} title="头像预览" onClose={() => setPreviewOpen(false)}>
        <img
          src={avatarUrl}
          alt="头像预览"
          className="mx-auto max-h-[70vh] max-w-full object-contain"
        />
      </ModalDialog>
    </div>
  )
}

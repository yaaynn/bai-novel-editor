import { JSX, useEffect, useRef, useState } from 'react'
import { ModalDialog } from './ModalDialog'
import { message } from './notifications'
import {
  ChapterFile,
  ChapterNumbering,
  isValidChapterNumberTemplate,
  normalizeChapterNumbering
} from '../types/novel'

interface NovelSettingsFormData {
  name: string
  description: string
  author: string
  chapterNumbering: ChapterNumbering
}

const EMPTY_FORM: NovelSettingsFormData = {
  name: '',
  description: '',
  author: '',
  chapterNumbering: { scope: 'novel', format: 'arabic' }
}

interface NovelSettingsProps {
  open: boolean
  chapterFilePath: string
  onClose: () => void
  onSave: (data: ChapterFile) => Promise<boolean>
}

export const NovelSettings = (props: NovelSettingsProps): JSX.Element => {
  const [formData, setFormData] = useState<NovelSettingsFormData>(EMPTY_FORM)
  const [validationErrors, setValidationErrors] = useState<{ name?: string; template?: string }>({})
  const [isSaving, setIsSaving] = useState(false)
  const [coverUrl, setCoverUrl] = useState<string>('')
  const [coverFileName, setCoverFileName] = useState<string>('')
  const [novelPath, setNovelPath] = useState<string>('')
  const [coverPreviewOpen, setCoverPreviewOpen] = useState(false)
  const coverInputRef = useRef<HTMLInputElement>(null)

  // 加载小说数据
  useEffect(() => {
    if (props.open) {
      loadNovelData()
    }
  }, [props.open, props.chapterFilePath])

  const loadNovelData = async (): Promise<void> => {
    try {
      // 获取小说文件夹路径
      const path = props.chapterFilePath.replace('/.chapter', '')
      setNovelPath(path)

      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const content = await window.api.readFile(props.chapterFilePath)
      const data = JSON.parse(content) as ChapterFile
      setFormData({
        name: data.name ?? '',
        description: data.description ?? '',
        author: data.author ?? '',
        chapterNumbering: normalizeChapterNumbering(data.chapterNumbering)
      })
      setValidationErrors({})

      // 设置封面 - 通过主进程读取图片
      if (data.cover) {
        setCoverFileName(data.cover)
        // 通过主进程读取图片并获取 base64
        const base64 = await window.api.readImageBase64(path, data.cover)
        setCoverUrl(base64 || '')
      } else {
        setCoverUrl('')
        setCoverFileName('')
      }
    } catch (error) {
      message.error('加载小说信息失败')
      console.error(error)
    }
  }

  // 保存小说数据
  const handleSave = async (): Promise<void> => {
    const errors: typeof validationErrors = {}
    if (!formData.name.trim()) errors.name = '请输入小说名称'
    if (
      formData.chapterNumbering.format === 'custom' &&
      !isValidChapterNumberTemplate(formData.chapterNumbering.template?.trim() ?? '')
    ) {
      errors.template = '模板必须包含 {n} 占位符'
    }
    setValidationErrors(errors)
    if (Object.keys(errors).length > 0) return

    setIsSaving(true)
    try {
      // 读取现有 .chapter 内容，保留 volumes / currentChapterId 等非表单字段，
      // 避免保存设置时把章节结构覆盖为空
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const raw = await window.api.readFile(props.chapterFilePath)
      const existing = JSON.parse(raw) as ChapterFile
      const numbering = normalizeChapterNumbering(formData.chapterNumbering)
      if (numbering.format === 'custom') {
        const template = numbering.template?.trim() ?? ''
        if (!isValidChapterNumberTemplate(template)) {
          message.error('自定义模板必须包含 {n} 编号占位符')
          return
        }
        numbering.template = template
      } else {
        delete numbering.template
      }

      const success = await props.onSave({
        ...existing,
        name: formData.name.trim(),
        description: formData.description || '',
        author: formData.author || '',
        cover: coverFileName || '',
        chapterNumbering: numbering
      })

      if (success) {
        message.success('保存成功')
        props.onClose()
      } else {
        message.error('保存失败')
      }
    } catch (error) {
      console.error('保存失败:', error)
      message.error('保存失败')
    } finally {
      setIsSaving(false)
    }
  }

  // 上传封面
  const handleCoverUpload = async (event: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const isImage = file.type.startsWith('image/')
    if (!isImage) {
      message.error('只能上传图片文件！')
      return
    }

    const fileSizeMB = file.size / 1024 / 1024
    if (fileSizeMB > 5) {
      message.warning(
        `图片大小为 ${fileSizeMB.toFixed(2)} MB。建议不超过 5MB，否则在云同步时可能会消耗大量空间且可能无法上传。`
      )
    }

    const ext = file.name.split('.').pop() || 'png'
    const fileName = `cover.${ext}`
    try {
      const result = await window.api.uploadCover(novelPath, fileName, file)
      if (result) {
        const relativePath = `./covers/${fileName}`
        setCoverFileName(relativePath)
        const base64 = await window.api.readImageBase64(novelPath, relativePath)
        setCoverUrl(base64 || '')
        message.success('封面上传成功')
      } else {
        message.error('封面上传失败')
      }
    } catch (error) {
      message.error('封面上传失败')
      console.error(error)
    }
  }

  // 删除封面
  const handleDeleteCover = (): void => {
    setCoverUrl('')
    setCoverFileName('')
  }

  // 关闭时重置表单
  const handleClose = (): void => {
    setFormData(EMPTY_FORM)
    setValidationErrors({})
    setCoverUrl('')
    setCoverFileName('')
    setNovelPath('')
    setCoverPreviewOpen(false)
    props.onClose()
  }

  const updateNumbering = (patch: Partial<ChapterNumbering>): void => {
    setFormData((prev) => ({
      ...prev,
      chapterNumbering: { ...prev.chapterNumbering, ...patch }
    }))
    if (patch.template !== undefined) {
      setValidationErrors((prev) => ({ ...prev, template: undefined }))
    }
  }

  return (
    <ModalDialog
      title="小说设置"
      open={props.open}
      onClose={handleClose}
      footer={
        <>
          <button type="button" className="btn btn-sm" onClick={handleClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => void handleSave()}
            disabled={isSaving}
          >
            {isSaving ? (
              <span className="loading loading-spinner loading-xs" />
            ) : (
              <span className="mdi mdi-content-save-outline" aria-hidden="true" />
            )}
            保存
          </button>
        </>
      }
      width={600}
    >
      <div className="mt-4 space-y-3">
        {/* 封面预览 */}
        <div>
          <label className="mb-1 block text-sm font-medium">封面</label>
          <div className="flex items-start gap-4">
            <div className="flex h-44 w-32 items-center justify-center overflow-hidden rounded border border-ai-border bg-ai-surface-muted">
              {coverUrl ? (
                <button
                  type="button"
                  className="h-full w-full"
                  aria-label="预览封面"
                  onClick={() => setCoverPreviewOpen(true)}
                >
                  <img src={coverUrl} alt="封面" className="h-full w-full object-cover" />
                </button>
              ) : (
                <span className="text-sm text-ai-muted">暂无封面</span>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <input
                ref={coverInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                aria-label="上传封面文件"
                onChange={(event) => void handleCoverUpload(event)}
              />
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => coverInputRef.current?.click()}
              >
                <span className="mdi mdi-upload" aria-hidden="true" />
                上传封面
              </button>
              {coverUrl && (
                <button
                  type="button"
                  className="btn btn-error btn-outline btn-sm"
                  onClick={handleDeleteCover}
                >
                  <span className="mdi mdi-delete-outline" aria-hidden="true" />
                  删除封面
                </button>
              )}
              <p className="mt-2 text-xs text-ai-muted">
                支持 JPG、PNG 等图片格式
                <br />
                建议不超过 5MB（云同步更省空间）
              </p>
            </div>
          </div>
        </div>

        {/* 小说名称 */}
        <label className="block">
          <span className="mb-1 block text-sm font-medium">小说名称</span>
          <input
            className={`input input-sm w-full ${validationErrors.name ? 'input-error' : ''}`}
            aria-label="小说名称"
            placeholder="请输入小说名称"
            maxLength={100}
            value={formData.name}
            onChange={(event) => {
              setFormData((prev) => ({ ...prev, name: event.target.value }))
              setValidationErrors((prev) => ({ ...prev, name: undefined }))
            }}
          />
          <div className="mt-1 flex justify-between text-xs text-ai-muted">
            {validationErrors.name && <span className="text-error">{validationErrors.name}</span>}
            <span className="ml-auto">{formData.name.length}/100</span>
          </div>
        </label>

        {/* 作者 */}
        <label className="block">
          <span className="mb-1 block text-sm font-medium">作者</span>
          <input
            className="input input-sm w-full"
            aria-label="作者"
            placeholder="请输入作者名称"
            maxLength={50}
            value={formData.author}
            onChange={(event) => setFormData((prev) => ({ ...prev, author: event.target.value }))}
          />
          <span className="mt-1 block text-right text-xs text-ai-muted">
            {formData.author.length}/50
          </span>
        </label>

        {/* 简介 */}
        <label className="block">
          <span className="mb-1 block text-sm font-medium">简介</span>
          <textarea
            className="textarea textarea-sm w-full"
            aria-label="简介"
            placeholder="请输入小说简介"
            rows={4}
            maxLength={500}
            value={formData.description}
            onChange={(event) =>
              setFormData((prev) => ({ ...prev, description: event.target.value }))
            }
          />
          <span className="mt-1 block text-right text-xs text-ai-muted">
            {formData.description.length}/500
          </span>
        </label>

        <div className="mb-2 text-sm font-medium text-base-content">章节编号</div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-sm font-medium">编号范围</span>
            <select
              className="select select-sm w-full"
              aria-label="编号范围"
              value={formData.chapterNumbering.scope}
              onChange={(event) =>
                updateNumbering({ scope: event.target.value as ChapterNumbering['scope'] })
              }
            >
              <option value="novel">全书连续</option>
              <option value="volume">每卷从1开始</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">数字格式</span>
            <select
              className="select select-sm w-full"
              aria-label="数字格式"
              value={formData.chapterNumbering.format}
              onChange={(event) =>
                updateNumbering({ format: event.target.value as ChapterNumbering['format'] })
              }
            >
              <option value="arabic">阿拉伯数字（第1章）</option>
              <option value="chinese-lower">简体中文（第一章）</option>
              <option value="chinese-upper">大写中文（第壹章）</option>
              <option value="roman">罗马数字（第I章）</option>
              <option value="custom">自定义模板</option>
            </select>
          </label>
        </div>

        {formData.chapterNumbering.format === 'custom' && (
          <label className="block">
            <span className="mb-1 block text-sm font-medium">自定义模板</span>
            <input
              className={`input input-sm w-full ${validationErrors.template ? 'input-error' : ''}`}
              aria-label="自定义模板"
              placeholder="例如：第{n}章"
              value={formData.chapterNumbering.template ?? ''}
              onChange={(event) => updateNumbering({ template: event.target.value })}
            />
            <span className="mt-1 block text-xs text-ai-muted">
              使用 {'{n}'} 表示章节序号，例如：第{'{n}'}章、Chapter {'{n}'}、{'{n}'}话
            </span>
            {validationErrors.template && (
              <span className="mt-1 block text-xs text-error">{validationErrors.template}</span>
            )}
          </label>
        )}
      </div>
      <ModalDialog
        open={coverPreviewOpen}
        title="封面预览"
        onClose={() => setCoverPreviewOpen(false)}
      >
        {/* 无封面时 coverUrl 为空字符串，渲染 src="" 会触发浏览器整页重载警告 */}
        {coverUrl ? (
          <img
            src={coverUrl}
            alt="封面预览"
            className="mx-auto max-h-[70vh] max-w-full object-contain"
          />
        ) : (
          <span className="text-sm text-ai-muted">暂无封面</span>
        )}
      </ModalDialog>
    </ModalDialog>
  )
}

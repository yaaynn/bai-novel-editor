import { JSX, useEffect, useState } from 'react'
import { Modal, Form, Input, Button, Upload, message, Image, Space, Select } from 'antd'
import { UploadOutlined, SaveOutlined, DeleteOutlined } from '@ant-design/icons'
import type { UploadProps } from 'antd'
import {
  ChapterFile,
  isValidChapterNumberTemplate,
  normalizeChapterNumbering
} from '../types/novel'

interface NovelSettingsProps {
  open: boolean
  chapterFilePath: string
  onClose: () => void
  onSave: (data: ChapterFile) => Promise<boolean>
}

export const NovelSettings = (props: NovelSettingsProps): JSX.Element => {
  const [form] = Form.useForm<ChapterFile>()
  const chapterNumberFormat = Form.useWatch(['chapterNumbering', 'format'], form)
  const [isSaving, setIsSaving] = useState(false)
  const [coverUrl, setCoverUrl] = useState<string>('')
  const [coverFileName, setCoverFileName] = useState<string>('')
  const [novelPath, setNovelPath] = useState<string>('')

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
      form.setFieldsValue({
        name: data.name,
        description: data.description,
        author: data.author,
        chapterNumbering: normalizeChapterNumbering(data.chapterNumbering)
      })

      // 设置封面 - 通过主进程读取图片
      if (data.cover) {
        setCoverFileName(data.cover)
        // 通过主进程读取图片并获取 base64
        const base64 = await window.api.readImageBase64(path, data.cover)
        if (base64) {
          setCoverUrl(base64)
        }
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
    try {
      const values = await form.validateFields()
      setIsSaving(true)

      // 读取现有 .chapter 内容，保留 volumes / currentChapterId 等非表单字段，
      // 避免保存设置时把章节结构覆盖为空
      // eslint-disable-next-line @typescript-eslint/ban-ts-comment
      // @ts-ignore
      const raw = await window.api.readFile(props.chapterFilePath)
      const existing = JSON.parse(raw) as ChapterFile
      const numbering = normalizeChapterNumbering(values.chapterNumbering)
      if (numbering.format === 'custom') {
        const template = numbering.template?.trim() ?? ''
        if (!isValidChapterNumberTemplate(template)) {
          message.error('自定义模板必须包含 {n} 编号占位符')
          setIsSaving(false)
          return
        }
        numbering.template = template
      } else {
        delete numbering.template
      }

      const success = await props.onSave({
        ...existing,
        name: values.name,
        description: values.description || '',
        author: values.author || '',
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
    } finally {
      setIsSaving(false)
    }
  }

  // 上传封面
  const uploadProps: UploadProps = {
    name: 'file',
    showUploadList: false,
    beforeUpload: async (file) => {
      const isImage = file.type.startsWith('image/')
      if (!isImage) {
        message.error('只能上传图片文件！')
        return false
      }

      // 检查文件大小，超过 5MB 给出警告
      const fileSizeMB = file.size / 1024 / 1024
      if (fileSizeMB > 5) {
        message.warning(`图片大小为 ${fileSizeMB.toFixed(2)} MB。建议不超过 5MB，否则在云同步时可能会消耗大量空间且可能无法上传。`)
      }

      const ext = file.name.split('.').pop() || 'png'
      const fileName = `cover.${ext}`

      try {
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        const result = await window.api.uploadCover(novelPath, fileName, file)
        if (result) {
          // 保存相对路径到 .chapter 文件
          const relativePath = `./covers/${fileName}`
          setCoverFileName(relativePath)
          // 通过主进程读取图片并获取 base64 用于预览
          const base64 = await window.api.readImageBase64(novelPath, relativePath)
          if (base64) {
            setCoverUrl(base64)
          }
          message.success('封面上传成功')
        } else {
          message.error('封面上传失败')
        }
      } catch (error) {
        message.error('封面上传失败')
        console.error(error)
      }

      return false // 阻止默认上传
    }
  }

  // 删除封面
  const handleDeleteCover = (): void => {
    setCoverUrl('')
    setCoverFileName('')
  }

  // 关闭时重置表单
  const handleClose = (): void => {
    form.resetFields()
    setCoverUrl('')
    setCoverFileName('')
    setNovelPath('')
    props.onClose()
  }

  return (
    <Modal
      title='小说设置'
      open={props.open}
      onCancel={handleClose}
      footer={
        <Space>
          <Button onClick={handleClose}>取消</Button>
          <Button type='primary' icon={<SaveOutlined />} onClick={handleSave} loading={isSaving}>
            保存
          </Button>
        </Space>
      }
      width={600}
      destroyOnClose
    >
      <Form form={form} layout='vertical' className='mt-4'>
        {/* 封面预览 */}
        <Form.Item label='封面'>
          <div className='flex items-start gap-4'>
            <div className='w-32 h-44 border border-gray-200 rounded overflow-hidden bg-gray-50 flex items-center justify-center'>
              {coverUrl ? (
                <Image src={coverUrl} alt='封面' className='w-full h-full object-cover' />
              ) : (
                <span className='text-gray-400 text-sm'>暂无封面</span>
              )}
            </div>
            <div className='flex flex-col gap-2'>
              <Upload {...uploadProps}>
                <Button icon={<UploadOutlined />}>上传封面</Button>
              </Upload>
              {coverUrl && (
                <Button danger icon={<DeleteOutlined />} onClick={handleDeleteCover}>
                  删除封面
                </Button>
              )}
              <p className='text-xs text-gray-400 mt-2'>
                支持 JPG、PNG 等图片格式<br />
                建议不超过 5MB（云同步更省空间）
              </p>
            </div>
          </div>
        </Form.Item>

        {/* 小说名称 */}
        <Form.Item
          name='name'
          label='小说名称'
          rules={[{ required: true, message: '请输入小说名称' }]}
        >
          <Input placeholder='请输入小说名称' maxLength={100} showCount />
        </Form.Item>

        {/* 作者 */}
        <Form.Item name='author' label='作者'>
          <Input placeholder='请输入作者名称' maxLength={50} showCount />
        </Form.Item>

        {/* 简介 */}
        <Form.Item name='description' label='简介'>
          <Input.TextArea
            placeholder='请输入小说简介'
            rows={4}
            maxLength={500}
            showCount
          />
        </Form.Item>

        <div className='mb-2 text-sm font-medium text-base-content'>章节编号</div>
        <div className='grid grid-cols-2 gap-3'>
          <Form.Item
            name={['chapterNumbering', 'scope']}
            label='编号范围'
            initialValue='novel'
          >
            <Select
              options={[
                { value: 'novel', label: '全书连续' },
                { value: 'volume', label: '每卷从1开始' }
              ]}
            />
          </Form.Item>

          <Form.Item
            name={['chapterNumbering', 'format']}
            label='数字格式'
            initialValue='chinese-lower'
          >
            <Select
              options={[
                { value: 'arabic', label: '阿拉伯数字（第1章）' },
                { value: 'chinese-lower', label: '简体中文（第一章）' },
                { value: 'chinese-upper', label: '大写中文（第壹章）' },
                { value: 'roman', label: '罗马数字（第I章）' },
                { value: 'custom', label: '自定义模板' }
              ]}
            />
          </Form.Item>
        </div>

        {chapterNumberFormat === 'custom' && (
          <Form.Item
            name={['chapterNumbering', 'template']}
            label='自定义模板'
            extra='使用 {n} 表示章节序号，例如：第{n}章、Chapter {n}、{n}话'
            rules={[
              {
                validator: (_, value: string | undefined) =>
                  isValidChapterNumberTemplate(value ?? '')
                    ? Promise.resolve()
                    : Promise.reject(new Error('模板必须包含 {n} 占位符'))
              }
            ]}
          >
            <Input placeholder='例如：第{n}章' />
          </Form.Item>
        )}
      </Form>
    </Modal>
  )
}

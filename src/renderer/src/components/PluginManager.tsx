import { JSX } from 'react'
import { Alert, Button, Empty, Modal, Space, Switch, Tag } from 'antd'
import {
  FolderOpenOutlined,
  PlusOutlined,
  ReloadOutlined
} from '@ant-design/icons'
import type { PluginDescriptor, PluginPermission } from '../../../utils/plugins'
import { PLUGIN_PERMISSION_LABELS } from '../../../utils/plugins'
import { usePlugins } from '../providers/plugin-context'
import { useCore } from '../providers/CoreProvider'

interface PluginManagerProps {
  /** 是否显示管理器 */
  open: boolean
  /** 关闭管理器 */
  onClose: () => void
}

/** 权限标签颜色：方便快速识别能力范围 */
const PERMISSION_COLORS: Record<PluginPermission, string> = {
  'editor.read': 'blue',
  'editor.insert': 'cyan',
  notify: 'orange',
  storage: 'default'
}

/**
 * 插件管理器：展示已发现插件、目录、权限与错误，支持启用/禁用与打开插件。
 * 只从列表移除外部目录，不会删除磁盘上的插件文件。
 */
export const PluginManager = (props: PluginManagerProps): JSX.Element => {
  const { core } = useCore()
  const {
    plugins,
    roots,
    defaultRoot,
    loading,
    refresh,
    setEnabled,
    addRoot,
    removeRoot,
    openDirectory
  } = usePlugins()

  /** 打开插件：交给底部工具栏创建标签页 */
  const handleOpenPlugin = (plugin: PluginDescriptor): void => {
    if (!plugin.enabled || plugin.error) return
    core.bus.emit('top-toolbar:window:open', {
      key: `plugin:${plugin.id}`,
      name: plugin.name
    })
    props.onClose()
  }

  /** 移除外部插件目录：先确认，避免误操作 */
  const handleRemoveRoot = (root: string): void => {
    Modal.confirm({
      title: '移除插件目录',
      content: '只从列表中移除该目录，不会删除磁盘上的插件文件。确定继续吗？',
      okText: '移除',
      cancelText: '取消',
      onOk: () => removeRoot(root)
    })
  }

  return (
    <Modal
      open={props.open}
      title='插件管理'
      width={760}
      onCancel={props.onClose}
      footer={<Button onClick={props.onClose}>关闭</Button>}
      styles={{ body: { maxHeight: '70vh', overflowY: 'auto' } }}
    >
      <div className='flex flex-col gap-4'>
        <Alert
          type='warning'
          showIcon
          message='插件由第三方提供，请只安装可信插件'
          description='插件页面运行在沙箱中，只能使用清单声明的权限。首次加载前建议先确认插件来源。'
        />

        {/* 插件目录 */}
        <section className='rounded-md border border-gray-200 p-3'>
          <div className='mb-2 flex flex-wrap items-center justify-between gap-2'>
            <div className='text-sm font-medium text-gray-700'>插件目录</div>
            <Space size='small'>
              <Button
                size='small'
                icon={<PlusOutlined />}
                loading={loading}
                onClick={() => void addRoot()}
              >
                添加目录
              </Button>
              <Button
                size='small'
                icon={<ReloadOutlined />}
                loading={loading}
                onClick={() => void refresh()}
              >
                重新扫描
              </Button>
              <Button
                size='small'
                icon={<FolderOpenOutlined />}
                onClick={() => void openDirectory()}
              >
                打开默认目录
              </Button>
            </Space>
          </div>

          <div className='flex flex-col gap-1'>
            {roots.map((root) => (
              <div key={root} className='flex items-center gap-2 text-xs text-gray-500'>
                <span className='min-w-0 flex-1 break-all font-mono'>{root}</span>
                {root === defaultRoot ? (
                  <Tag color='blue'>默认</Tag>
                ) : (
                  <Button type='link' danger size='small' onClick={() => handleRemoveRoot(root)}>
                    移除
                  </Button>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* 插件列表 */}
        <section className='flex flex-col gap-2'>
          {plugins.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description='尚未发现插件。把插件文件夹放入默认目录，或添加外部插件目录后重新扫描。'
            />
          ) : (
            plugins.map((plugin) => (
              <div key={plugin.id} className='rounded-md border border-gray-200 p-3'>
                <div className='flex items-start justify-between gap-3'>
                  <div className='min-w-0 flex-1'>
                    <div className='flex flex-wrap items-center gap-2'>
                      <span className='font-medium text-gray-800'>{plugin.name}</span>
                      <Tag>{plugin.version}</Tag>
                      {plugin.error ? <Tag color='red'>不可用</Tag> : null}
                    </div>

                    {plugin.description ? (
                      <div className='mt-1 text-xs text-gray-500'>{plugin.description}</div>
                    ) : null}

                    <div className='mt-1 flex flex-wrap gap-1'>
                      {plugin.permissions.length === 0 ? (
                        <span className='text-[11px] text-gray-400'>未申请额外权限</span>
                      ) : (
                        plugin.permissions.map((permission) => (
                          <Tag key={permission} color={PERMISSION_COLORS[permission]}>
                            {PLUGIN_PERMISSION_LABELS[permission]}
                          </Tag>
                        ))
                      )}
                    </div>

                    {plugin.error ? (
                      <div className='mt-1 text-xs text-red-500'>{plugin.error}</div>
                    ) : null}

                    <div className='mt-1 break-all font-mono text-[11px] text-gray-400'>
                      {plugin.directory}
                    </div>
                  </div>

                  <div className='flex shrink-0 flex-col items-end gap-2'>
                    <Switch
                      size='small'
                      checked={plugin.enabled}
                      disabled={Boolean(plugin.error)}
                      onChange={(checked) => void setEnabled(plugin.id, checked)}
                    />
                    <Space size='small'>
                      <Button
                        size='small'
                        type='primary'
                        disabled={!plugin.enabled || Boolean(plugin.error)}
                        onClick={() => handleOpenPlugin(plugin)}
                      >
                        打开
                      </Button>
                      <Button
                        size='small'
                        icon={<FolderOpenOutlined />}
                        onClick={() => void openDirectory(plugin.directory)}
                      >
                        目录
                      </Button>
                    </Space>
                  </div>
                </div>
              </div>
            ))
          )}
        </section>
      </div>
    </Modal>
  )
}

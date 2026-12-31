import { useState, type JSX } from 'react'
import Icon from '@mdi/react'
import { mdiFolderOpenOutline, mdiPlus, mdiRefresh } from '@mdi/js'
import type { PluginDescriptor, PluginPermission } from '../../../utils/plugins'
import { PLUGIN_PERMISSION_LABELS } from '../../../utils/plugins'
import { usePlugins } from '../providers/plugin-context'
import { useCore } from '../providers/CoreProvider'
import { ModalDialog } from './ModalDialog'

interface PluginManagerProps {
  /** 是否显示管理器 */
  open: boolean
  /** 关闭管理器 */
  onClose: () => void
}

/** 权限标签颜色：方便快速识别能力范围 */
const PERMISSION_COLORS: Record<PluginPermission, string> = {
  'editor.read': 'badge-info',
  'editor.insert': 'badge-secondary',
  notify: 'badge-warning',
  storage: 'badge-ghost'
}

/**
 * 插件管理器：展示已发现插件、目录、权限与错误，支持启用/禁用与打开插件。
 * 只从列表移除外部目录，不会删除磁盘上的插件文件。
 */
export const PluginManager = (props: PluginManagerProps): JSX.Element => {
  const { core } = useCore()
  const [confirmRoot, setConfirmRoot] = useState<string | null>(null)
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

  const handleRemoveRoot = async (): Promise<void> => {
    if (!confirmRoot) return
    await removeRoot(confirmRoot)
    setConfirmRoot(null)
  }

  return (
    <>
    <ModalDialog
      open={props.open}
      title='插件管理'
      width={760}
      onClose={props.onClose}
      footer={<button type='button' className='btn btn-sm' onClick={props.onClose}>关闭</button>}
      bodyClassName='max-h-[70vh] overflow-y-auto'
    >
      <div className='flex flex-col gap-4'>
        <div className='alert alert-warning'>
          <div>
            <div className='font-semibold'>插件由第三方提供，请只安装可信插件</div>
            <div className='text-sm'>插件页面运行在沙箱中，只能使用清单声明的权限。首次加载前建议先确认插件来源。</div>
          </div>
        </div>

        {/* 插件目录 */}
        <section className='rounded-md border border-base-300 p-3'>
          <div className='mb-2 flex flex-wrap items-center justify-between gap-2'>
            <div className='text-sm font-medium text-base-content'>插件目录</div>
            <div className='flex flex-wrap gap-2'>
              <button
                type='button'
                className='btn btn-sm'
                disabled={loading}
                onClick={() => void addRoot()}
              >
                {loading ? <span className='loading loading-spinner loading-xs' /> : <Icon path={mdiPlus} size={0.7} aria-hidden />}
                添加目录
              </button>
              <button
                type='button'
                className='btn btn-sm'
                disabled={loading}
                onClick={() => void refresh()}
              >
                {loading ? <span className='loading loading-spinner loading-xs' /> : <Icon path={mdiRefresh} size={0.7} aria-hidden />}
                重新扫描
              </button>
              <button
                type='button'
                className='btn btn-sm'
                onClick={() => void openDirectory()}
              >
                <Icon path={mdiFolderOpenOutline} size={0.7} aria-hidden />
                打开默认目录
              </button>
            </div>
          </div>

          <div className='flex flex-col gap-1'>
            {roots.map((root) => (
              <div key={root} className='flex items-center gap-2 text-xs text-base-content/60'>
                <span className='min-w-0 flex-1 break-all font-mono'>{root}</span>
                {root === defaultRoot ? (
                  <span className='badge badge-info badge-sm'>默认</span>
                ) : (
                  <button type='button' className='btn btn-link btn-sm text-error' onClick={() => setConfirmRoot(root)}>
                    移除
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* 插件列表 */}
        <section className='flex flex-col gap-2'>
          {plugins.length === 0 ? (
            <div className='py-6 text-center text-sm text-base-content/60'>
              尚未发现插件。把插件文件夹放入默认目录，或添加外部插件目录后重新扫描。
            </div>
          ) : (
            plugins.map((plugin) => (
              <div key={plugin.id} className='rounded-md border border-base-300 p-3'>
                <div className='flex items-start justify-between gap-3'>
                  <div className='min-w-0 flex-1'>
                    <div className='flex flex-wrap items-center gap-2'>
                      <span className='font-medium text-base-content'>{plugin.name}</span>
                      <span className='badge badge-sm'>{plugin.version}</span>
                      {plugin.error ? <span className='badge badge-error badge-sm'>不可用</span> : null}
                    </div>

                    {plugin.description ? (
                      <div className='mt-1 text-xs text-base-content/60'>{plugin.description}</div>
                    ) : null}

                    <div className='mt-1 flex flex-wrap gap-1'>
                      {plugin.permissions.length === 0 ? (
                        <span className='text-[11px] text-base-content/50'>未申请额外权限</span>
                      ) : (
                        plugin.permissions.map((permission) => (
                          <span key={permission} className={`badge badge-sm ${PERMISSION_COLORS[permission]}`}>
                            {PLUGIN_PERMISSION_LABELS[permission]}
                          </span>
                        ))
                      )}
                    </div>

                    {plugin.error ? (
                      <div className='mt-1 text-xs text-error'>{plugin.error}</div>
                    ) : null}

                    <div className='mt-1 break-all font-mono text-[11px] text-base-content/50'>
                      {plugin.directory}
                    </div>
                  </div>

                  <div className='flex shrink-0 flex-col items-end gap-2'>
                    <input
                      type='checkbox'
                      role='switch'
                      className='toggle toggle-sm toggle-primary'
                      aria-label={`启用 ${plugin.name}`}
                      checked={plugin.enabled}
                      disabled={Boolean(plugin.error)}
                      onChange={(event) => void setEnabled(plugin.id, event.target.checked)}
                    />
                    <div className='flex gap-2'>
                      <button
                        type='button'
                        className='btn btn-primary btn-sm'
                        disabled={!plugin.enabled || Boolean(plugin.error)}
                        onClick={() => handleOpenPlugin(plugin)}
                      >
                        打开
                      </button>
                      <button
                        type='button'
                        className='btn btn-sm'
                        onClick={() => void openDirectory(plugin.directory)}
                      >
                        <Icon path={mdiFolderOpenOutline} size={0.7} aria-hidden />
                        目录
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </section>
      </div>
    </ModalDialog>
    <ModalDialog
      open={props.open && confirmRoot !== null}
      title='移除插件目录'
      onClose={() => setConfirmRoot(null)}
      footer={
        <div className='flex gap-2'>
          <button type='button' className='btn btn-sm' onClick={() => setConfirmRoot(null)}>取消</button>
          <button type='button' className='btn btn-error btn-sm' disabled={loading} onClick={() => void handleRemoveRoot()}>移除</button>
        </div>
      }
    >
      只从列表中移除该目录，不会删除磁盘上的插件文件。确定继续吗？
    </ModalDialog>
    </>
  )
}

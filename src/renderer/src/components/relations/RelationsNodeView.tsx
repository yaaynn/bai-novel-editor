import { memo, type JSX } from 'react'
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import Icon from '@mdi/react'
import { mdiAccountOutline, mdiCameraOutline, mdiTools, mdiLightningBoltOutline, mdiAccountGroupOutline, mdiTagMultipleOutline } from '@mdi/js'
import type { LoreIconKey } from '../../../../utils/lore'

/** 关系图节点的业务数据 */
export interface RelationNodeData extends Record<string, unknown> {
  entityId: string
  name: string
  aliases: string[]
  typeLabel: string
  typeColor: string
  iconKey: LoreIconKey
  /** 设定条目已被删除：显示占位并禁用详情 */
  missing: boolean
  /** 搜索命中 */
  matched: boolean
  /** 搜索未命中：降低透明度 */
  dimmed: boolean
}

/** React Flow 节点类型：固定使用 relation 自定义节点 */
export type RelationFlowNode = Node<RelationNodeData, 'relation'>

/** 类型图标映射：与设定库保持一致 */
const TYPE_ICONS: Record<LoreIconKey, JSX.Element> = {
  user: <Icon path={mdiAccountOutline} size={0.7} aria-hidden />,
  camera: <Icon path={mdiCameraOutline} size={0.7} aria-hidden />,
  tool: <Icon path={mdiTools} size={0.7} aria-hidden />,
  thunderbolt: <Icon path={mdiLightningBoltOutline} size={0.7} aria-hidden />,
  team: <Icon path={mdiAccountGroupOutline} size={0.7} aria-hidden />,
  tag: <Icon path={mdiTagMultipleOutline} size={0.7} aria-hidden />
}

/**
 * 关系图自定义节点。
 * 显示类型颜色、图标、名称与分类；搜索时高亮/置灰，条目缺失时显示占位。
 */
export const RelationsNodeView = memo(({ data, selected }: NodeProps<RelationFlowNode>): JSX.Element => {
  const { name, aliases, typeLabel, typeColor, iconKey, missing, matched, dimmed } = data
  const borderColor = selected ? '#1677ff' : typeColor

  return (
    <div
      title={aliases.length > 0 ? `别名：${aliases.join('、')}` : undefined}
      className='relation-node relative w-[180px] rounded-lg border bg-base-100 shadow-sm transition-shadow'
      style={{
        borderColor,
        borderStyle: missing ? 'dashed' : 'solid',
        borderWidth: selected || matched ? 2 : 1,
        opacity: dimmed ? 0.25 : 1,
        boxShadow: matched ? `0 0 0 3px ${typeColor}33` : undefined
      }}
    >
      {/*
        四边各放置一个起点柄与一个终点柄。
        两者位置重合，视觉上是一个连接点；Loose 模式允许从任意一侧开始或结束连线。
        终点柄禁止发起连线（isConnectableStart=false）：
        否则重合时鼠标会命中上层的终点柄，导致拖拽出的连线方向被反转。
        起点柄保持可发起、可结束，终点柄在拖拽过程中仍可作为落点高亮。
      */}
      <Handle type='source' id='s-top' position={Position.Top} className='relation-handle' />
      <Handle
        type='target'
        id='t-top'
        position={Position.Top}
        className='relation-handle'
        isConnectableStart={false}
      />
      <Handle type='source' id='s-left' position={Position.Left} className='relation-handle' />
      <Handle
        type='target'
        id='t-left'
        position={Position.Left}
        className='relation-handle'
        isConnectableStart={false}
      />
      <Handle type='source' id='s-right' position={Position.Right} className='relation-handle' />
      <Handle
        type='target'
        id='t-right'
        position={Position.Right}
        className='relation-handle'
        isConnectableStart={false}
      />
      <Handle type='source' id='s-bottom' position={Position.Bottom} className='relation-handle' />
      <Handle
        type='target'
        id='t-bottom'
        position={Position.Bottom}
        className='relation-handle'
        isConnectableStart={false}
      />
      <div className='flex items-center gap-2 px-3 py-2'>
        <span className='shrink-0 text-base' style={{ color: typeColor }}>
          {TYPE_ICONS[iconKey] ?? TYPE_ICONS.tag}
        </span>
        <span className={`min-w-0 flex-1 truncate text-sm ${missing ? 'text-base-content/50' : 'font-medium text-base-content'}`}>
          {name}
        </span>
      </div>
      <div
        className='truncate border-t px-3 py-1 text-[11px]'
        style={{ color: missing ? '#9ca3af' : typeColor, borderColor: `${typeColor}33` }}
      >
        {missing ? '条目已删除' : typeLabel}
      </div>
    </div>
  )
})

RelationsNodeView.displayName = 'RelationsNodeView'

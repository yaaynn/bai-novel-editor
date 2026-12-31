import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useSyncExternalStore,
  type JSX,
  type RefObject
} from 'react'
import {
  Background,
  ConnectionMode,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type ReactFlowInstance
} from '@xyflow/react'
import { toPng } from 'html-to-image'
import { getViewportForBounds } from '@xyflow/react'
import type { LoreEntity, LoreType } from '../../../../utils/lore'
import {
  RELATION_SOURCE_HANDLE,
  RELATION_TARGET_HANDLE,
  type RelationVersion
} from '../../../../utils/relations'
import { RelationsNodeView, type RelationFlowNode } from './RelationsNodeView'
import { getTheme, subscribeTheme } from '../../theme'

/** 节点固定尺寸：用于计算导出范围与自动布局 */
export const RELATION_NODE_WIDTH = 180
export const RELATION_NODE_HEIGHT = 72

/** 自定义节点类型注册表：必须保持模块级常量，避免每次渲染重建 */
const NODE_TYPES = { relation: RelationsNodeView }

/** 关系图暴露给外层的方法 */
export interface RelationsGraphHandle {
  /** 导出当前关系图为 PNG data URL；没有节点或画布不可用时返回 null */
  exportPng: () => Promise<string | null>
  /** 让画布自适应全部节点 */
  fitView: () => void
}

interface RelationsGraphProps {
  version: RelationVersion
  entities: LoreEntity[]
  types: LoreType[]
  /** 允许显示的类型 key；空数组表示全部类型 */
  visibleTypeKeys: string[]
  /** 搜索关键词：命中节点高亮，未命中置灰 */
  query: string
  /** 当前 Tab 是否处于激活状态：激活时重新自适应画布 */
  active: boolean
  /** 导出图片使用的画布容器 ref */
  containerRef: RefObject<HTMLDivElement | null>
  /** 节点拖动结束：上报最新坐标 */
  onPositionChange: (positions: { id: string; x: number; y: number }[]) => void
  /** 用户从连接柄拖出连线 */
  onConnect: (source: string, target: string, sourceHandle?: string | null, targetHandle?: string | null) => void
  /** 删除节点或连线 */
  onDelete: (payload: { nodeIds: string[]; edgeIds: string[] }) => void
  /** 双击节点：打开设定详情 */
  onNodeDoubleClick: (entityId: string) => void
  /** 双击连线：打开关系编辑弹窗 */
  onEdgeDoubleClick: (edgeId: string) => void
}

/** 根据方向生成箭头标记 */
function buildEdgeMarkers(direction: RelationVersion['edges'][number]['direction']): {
  markerStart?: { type: MarkerType; width: number; height: number; color: string }
  markerEnd?: { type: MarkerType; width: number; height: number; color: string }
} {
  const marker = { type: MarkerType.ArrowClosed, width: 16, height: 16, color: '#94a3b8' }
  return {
    markerStart: direction === 'backward' || direction === 'both' ? marker : undefined,
    markerEnd: direction === 'forward' || direction === 'both' ? marker : undefined
  }
}

/**
 * 关系图画布：负责 React Flow 渲染与交互。
 * 持久化数据仍是共享模型，React Flow 的节点/边只在渲染层映射。
 */
export const RelationsGraph = forwardRef<RelationsGraphHandle, RelationsGraphProps>(
  (props, ref): JSX.Element => {
    const {
      version,
      entities,
      types,
      visibleTypeKeys,
      query,
      active,
      containerRef,
      onPositionChange,
      onConnect,
      onDelete,
      onNodeDoubleClick,
      onEdgeDoubleClick
    } = props

    const instanceRef = useRef<ReactFlowInstance<RelationFlowNode, Edge> | null>(null)
    const theme = useSyncExternalStore(subscribeTheme, getTheme, getTheme)

    // 设定条目与类型索引：节点渲染时按 id 解析最新名称与颜色
    const entityMap = useMemo(
      () => new Map(entities.map((entity) => [entity.id, entity])),
      [entities]
    )
    const typeMap = useMemo(() => new Map(types.map((type) => [type.key, type])), [types])

    // 类型筛选：未勾选的类型隐藏节点及其连线
    const typeFilter = useMemo(
      () => (visibleTypeKeys.length > 0 ? new Set(visibleTypeKeys) : null),
      [visibleTypeKeys]
    )
    const hiddenNodeIds = useMemo(() => {
      const hidden = new Set<string>()
      for (const node of version.nodes) {
        const entity = entityMap.get(node.entityId)
        if (typeFilter && (!entity || !typeFilter.has(entity.type))) {
          hidden.add(node.id)
        }
      }
      return hidden
    }, [version.nodes, entityMap, typeFilter])

    // 搜索命中集合：为空表示没有搜索
    const matchedNodeIds = useMemo(() => {
      const keyword = query.trim().toLowerCase()
      if (!keyword) return null
      const matched = new Set<string>()
      for (const node of version.nodes) {
        const entity = entityMap.get(node.entityId)
        if (!entity) continue
        const type = typeMap.get(entity.type)
        const haystack = [entity.name, ...entity.aliases, type?.label ?? '']
          .join(' ')
          .toLowerCase()
        if (haystack.includes(keyword)) matched.add(node.id)
      }
      return matched
    }, [query, version.nodes, entityMap, typeMap])

    // 共享模型 → React Flow 节点
    const flowNodes = useMemo<RelationFlowNode[]>(() => {
      return version.nodes.map((node) => {
        const entity = entityMap.get(node.entityId)
        const type = entity ? typeMap.get(entity.type) : undefined
        const matched = matchedNodeIds ? matchedNodeIds.has(node.id) : false
        return {
          id: node.id,
          type: 'relation',
          position: { x: node.x, y: node.y },
          hidden: hiddenNodeIds.has(node.id),
          data: {
            entityId: node.entityId,
            name: entity?.name ?? '条目已删除',
            aliases: entity?.aliases ?? [],
            typeLabel: type?.label ?? '未分类',
            typeColor: entity?.color || type?.color || '#94a3b8',
            iconKey: type?.iconKey ?? 'tag',
            missing: !entity,
            matched: Boolean(matchedNodeIds) && matched,
            dimmed: Boolean(matchedNodeIds) && !matched
          }
        }
      })
    }, [version.nodes, entityMap, typeMap, hiddenNodeIds, matchedNodeIds])

    // 共享模型 → React Flow 连线
    const flowEdges = useMemo<Edge[]>(() => {
      return version.edges.map((edge) => {
        const dimmed = matchedNodeIds
          ? !matchedNodeIds.has(edge.source) || !matchedNodeIds.has(edge.target)
          : false
        const markers = buildEdgeMarkers(edge.direction)
        return {
          id: edge.id,
          source: edge.source,
          target: edge.target,
          // 旧数据没有记录连接柄时，回退到默认的右侧 → 左侧
          sourceHandle: edge.sourceHandle ?? RELATION_SOURCE_HANDLE,
          targetHandle: edge.targetHandle ?? RELATION_TARGET_HANDLE,
          type: 'smoothstep',
          label: edge.label || '关系',
          hidden: hiddenNodeIds.has(edge.source) || hiddenNodeIds.has(edge.target),
          labelBgPadding: [6, 3],
          labelBgBorderRadius: 4,
          labelBgStyle: { fill: 'var(--color-base-100)', fillOpacity: 0.92 },
          labelStyle: { fill: 'var(--color-base-content)', fontSize: 12 },
          style: {
            stroke: '#94a3b8',
            strokeWidth: 1.5,
            opacity: dimmed ? 0.2 : 1
          },
          markerStart: markers.markerStart,
          markerEnd: markers.markerEnd
        }
      })
    }, [version.edges, hiddenNodeIds, matchedNodeIds])

    // React Flow 本地状态：拖动时先更新本地，拖动结束再写回共享模型
    const [nodes, setNodes, handleNodesChange] = useNodesState<RelationFlowNode>(flowNodes)
    const [edges, setEdges, handleEdgesChange] = useEdgesState<Edge>(flowEdges)

    // 共享模型变化（切换版本、增删节点、筛选）时同步到画布
    useEffect(() => {
      setNodes(flowNodes)
    }, [flowNodes, setNodes])
    useEffect(() => {
      setEdges(flowEdges)
    }, [flowEdges, setEdges])

    // 激活或窗口尺寸恢复时自适应画布，避免隐藏 Tab 尺寸为 0 导致节点挤在一起
    useEffect(() => {
      if (!active) return
      const timer = window.setTimeout(() => {
        instanceRef.current?.fitView({ padding: 0.2, duration: 200 })
      }, 60)
      return () => window.clearTimeout(timer)
    }, [active])

    // 搜索命中时定位到第一个匹配节点
    useEffect(() => {
      if (!active || !matchedNodeIds || matchedNodeIds.size === 0) return
      const firstId = matchedNodeIds.values().next().value
      if (!firstId) return
      const timer = window.setTimeout(() => {
        // 从当前画布节点中取完整节点对象，供 fitView 精确定位
        const target = nodes.find((node) => node.id === firstId)
        if (target) {
          instanceRef.current?.fitView({ nodes: [target], padding: 1.2, duration: 300 })
        }
      }, 120)
      return () => window.clearTimeout(timer)
      // 只在搜索词或激活状态变化时定位，避免拖拽节点时反复触发
    }, [active, matchedNodeIds])

    /** 拖动结束：把当前坐标上报给外层持久化 */
    const handleNodeDragStop = useCallback(
      (_event: unknown, _node: RelationFlowNode, draggedNodes: RelationFlowNode[]) => {
        const list = draggedNodes.length > 0 ? draggedNodes : [_node]
        onPositionChange(
          list.map((item) => ({
            id: item.id,
            x: Math.round(item.position.x),
            y: Math.round(item.position.y)
          }))
        )
      },
      [onPositionChange]
    )

    /** 新建连线：交给外层校验并创建关系 */
    const handleConnect = useCallback(
      (connection: Connection) => {
        if (!connection.source || !connection.target) return
        onConnect(
          connection.source,
          connection.target,
          connection.sourceHandle,
          connection.targetHandle
        )
      },
      [onConnect]
    )

    /** 删除节点/连线：统一交给外层更新共享模型 */
    const handleDelete = useCallback(
      ({ nodes: deletedNodes, edges: deletedEdges }: { nodes: RelationFlowNode[]; edges: Edge[] }) => {
        onDelete({
          nodeIds: deletedNodes.map((node) => node.id),
          edgeIds: deletedEdges.map((edge) => edge.id)
        })
      },
      [onDelete]
    )

    // 暴露导出与自适应方法
    useImperativeHandle(
      ref,
      () => ({
        fitView: () => instanceRef.current?.fitView({ padding: 0.2, duration: 200 }),
        exportPng: async (): Promise<string | null> => {
          const container = containerRef.current
          const instance = instanceRef.current
          if (!container || !instance) return null

          const exportNodes = nodes.filter((node) => !node.hidden)
          if (exportNodes.length === 0) return null

          const rect = container.getBoundingClientRect()
          if (rect.width < 10 || rect.height < 10) return null

          // 用节点坐标计算完整图谱范围，导出时临时调整视口
          const minX = Math.min(...exportNodes.map((node) => node.position.x))
          const minY = Math.min(...exportNodes.map((node) => node.position.y))
          const maxX = Math.max(
            ...exportNodes.map((node) => node.position.x + RELATION_NODE_WIDTH)
          )
          const maxY = Math.max(
            ...exportNodes.map((node) => node.position.y + RELATION_NODE_HEIGHT)
          )
          const padding = 60
          const bounds = {
            x: minX - padding,
            y: minY - padding,
            width: maxX - minX + padding * 2,
            height: maxY - minY + padding * 2
          }
          const viewport = getViewportForBounds(
            bounds,
            rect.width,
            rect.height,
            0.1,
            2,
            0.05
          )
          const previous = instance.getViewport()
          instance.setViewport(viewport)

          // 等待两帧，确保 React Flow 完成视口重绘后再截图
          await new Promise<void>((resolve) => {
            window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()))
          })

          try {
            return await toPng(container, {
              backgroundColor: getComputedStyle(container).backgroundColor,
              pixelRatio: 2,
              // 避免字体跨域导致导出失败，使用系统字体渲染
              skipFonts: true,
              filter: (element) => {
                const cls = element.classList
                if (!cls) return true
                return (
                  !cls.contains('react-flow__controls') &&
                  !cls.contains('react-flow__minimap') &&
                  !cls.contains('react-flow__panel') &&
                  !cls.contains('react-flow__attribution')
                )
              }
            })
          } catch (error) {
            console.error('导出关系图失败', error)
            return null
          } finally {
            instance.setViewport(previous)
          }
        }
      }),
      [containerRef, nodes]
    )

    return (
      <div ref={containerRef} className='relative h-full w-full bg-base-100'>
        <ReactFlow<RelationFlowNode, Edge>
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          // Loose 模式允许从任意方向的连接柄开始或结束连线
          connectionMode={ConnectionMode.Loose}
          onNodesChange={handleNodesChange}
          onEdgesChange={handleEdgesChange}
          onConnect={handleConnect}
          onNodeDragStop={handleNodeDragStop}
          onNodeDoubleClick={(_event, node) => onNodeDoubleClick(node.data.entityId)}
          onEdgeDoubleClick={(_event, edge) => onEdgeDoubleClick(edge.id)}
          onDelete={handleDelete}
          onInit={(instance) => {
            instanceRef.current = instance
          }}
          fitView
          fitViewOptions={{ padding: 0.2 }}
          minZoom={0.15}
          maxZoom={2}
          deleteKeyCode={['Backspace', 'Delete']}
          proOptions={{ hideAttribution: true }}
          className={`relations-flow ${theme === 'dark' ? 'dark' : ''}`}
        >
          <Background color={theme === 'dark' ? '#475569' : '#e2e8f0'} gap={16} />
          <Controls showInteractive={false} />
          <MiniMap
            pannable
            zoomable
            nodeColor={(node) => {
              const data = node.data as RelationFlowNode['data'] | undefined
              return data?.typeColor ?? '#94a3b8'
            }}
          />
        </ReactFlow>

        {/* 空图提示：不拦截画布操作 */}
        {version.nodes.length === 0 && (
          <div className='pointer-events-none absolute inset-0 flex items-center justify-center'>
            <div className='rounded-lg border border-dashed border-base-300 bg-base-100/80 px-6 py-4 text-sm text-base-content/60'>
              暂无节点，点击「添加节点」从设定库选择人物、场景或装备
            </div>
          </div>
        )}
      </div>
    )
  }
)

RelationsGraph.displayName = 'RelationsGraph'

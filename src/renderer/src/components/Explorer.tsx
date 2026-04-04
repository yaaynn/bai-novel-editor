import { DownOutlined, FileOutlined, FolderOutlined, LoadingOutlined } from '@ant-design/icons'
import Tree from 'antd/es/tree/Tree'
import { JSX, Key } from 'react'
import { Spin, TreeDataNode } from 'antd'
import { useCore } from '../providers/CoreProvider'
import { ContextMenu } from './ContextMenu'
import { ContextMenuItem } from './ContextMenu/ContextMenuItem'
import Icon from '@mdi/react'
import { mdiDesktopClassic } from '@mdi/js'

export interface ExplorerProps {
  fileTreeDataNode: TreeDataNode[]
}
export const Explorer = (props: ExplorerProps): JSX.Element => {
  const { core } = useCore()
  function handleSelect(_, { node, selected }): void {
    if (selected) {
      if (node.isLeaf) {
        core.bus.emit('explorer:file:click', node)
      } else {
        core.bus.emit('explorer:directory:click', node)
      }
    }
  }

  function handleRightClick({ event, node }): void {
    console.log(event, node)
  }

  function handleActiveChange(key: Key): void {
    console.log(key)
  }

  return (
    <div className={'w-full h-full relative box-border mb-1'}>
      <ContextMenu>
        <ContextMenuItem icon={<FileOutlined />} title={'新建文件'} />
        <ContextMenuItem icon={<FolderOutlined />} title={'新建文件夹'} />
        <ContextMenuItem
          icon={<Icon path={mdiDesktopClassic} />}
          title={'在文件资源管理器中打开'}
        />
        <ContextMenuItem type={'line'} />
      </ContextMenu>
      <div className={'pl-2 pt-1 pb-1 border-b border-gray-300 bg-gray-300'}>资源管理器</div>
      <div
        className={'absolute left-0 bottom-0 right-0 box-border pt-1 pb-1 overflow-auto'}
        style={{ top: '33px' }}
      >
        {!props.fileTreeDataNode || props.fileTreeDataNode.length == 0 ? (
          <div className={'h-full w-full flex justify-center items-center bg-gray-100'}>
            <Spin indicator={<LoadingOutlined spin />} size="large" />
          </div>
        ) : (
          <Tree
            className={'w-full'}
            showLine
            switcherIcon={<DownOutlined />}
            defaultExpandedKeys={['0-0-0']}
            treeData={props.fileTreeDataNode}
            onSelect={handleSelect}
            onRightClick={handleRightClick}
            onActiveChange={handleActiveChange}
          />
        )}
      </div>
    </div>
  )
}

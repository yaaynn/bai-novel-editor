import React, { JSX, useEffect, useState } from 'react'
import { Tabs, TabsProps, TreeDataNode } from 'antd'
import { Editor } from './Editor'
import { useCore } from '../providers/CoreProvider'
import { TabTitleComponent } from './TabTitleComponent'

type TargetKey = React.MouseEvent | React.KeyboardEvent | string

export const MainEditWindow = (): JSX.Element => {
  const { core } = useCore()

  const [activeKey, setActiveKey] = useState<string>()
  const [panes, setPanes] = useState<TabsProps['items']>([])

  // region 文件处理
  /**
   * 读取文件
   * @param filePath
   */
  async function handleReadFile(filePath: string): Promise<string> {
    return window.api.readFile(filePath)
  }

  /**
   * 写入文件
   * @param filePath
   * @param fileContent
   */
  async function handleSaveFile(filePath: string, fileContent: string): Promise<void> {
    return window.api.saveFile(filePath, fileContent)
  }

  function handleUpdate(filename: string, key: string, _: string, updated: boolean): void {
    setPanes((pervState) => {
      const newEditorList = pervState?.map((item) => {
        if (item.key === key) {
          item.label = <TabTitleComponent title={filename} update={updated} />
        }
        return item
      })
      return newEditorList ?? []
    })
  }
  // endregion

  const handleOpenFile = async (fileNode: TreeDataNode): Promise<void> => {
    handleAddFilePane(fileNode)
  }

  const handleAddFilePane = (fileNode: TreeDataNode): void => {
    const filename = typeof fileNode.title === 'string' ? fileNode.title : ''
    const filepath =
      typeof fileNode.key === 'string' ? fileNode.key : fileNode.key ? fileNode.key.toString() : ''

    const pane = panes?.find((item) => item.key === filepath)
    if (pane) {
      doChangeActiveKey(filepath)
      return
    }

    if (fileNode.isLeaf && filename.endsWith('.md')) {
      setPanes((prevState) => {
        const newKey = filepath
        const $panes = prevState ?? []
        const newPanes = $panes.concat([
          {
            key: newKey,
            label: <TabTitleComponent title={filename} update={false} />,
            children: (
              <Editor
                currentKey={newKey}
                filename={filename}
                filepath={filepath}
                onReadFile={handleReadFile}
                onSaveFile={handleSaveFile}
                onUpdate={handleUpdate}
              />
            )
          }
        ])
        doChangeActiveKey(newKey)
        return newPanes
      })
    }
  }

  const handleEditorChange = ($activeKey: string): void => {
    doChangeActiveKey($activeKey)
  }
  function doChangeActiveKey($activeKey): void {
    setActiveKey(() => $activeKey)
    core.bus.emit('editor-activate-key:change', $activeKey)
  }
  const handleEditorEdit = (targetKey: TargetKey, action: 'add' | 'remove'): void => {
    if (action === 'remove') {
      const tabs = panes?.filter((item) => item.key !== targetKey) ?? []
      setPanes(tabs)
      if (tabs.length > 0) {
        handleEditorChange(tabs[0].key)
      }
    }
  }
  useEffect(() => {
    core.bus.on('explorer:file:click', handleOpenFile)

    return (): void => {
      core.bus.off('explorer:file:click', handleOpenFile)
    }
  }, [])
  return (
    <>
      <Tabs
        className={'h-full ants-tabs-content-full'}
        activeKey={activeKey}
        items={panes}
        type={'editable-card'}
        hideAdd={true}
        onChange={handleEditorChange}
        onEdit={handleEditorEdit}
      />
    </>
  )
}

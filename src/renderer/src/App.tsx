import { JSX, useEffect, useState } from 'react'
import { TopMenu } from './components/TopMenu'
import { menus } from './configs/menus'
import { TreeDataNode } from 'antd'
import { Explorer } from './components/Explorer'
import { MainEditWindow } from './components/MainEditWindow'
import { Allotment } from 'allotment'
import { BottomToolbarComponent } from './components/BottomToolbarComponent'

function App(): JSX.Element {
  const [treeDataNode, setTreeDataNode] = useState<TreeDataNode | undefined>(void 0)

  const [openBottomToolbarWindow, setOpenBottomToolbarWindow] = useState<boolean>(false)

  function handleUpdateBottomToolbarWindow(windowCount: number): void {
    setOpenBottomToolbarWindow(windowCount > 0)
  }

  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    window.api.getDirectoryTree('E:\\MMMM\\xs').then((treeData) => {
      setTreeDataNode(treeData)
    })
  }, [])

  return (
    <div className={'h-screen w-screen relative'}>
      <div className={'w-full'}>
        <TopMenu menuItems={menus} />
      </div>
      <Allotment minSize={100}>
        {/*顶部菜单*/}
        <Allotment.Pane preferredSize={300} className={'h-full'}>
          <Explorer fileTreeDataNode={treeDataNode ? [treeDataNode] : []} />
        </Allotment.Pane>
        {/*主区域*/}
        <Allotment vertical={true}>
          {/*编辑区和右工具区域*/}
          <Allotment.Pane>
            <Allotment vertical={false}>
              {/*编辑区*/}
              <Allotment.Pane>
                <MainEditWindow />
              </Allotment.Pane>
              {/*右工具区域*/}
            </Allotment>
          </Allotment.Pane>
          {/*底部工具栏*/}
          <Allotment.Pane visible={openBottomToolbarWindow} preferredSize={400}>
            <BottomToolbarComponent onUpdate={handleUpdateBottomToolbarWindow} />
          </Allotment.Pane>
        </Allotment>
      </Allotment>
    </div>
  )
}

export default App

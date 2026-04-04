import { JSX, useState } from 'react'
import { Button, Input, List, Space } from 'antd'
import { DeleteOutlined, LoginOutlined, PlusOutlined } from '@ant-design/icons'

export interface NameHandlePaneProps {
  names: string[]
  onAddName: (name: string) => void
  onDeleteName: (name: string) => void
  onUseName: (name: string) => void
}

export const NameHandlePaneComponent = (props: NameHandlePaneProps): JSX.Element => {
  const [newName, setNewName] = useState<string>('')
  function handleAddName(name: string): void {
    if (props.onAddName) {
      props.onAddName(name)
    }
    setNewName('')
  }
  function handleDeleteName(name: string): void {
    if (props.onDeleteName) {
      props.onDeleteName(name)
    }
  }

  function handleUseName(name: string): void {
    if (props.onUseName) {
      props.onUseName(name)
    }
  }

  return (
    <>
      <div className={'h-full'}>
        <Space.Compact style={{ width: '100%' }}>
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="输入新名称"
            allowClear
            onKeyDown={(e) => {
              // 判断按下是是不是enter
              if (e.key === 'Enter') {
                handleAddName(newName)
              }
            }}
          />
          <Button icon={<PlusOutlined />} onClick={() => handleAddName(newName)} />
        </Space.Compact>
        <div className={'h-[calc(100%-48px)] box-border overflow-auto mt-2'}>
          <List
            dataSource={props.names}
            renderItem={(item) => (
              <List.Item className={'w-full !pt-1 !pb-1'} key={item}>
                <div className={'h-full items-center'}>{item}</div>
                <div>
                  <Button type="text" onClick={() => handleUseName(item)} size={'small'}>
                    <LoginOutlined className={'text-red-500'} />
                  </Button>
                  <Button type="text" onClick={() => handleDeleteName(item)} size={'small'}>
                    <DeleteOutlined className={'text-red-500'} />
                  </Button>
                </div>
              </List.Item>
            )}
          />
        </div>
      </div>
    </>
  )
}

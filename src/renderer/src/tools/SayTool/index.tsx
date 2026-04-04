import { AutoComplete, AutoCompleteProps, Button, Col, Row, Select } from 'antd'
import { JSX, useEffect, useRef, useState } from 'react'
import TextArea from 'antd/es/input/TextArea'
import pinyin from 'pinyin'
import { LocalStorageKeys } from '../../utils/LocalStorageKeys'
import { NameHandlePaneComponent } from './components/NameHandlePaneComponent'
import { useCore } from '../../providers/CoreProvider'
import { Allotment } from 'allotment'

export interface SaveData {
  names: string[]
}
export interface userProps {
  name: string
  pinyinInitials: Array<Array<string>>
}
export const SayTool = (): JSX.Element => {
  const { core } = useCore()

  const [userOptions, setUserOptions] = useState<AutoCompleteProps['options']>([])
  const [currentUser, setCurrentUser] = useState<string>('')
  const [currentTag, setCurrentTag] = useState<string>('""')
  const [talk, setTalk] = useState<string>('')

  const [saveData, setSaveData] = useState<SaveData>({
    names: []
  })

  const userList = useRef<userProps[]>([])

  function handleSelect(value: string): void {
    setCurrentUser(value)
  }

  /**
   * 判断是否是字母
   * @param str
   */
  function isAlphabetic(str: string): boolean {
    return /^[A-Za-z]+$/.test(str)
  }

  function handleSearch(value: string): void {
    const result: AutoCompleteProps['options'][] = userList.current.map((item) => {
      // 使用value对name进行查询
      if (item.name.indexOf(value) > -1) {
        return { label: item.name, value: item.name }
      } else if (isAlphabetic(value)) {
        // 判断字符是不是比拼音长
        if (item.pinyinInitials.length < value.length) {
          return void 0
        }

        const pinyinStr = value.toLowerCase()

        for (let i = 0; i < value.length; i++) {
          const v = pinyinStr[i]
          for (let j = 0; j < item.pinyinInitials[i].length; j++) {
            if (v === item.pinyinInitials[i][j]) {
              break
            }
            if (j === item.pinyinInitials[i].length - 1) {
              return void 0
            }
          }
        }
        return { label: item.name, value: item.name }
      }
      return void 0
    }) as AutoCompleteProps['options'][]

    const autoCompleteResult: AutoCompleteProps['options'] = result?.filter(
      (item) => item
    ) as AutoCompleteProps['options']

    setUserOptions(autoCompleteResult)
  }

  function renderResult(): string {
    const startTage = currentTag[0]
    const endTage = currentTag[1]

    return `${currentUser}: ${startTage}${talk}${endTage}`
  }

  function handelAddName(name: string): void {
    setSaveData((prevState) => {
      if (prevState.names.includes(name)) {
        return prevState
      }
      const result = {
        names: prevState.names.concat(name)
      }

      writeLocalStorage(result)
      core.message.success('添加成功').then(() => {})
      return result
    })
  }

  function handelDeleteName(name: string): void {
    core.modal.confirm({
      title: '提示',
      content: '确定关闭吗?',
      onOk: () => {
        setSaveData((prevState) => {
          const result = {
            names: prevState.names.filter((item) => item !== name)
          }
          writeLocalStorage(result)
          core.message.success('删除成功').then(() => {})
          return result
        })
      }
    })
  }

  function handleUseName(name: string): void {
    setCurrentUser(name)
  }

  function updateUserOptions(names: string[]): void {
    if (!names || !Array.isArray(names)) {
      userList.current = []
      setUserOptions([])
    }

    userList.current = names.map((item) => {
      return {
        name: item,
        pinyinInitials: pinyin(item, {
          style: pinyin.STYLE_FIRST_LETTER, // 获取拼音首字母
          heteronym: true // 启用多音字
        })
      }
    })

    setUserOptions(
      userList.current.map((item) => {
        return {
          value: item.name
        }
      })
    )
  }

  function readLocalStorage(): void {
    try {
      const saveDataStr = localStorage.getItem(LocalStorageKeys.SAY_DATA)

      const data: SaveData = JSON.parse(saveDataStr ?? '')
      if (data.names) {
        updateUserOptions(data.names)
      }
      setSaveData(data)
    } catch (e) {
      updateUserOptions([])
      setSaveData({
        names: []
      })
    }
  }
  function writeLocalStorage(data: SaveData): void {
    localStorage.setItem(LocalStorageKeys.SAY_DATA, JSON.stringify(data))
    console.log(localStorage.getItem(LocalStorageKeys.SAY_DATA))

    readLocalStorage()
  }

  useEffect(() => {
    readLocalStorage()
  }, [])
  return (
    <>
      <Allotment className={'p-5 !pt-0 box-border border-b border-gray-300'}>
        <Allotment.Pane className={'pr-1'}>
          <Row gutter={20}>
            <Col span={12}>
              <AutoComplete
                options={userOptions}
                className={'w-full'}
                onSelect={handleSelect}
                onSearch={handleSearch}
                onChange={(value: string) => {
                  setCurrentUser(value)
                }}
                placeholder="输入一个说话人"
                value={currentUser}
              />
            </Col>
            <Col span={12}>
              <div>
                <Select
                  value={currentTag}
                  className={'w-full'}
                  placeholder="请选择标记"
                  optionFilterProp="label"
                  onChange={(value: string) => {
                    setCurrentTag(value)
                  }}
                  options={[
                    {
                      value: '""',
                      label: '""'
                    },
                    {
                      value: '《》',
                      label: '《》'
                    },
                    {
                      value: '[]',
                      label: '[]'
                    },
                    {
                      value: '()',
                      label: '()'
                    },
                    {
                      value: '{}',
                      label: '{}'
                    },
                    {
                      value: '「」',
                      label: '「」'
                    },
                    {
                      value: '『』',
                      label: '『』'
                    },
                    {
                      value: '〖〗',
                      label: '〖〗'
                    },
                    {
                      value: '【】',
                      label: '【】'
                    }
                  ]}
                />
              </div>
            </Col>
          </Row>
          <div className={'mt-5'}>
            <TextArea rows={4} onInput={(e) => setTalk(e.currentTarget.value)} showCount />
          </div>
          <div className={'p-5 mt-5 bg-gray-100'}>{renderResult()}</div>
          <div className={'mt-5 pt-1 border-t border-gray-300 flex justify-end'}>
            <Button
              onClick={() => {
                navigator.clipboard
                  .writeText(renderResult())
                  .then(() => {
                    console.log('Text copied to clipboard')
                  })
                  .catch((err) => {
                    console.error('Failed to copy text: ', err)
                  })
              }}
            >
              复制
            </Button>
            <Button
              onClick={() => {
                core.bus.emit('editor-activate:append', renderResult())
              }}
            >
              发送
            </Button>
          </div>
        </Allotment.Pane>
        <Allotment.Pane className={'box-border h-full pl-1'} preferredSize={320}>
          <NameHandlePaneComponent
            names={saveData.names}
            onAddName={handelAddName}
            onDeleteName={handelDeleteName}
            onUseName={handleUseName}
          />
        </Allotment.Pane>
      </Allotment>
    </>
  )
}

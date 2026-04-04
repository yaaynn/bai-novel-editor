import { MenuProps } from 'antd'

export type MenuItem = Required<MenuProps>['items'][number]

export const menus: MenuItem[] = [
  {
    label: '文件',
    key: 'menu-file'
  },
  {
    label: '编辑',
    key: 'menu-edit'
  },
  {
    label: '查看',
    key: 'menu-view'
  },
  {
    label: '工具',
    key: 'menu-tool',
    children: [
      {
        label: '起名工具',
        key: 'create-name-tool'
      },
      {
        label: '说话工具',
        key: 'say-tool'
      }
    ]
  },
  {
    label: '帮助',
    key: 'menu_help'
  }
]

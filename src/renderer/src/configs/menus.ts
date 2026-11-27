import { MenuProps } from 'antd'
import { appMenus, type AppMenuItem } from '../../../utils/app-menus'

export type MenuItem = Required<MenuProps>['items'][number]

/** 把共享菜单项转换为 antd 菜单项；nativeOnly 的系统标准项只在 macOS 原生菜单显示 */
const toMenuItem = (item: AppMenuItem): MenuItem => {
  if (item.type === 'separator') {
    return { type: 'divider', key: item.key }
  }
  return { label: item.label, key: item.key }
}

// 顶部界面菜单：与 macOS 原生菜单共用 src/utils/app-menus.ts 的配置，保证两处一致
export const menus: MenuItem[] = appMenus.map((group) => ({
  label: group.label,
  key: group.key,
  children: group.children.filter((item) => !item.nativeOnly).map(toMenuItem)
}))

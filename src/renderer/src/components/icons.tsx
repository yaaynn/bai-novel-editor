import type { ComponentProps, ComponentType, JSX } from 'react'
import Icon from '@mdi/react'
import {
  mdiAccountGroupOutline,
  mdiAccountOutline,
  mdiBookOutline,
  mdiCalendarOutline,
  mdiCameraOutline,
  mdiCheck,
  mdiChevronLeft,
  mdiChevronRight,
  mdiClockOutline,
  mdiClose,
  mdiCogOutline,
  mdiContentCopy,
  mdiContentSaveOutline,
  mdiCursorText,
  mdiDeleteOutline,
  mdiDotsHorizontal,
  mdiExport,
  mdiFileDocumentOutline,
  mdiFileOutline,
  mdiFolderOpenOutline,
  mdiFolderOutline,
  mdiFolderPlusOutline,
  mdiFormatBold,
  mdiFormatItalic,
  mdiFormatListBulleted,
  mdiFormatListNumbered,
  mdiFormatStrikethrough,
  mdiHeart,
  mdiHeartOutline,
  mdiHistory,
  mdiLightningBoltOutline,
  mdiLink,
  mdiLoading,
  mdiMagnify,
  mdiMenu,
  mdiPencilOutline,
  mdiPlus,
  mdiRedo,
  mdiReload,
  mdiRobotOutline,
  mdiSend,
  mdiSitemapOutline,
  mdiStar,
  mdiSwapHorizontal,
  mdiSync,
  mdiTagMultipleOutline,
  mdiTextBoxOutline,
  mdiTools,
  mdiUndo,
  mdiUpload
} from '@mdi/js'

type MappedIconProps = Omit<ComponentProps<typeof Icon>, 'path'>

const createIcon = (path: string, name: string): ComponentType<MappedIconProps> => {
  const MappedIcon = (props: MappedIconProps): JSX.Element => (
    <Icon path={path} size="1em" {...props} />
  )
  MappedIcon.displayName = name
  return MappedIcon
}

export const FolderOutlined = createIcon(mdiFolderOutline, 'FolderOutlined')
export const FolderOpenOutlined = createIcon(mdiFolderOpenOutline, 'FolderOpenOutlined')
export const FolderPlusOutlined = createIcon(mdiFolderPlusOutline, 'FolderPlusOutlined')
export const LoadingOutlined = createIcon(mdiLoading, 'LoadingOutlined')
export const SwapOutlined = createIcon(mdiSwapHorizontal, 'SwapOutlined')
export const UserOutlined = createIcon(mdiAccountOutline, 'UserOutlined')
export const CameraOutlined = createIcon(mdiCameraOutline, 'CameraOutlined')
export const ToolOutlined = createIcon(mdiTools, 'ToolOutlined')
export const ThunderboltOutlined = createIcon(mdiLightningBoltOutline, 'ThunderboltOutlined')
export const TeamOutlined = createIcon(mdiAccountGroupOutline, 'TeamOutlined')
export const FileTextOutlined = createIcon(mdiFileDocumentOutline, 'FileTextOutlined')
export const BookOutlined = createIcon(mdiBookOutline, 'BookOutlined')
export const ReloadOutlined = createIcon(mdiReload, 'ReloadOutlined')
export const ApartmentOutlined = createIcon(mdiSitemapOutline, 'ApartmentOutlined')
export const TagsOutlined = createIcon(mdiTagMultipleOutline, 'TagsOutlined')
export const PlusOutlined = createIcon(mdiPlus, 'PlusOutlined')
export const DeleteOutlined = createIcon(mdiDeleteOutline, 'DeleteOutlined')
export const EditOutlined = createIcon(mdiPencilOutline, 'EditOutlined')
export const SettingOutlined = createIcon(mdiCogOutline, 'SettingOutlined')
export const SaveOutlined = createIcon(mdiContentSaveOutline, 'SaveOutlined')
export const ClockCircleOutlined = createIcon(mdiClockOutline, 'ClockCircleOutlined')
export const RobotOutlined = createIcon(mdiRobotOutline, 'RobotOutlined')
export const BoldOutlined = createIcon(mdiFormatBold, 'BoldOutlined')
export const ItalicOutlined = createIcon(mdiFormatItalic, 'ItalicOutlined')
export const StrikethroughOutlined = createIcon(mdiFormatStrikethrough, 'StrikethroughOutlined')
export const UnorderedListOutlined = createIcon(mdiFormatListBulleted, 'UnorderedListOutlined')
export const OrderedListOutlined = createIcon(mdiFormatListNumbered, 'OrderedListOutlined')
export const LinkOutlined = createIcon(mdiLink, 'LinkOutlined')
export const UndoOutlined = createIcon(mdiUndo, 'UndoOutlined')
export const RedoOutlined = createIcon(mdiRedo, 'RedoOutlined')
export const UploadOutlined = createIcon(mdiUpload, 'UploadOutlined')
export const CalendarOutlined = createIcon(mdiCalendarOutline, 'CalendarOutlined')
export const SearchOutlined = createIcon(mdiMagnify, 'SearchOutlined')
export const CopyOutlined = createIcon(mdiContentCopy, 'CopyOutlined')
export const HeartFilled = createIcon(mdiHeart, 'HeartFilled')
export const HeartOutlined = createIcon(mdiHeartOutline, 'HeartOutlined')
export const SendOutlined = createIcon(mdiSend, 'SendOutlined')
export const StarFilled = createIcon(mdiStar, 'StarFilled')
export const SyncOutlined = createIcon(mdiSync, 'SyncOutlined')
export const CheckOutlined = createIcon(mdiCheck, 'CheckOutlined')
export const CloseOutlined = createIcon(mdiClose, 'CloseOutlined')
export const HistoryOutlined = createIcon(mdiHistory, 'HistoryOutlined')
export const SelectOutlined = createIcon(mdiCursorText, 'SelectOutlined')
export const ExportOutlined = createIcon(mdiExport, 'ExportOutlined')
export const MoreOutlined = createIcon(mdiDotsHorizontal, 'MoreOutlined')
export const ProfileOutlined = createIcon(mdiTextBoxOutline, 'ProfileOutlined')
export const MenuOutlined = createIcon(mdiMenu, 'MenuOutlined')
export const MenuFoldOutlined = createIcon(mdiChevronLeft, 'MenuFoldOutlined')
export const MenuUnfoldOutlined = createIcon(mdiChevronRight, 'MenuUnfoldOutlined')
export const FileOutlined = createIcon(mdiFileOutline, 'FileOutlined')

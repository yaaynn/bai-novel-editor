export interface FileTreeDataNode {
  title: string
  key: string
  isLeaf?: boolean
  isChapterFolder?: boolean
  children?: FileTreeDataNode[]
}

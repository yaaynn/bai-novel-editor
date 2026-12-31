import { useSyncExternalStore, type JSX } from 'react'
import { createPortal } from 'react-dom'
import { getActiveDialog, subscribeDialogs } from './modal-stack'

type MessageType = 'success' | 'error' | 'warning' | 'info'
type Notice = { id: number; type: MessageType; text: string }

const alertClasses: Record<MessageType, string> = {
  success: 'alert-success',
  error: 'alert-error',
  warning: 'alert-warning',
  info: 'alert-info'
}

let notices: Notice[] = []
let nextId = 0
const listeners = new Set<() => void>()

function emit(): void {
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function snapshot(): Notice[] {
  return notices
}

function show(type: MessageType, text: string): void {
  const id = nextId++
  notices = [...notices, { id, type, text }]
  emit()
  setTimeout(() => {
    notices = notices.filter((notice) => notice.id !== id)
    emit()
  }, 3000)
}

export const message = {
  success: (text: string): void => show('success', text),
  error: (text: string): void => show('error', text),
  warning: (text: string): void => show('warning', text),
  info: (text: string): void => show('info', text)
}

export function ToastHost(): JSX.Element {
  const current = useSyncExternalStore(subscribe, snapshot, snapshot)
  const activeDialog = useSyncExternalStore(subscribeDialogs, getActiveDialog, () => null)
  const content = (
    <div
      data-toast-host
      className='toast toast-top toast-center pointer-events-none z-[10000]'
    >
      {current.map((notice) => (
        <div
          key={notice.id}
          className={`alert ${alertClasses[notice.type]} mb-2 shadow-lg`}
          role={notice.type === 'error' ? 'alert' : 'status'}
        >
          <span>{notice.text}</span>
        </div>
      ))}
    </div>
  )
  return activeDialog ? createPortal(content, activeDialog) : content
}

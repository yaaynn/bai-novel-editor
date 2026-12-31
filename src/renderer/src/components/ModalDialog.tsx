import { useId, useLayoutEffect, useRef, type CSSProperties, type JSX, type ReactNode } from 'react'
import { registerDialog } from './modal-stack'

interface ModalDialogProps {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  width?: number
  boxClassName?: string
  bodyClassName?: string
}

export function ModalDialog({
  open,
  title,
  onClose,
  children,
  footer,
  width,
  boxClassName,
  bodyClassName
}: ModalDialogProps): JSX.Element {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!open) return
    dialog.showModal()
    const unregister = registerDialog(dialog)
    return () => {
      unregister()
      if (dialog.open) dialog.close()
    }
  }, [open])

  const boxStyle: CSSProperties | undefined = width ? { maxWidth: width } : undefined
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <div className={`modal-box ${boxClassName ?? ''}`} style={boxStyle}>
        <div className="mb-4 flex shrink-0 items-center justify-between gap-3">
          <h2 id={titleId} className="text-lg font-semibold">
            {title}
          </h2>
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-circle"
            aria-label="关闭弹窗"
            onClick={onClose}
          >
            ✕
          </button>
        </div>
        <div className={bodyClassName}>{children}</div>
        {footer && <div className="modal-action">{footer}</div>}
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="button" tabIndex={-1} aria-label="关闭弹窗" onClick={onClose}>
          关闭
        </button>
      </form>
    </dialog>
  )
}

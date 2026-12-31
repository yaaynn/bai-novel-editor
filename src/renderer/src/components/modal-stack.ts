let dialogs: HTMLDialogElement[] = []
const listeners = new Set<() => void>()

function emit(): void {
  listeners.forEach((listener) => listener())
}

export function subscribeDialogs(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getActiveDialog(): HTMLDialogElement | null {
  return dialogs.at(-1) ?? null
}

export function registerDialog(dialog: HTMLDialogElement): () => void {
  dialogs = [...dialogs.filter((item) => item !== dialog), dialog]
  emit()
  return () => {
    dialogs = dialogs.filter((item) => item !== dialog)
    emit()
  }
}

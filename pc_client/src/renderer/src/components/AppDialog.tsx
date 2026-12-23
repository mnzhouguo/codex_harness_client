import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { useState, type ReactNode, type KeyboardEventHandler, type Ref } from 'react'
import { create } from 'zustand'
import '../../../shared/dialog.css'

type Props = {
  title: string
  children: ReactNode
  onClose: () => void
  busy?: boolean
  className?: string
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>
  ref?: Ref<HTMLDivElement>
}

export function AppDialog({ title, children, onClose, busy, className = '', onKeyDown, ref }: Props) {
  const [validation, setValidation] = useState('')
  const settings = className === 'settings-dialog'
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-mask" />
        <Dialog.Content
          ref={ref}
          aria-describedby={undefined}
          className={'ui-dialog ' + className}
          onKeyDown={onKeyDown}
          onOpenAutoFocus={(e) => {
            const field = (e.currentTarget as HTMLElement).querySelector<HTMLElement>(
              'input:not([disabled]), textarea, [data-initial-focus]',
            )
            if (field) {
              e.preventDefault()
              field.focus()
            }
          }}
          onInvalidCapture={(e) => {
            e.preventDefault()
            const field = e.target as HTMLInputElement
            if (!field.form || field.form.querySelector(':invalid') === field) {
              field.focus()
              setValidation(
                field.validity.valueMissing
                  ? '请填写' + (field.labels?.[0]?.textContent?.trim() || '必填项')
                  : field.validationMessage,
              )
            }
          }}
          onInput={() => setValidation('')}
        >
          <div className={settings ? 'sr-only' : 'ui-head'}>
            <Dialog.Title>{title}</Dialog.Title>
            {!settings && (
              <Dialog.Close type="button" disabled={busy} aria-label={'关闭' + title}>
                <X size={17} />
              </Dialog.Close>
            )}
          </div>
          {validation && (
            <p className="ui-validation" role="alert">
              {validation}
            </p>
          )}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

type Options = {
  title: string
  message?: string
  action?: string
  danger?: boolean
  value?: string
  placeholder?: string
}
type Request = Options & {
  id: number
  mode: 'ask' | 'notice' | 'input'
  resolve: (value: string | null) => void
}
let nextId = 0
const useQueue = create<Request[]>(() => [])
function enqueue(mode: Request['mode'], options: Options) {
  return new Promise<string | null>((resolve) => {
    useQueue.setState((queue) => [...queue, { ...options, mode, resolve, id: ++nextId }], true)
  })
}
export const ask = async (options: Options) => (await enqueue('ask', options)) !== null
export const requestText = (options: Options) => enqueue('input', options)
export function notify(message: string, title = '操作未完成') {
  void enqueue('notice', { title, message })
}

export function DialogHost() {
  const item = useQueue((queue) => queue[0])
  if (!item) return null
  const { title, message, mode, action, danger, value, placeholder } = item
  function finish(result: string | null) {
    if (useQueue.getState()[0] !== item) return
    useQueue.setState((queue) => queue.slice(1), true)
    item.resolve(result)
  }
  return (
    <AppDialog key={item.id} title={title} onClose={() => finish(null)}>
      <form
        className="ui-form"
        onSubmit={(event) => {
          event.preventDefault()
          const text = String(new FormData(event.currentTarget).get('text') ?? '').trim()
          if (mode !== 'input' || text) finish(text)
        }}
      >
        {message && <p className="ui-message">{message}</p>}
        {mode === 'input' && (
          <input
            name="text"
            aria-label={title}
            required
            pattern=".*\S.*"
            defaultValue={value}
            placeholder={placeholder}
            onFocus={(e) => e.target.select()}
          />
        )}
        <footer>
          {mode !== 'notice' && (
            <button type="button" data-initial-focus="" onClick={() => finish(null)}>
              取消
            </button>
          )}
          <button type="submit" className={danger ? 'ui-danger' : 'ink-btn'}>
            {action ?? (mode === 'notice' ? '知道了' : '确定')}
          </button>
        </footer>
      </form>
    </AppDialog>
  )
}

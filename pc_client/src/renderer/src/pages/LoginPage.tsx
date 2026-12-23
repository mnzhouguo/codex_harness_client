import { useState, type FormEvent } from 'react'
import { AppDialog } from '../components/AppDialog'
import { Mascot } from '../components/conversation/Mascot'
import { WindowControls } from '../components/shell/StudioChrome'
import { WorkspaceIcon } from '../components/ui/WorkspaceIcon'
import { useAppStore, type AppSnapshot } from '../stores/app_store'
import './login.css'

export function LoginPage() {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [visible, setVisible] = useState(false)
  const toggleLabel = visible ? '隐藏密码' : '显示密码'
  const [error, setError] = useState('')

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const data = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    setVisible(false)
    setError('')
    try {
      await window.api.workRequest({ op: 'login', ...data })
      // 登录响应可能先于状态推送到达，必须核对主进程的完整会话。
      const { work, hydrate } = useAppStore.getState()
      if (!work.account) {
        const snapshot = await window.api.getState() as AppSnapshot
        if (useAppStore.getState().work !== work) return
        if (!snapshot.work.account) throw Error(snapshot.work.error || '登录状态未同步，请重新登录')
        hydrate(snapshot)
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setError(
        /fetch failed|timeout/i.test(message)
          ? '无法连接任务平台，请检查网络或服务状态后重试。'
          : message.replace(/^.*Error: /, ''),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login-page">
      <header className="chrome">
        <WindowControls />
      </header>
      <main>
        <Mascot size={180} />
        <h1>鸿蒙 AI 大脑</h1>
        <button className="login-action" onClick={() => setOpen(true)}>
          登录
        </button>
      </main>
      {open && (
        <AppDialog
          title="员工登录"
          busy={busy}
          onClose={() => {
            setOpen(false)
            setVisible(false)
            setError('')
          }}
        >
          <form className="ui-form" onSubmit={signIn} aria-busy={busy}>
            <label>
              用户名
              <input name="name" autoComplete="username" placeholder="请输入用户名" required />
            </label>
            <div className="login-password">
              <label>
                密码
                <input
                  name="password"
                  type={visible ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="请输入密码"
                  required
                />
              </label>
              <button
                type="button"
                title={toggleLabel}
                aria-label={toggleLabel}
                disabled={busy}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setVisible(!visible)}
              >
                <WorkspaceIcon name={visible ? 'eyeOff' : 'eye'} size={17} />
              </button>
            </div>
            {error && <p role="alert">{error}</p>}
            <button type="submit" className="ink-btn" disabled={busy}>
              {busy ? '登录中…' : '登录'}
            </button>
          </form>
        </AppDialog>
      )}
    </div>
  )
}

import { useId, type ReactNode } from 'react'

export function PathField({
  label,
  value,
  onChange,
  file = false,
  placeholder,
  disabled,
  children,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  file?: boolean
  placeholder?: string
  disabled?: boolean
  children?: ReactNode
}) {
  const id = useId()
  const browse = async () => {
    const picked = await (file ? window.api.pickFile() : window.api.openDirectory())
    if (picked) onChange(picked)
  }

  return (
    <div className="path-field">
      <label htmlFor={id}>{label}</label>
      <div className="path-row">
        <input id={id} value={value} title={value} disabled={disabled} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="outline-btn" disabled={disabled} onClick={browse}>浏览</button>
        {children}
      </div>
    </div>
  )
}

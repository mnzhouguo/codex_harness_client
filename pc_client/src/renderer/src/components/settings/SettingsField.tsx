import { useId, type ComponentProps, type ReactNode } from 'react'

type Props = ComponentProps<'input'> & {
  label: string
  description: string
  suffix?: ReactNode
}

export function SettingsField({ label, description, suffix, ...input }: Props) {
  const id = useId()
  return (
    <div className="settings-row">
      <div>
        <label htmlFor={id}>{label}</label>
        <p id={id + '-description'}>{description}</p>
      </div>
      <div className="settings-control">
        <input id={id} aria-describedby={id + '-description'} {...input} />
        {suffix && <div className="settings-suffix">{suffix}</div>}
      </div>
    </div>
  )
}

export function PathField({
  label,
  value,
  onChange,
  onBrowse,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  onBrowse?: () => void
}) {
  return (
    <label className="path-field">
      {label}
      <div className="path-row">
        <input value={value} onChange={(e) => onChange(e.target.value)} />
        {onBrowse && (
          <button type="button" className="outline-btn" onClick={onBrowse}>
            浏览
          </button>
        )}
      </div>
    </label>
  )
}

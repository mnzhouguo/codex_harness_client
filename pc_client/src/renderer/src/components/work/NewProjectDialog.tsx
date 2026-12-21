export function NewProjectDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="dialog-mask">
      <div className="dialog new-project">
        <h2>新建项目</h2>
        <label>
          项目名称
          <input />
        </label>
        <label>
          项目目标
          <textarea />
        </label>
        <div className="dialog-actions">
          <button type="button" className="ghost" onClick={onClose}>
            取消
          </button>
          <button type="button" className="ink-btn" onClick={onClose}>
            创建
          </button>
        </div>
      </div>
    </div>
  )
}

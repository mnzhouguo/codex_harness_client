const glyphs = {
  arrowUp: '\ue003',
  bolt: '\ue004',
  bookOpen: '\ue005',
  check: '\ue006',
  chevronDown: '\ue007',
  chevronLeft: '\ue008',
  chevronRight: '\ue009',
  copy: '\ue00c',
  eye: '\ue00e',
  eyeOff: '\ue00f',
  fileDocument: '\ue010',
  infoCircle: '\ue017',
  plus: '\ue01b',
  plusComposer: '\ue01c',
  search: '\ue01e',
  settingsCog: '\ue01f',
  sidebarCollapseRight: '\ue020',
  sidebarLeft: '\ue021',
  sidebarRight: '\ue022',
  soundOnReadOutLoudSpeaker: '\ue023',
  stopOutline: '\ue024',
  thumbDown: '\ue026',
  thumbUp: '\ue027',
  xCrossed: '\ue029',
} as const

export function WorkspaceIcon({
  name,
  size = 16,
  className,
}: {
  name: keyof typeof glyphs
  size?: number
  className?: string
}) {
  return (
    <span className={`ws-icon${className ? ` ${className}` : ''}`} style={{ fontSize: size }} aria-hidden>
      {glyphs[name]}
    </span>
  )
}

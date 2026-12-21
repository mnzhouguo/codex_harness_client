const glyphs = {
  fileOpen: 0xf05f9,
  edit: 0xf00d,
  visibility: 0xf4a1,
  save: 0xf334,
  menuBook: 0xf1c2,
  folderOpen: 0xe2a4,
  insertDriveFile: 0xf12d,
  link: 0xe380,
  rateReview: 0xf2ea,
  badgeOutlined: 0xeeb8,
  keyboardArrowDown: 0xe353,
  keyboardArrowRight: 0xe355,
  arrowOutward: 0xf0852,
  check: 0xe156,
  addCircleOutline: 0xe050,
  folderOutlined: 0xf091,
  taskAltOutlined: 0xf428,
  lightbulbOutline: 0xe37c,
  person: 0xe491,
  search: 0xe567,
  refresh: 0xe514,
  add: 0xe047,
  arrowBack: 0xe092,
  mic: 0xe3e1,
  micNone: 0xe3e4,
  chevronRight: 0xe15f,
  forumOutlined: 0xf0b0,
  viewKanbanOutlined: 0xf0690,
  checklistRtlOutlined: 0xef4b,
  folderOpenOutlined: 0xf090,
  tune: 0xe683,
  personAddAlt1Outlined: 0xf275,
} as const

export function MaterialIcon({
  name,
  size = 17,
}: {
  name: keyof typeof glyphs
  size?: number
}) {
  return (
    <span className="material-icon" style={{ fontSize: size }} aria-hidden>
      {String.fromCodePoint(glyphs[name])}
    </span>
  )
}

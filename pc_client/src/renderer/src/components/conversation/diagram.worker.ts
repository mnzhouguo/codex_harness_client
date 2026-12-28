import mermaid from 'mermaid'

mermaid.initialize({
  securityLevel: 'stricter',
  theme: 'base',
  fontFamily: 'Arial, Microsoft YaHei, PingFang SC, sans-serif',
  themeVariables: {
    mainBkg: '#e6f6f1',
    primaryBorderColor: '#338678',
    primaryTextColor: '#153c39',
    lineColor: '#516c85',
    clusterBkg: '#f4f8fc',
    clusterBorder: '#adc2d7',
    edgeLabelBackground: '#ffffff',
    secondaryColor: '#ecf2ff',
    tertiaryColor: '#f8fafc',
    critBkgColor: '#ffe5c9',
    critBorderColor: '#d48a3b',
    critTextColor: '#7e400b',
    taskBkgColor: '#daf3ed',
    taskBorderColor: '#348778',
    taskTextColor: '#143e39',
    sectionBkgColor: '#e9eff5',
    altSectionBkgColor: '#fafcfe',
    gridColor: '#b0c3d1',
  },
  gantt: {
    useWidth: 850,
    barHeight: 30,
    barGap: 8,
    leftPadding: 100,
    rightPadding: 45,
    fontSize: 14,
    sectionFontSize: 14,
    topPadding: 65,
  },
  flowchart: { nodeSpacing: 32, rankSpacing: 36, padding: 10, minNodeWidth: 66, groupTitlePosition: 'auto' },
})

self.onmessage = async ({ data }: MessageEvent<string>) => {
  try {
    const { svg } = await mermaid.render('diagram', data)
    const box = /viewBox="([^"]+)"/.exec(svg)?.[1].split(/\s+/).map(Number)
    if (!box || !(box[2] > 0 && box[3] > 0)) throw new Error()
    self.postMessage({ svg, width: box[2], height: box[3] })
  } catch (error) {
    const line = error instanceof Error && 'line' in error ? Number(error.line) : 0
    self.postMessage({ error: line ? '第 ' + line + ' 行附近有语法错误' : '无法解析这段 Mermaid 图表' })
  }
}

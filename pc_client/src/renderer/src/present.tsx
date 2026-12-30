import { createRoot } from 'react-dom/client'
import { DocumentPreview } from './components/preview/DocumentPreview'

const root = document.getElementById('root')!
function documentView(name: string, encoded: string) {
  const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0))
  createRoot(root).render(/\.(txt|md)$/i.test(name)
    ? <pre>{new TextDecoder().decode(bytes)}</pre> : <DocumentPreview path={name} data={bytes}/>)
}

type Crop = { x: number; y: number; w: number; h: number }
async function regionView(rect: Crop, fps: number) {
  const capture = await navigator.mediaDevices.getDisplayMedia({
    video: {width:{ideal:7680},height:{ideal:4320},frameRate:{ideal:fps,max:fps}}, audio:false,
  })
  const source = document.createElement('video')
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', {alpha:false})!
  source.muted = true
  source.srcObject = capture
  await source.play()
  const { videoWidth: w, videoHeight: h } = source
  const left = Math.ceil(rect.x * w), top = Math.ceil(rect.y * h)
  const width = Math.floor((rect.x + rect.w) * w) - left
  const height = Math.floor((rect.y + rect.h) * h) - top
  if (width < 2 || height < 2) throw Error('区域太小')
  canvas.width = width
  canvas.height = height
  root.replaceChildren(canvas)
  const stop = () => {
    ctx.clearRect(0,0,width,height)
    capture.getTracks().forEach(track => track.stop())
    window.close()
  }
  capture.getVideoTracks()[0].onended = stop
  function draw() {
    if (source.videoWidth !== w || source.videoHeight !== h) return stop()
    ctx.drawImage(source,left,top,width,height,0,0,width,height)
    source.requestVideoFrameCallback(draw)
  }
  draw()
}
Object.assign(window, { documentView, regionView })

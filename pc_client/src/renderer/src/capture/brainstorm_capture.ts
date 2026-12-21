let stream: MediaStream | null = null

export async function startCapture(): Promise<void> {
  stream = await navigator.mediaDevices.getUserMedia({ audio: true })
}

export function stopCapture(): void {
  stream?.getTracks().forEach((t) => t.stop())
  stream = null
}

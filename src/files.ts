export function safeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').trim() || '辞書'
}

export function downloadText(content: string, fileName: string, type: string, withBom = false): void {
  const blob = new Blob(withBom ? ['\uFEFF', content] : [content], { type })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.click()
  URL.revokeObjectURL(url)
}

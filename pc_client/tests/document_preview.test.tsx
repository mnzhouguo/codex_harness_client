/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { FilePreview } from '../src/renderer/src/components/delivery/FilePreview'
import { AssetDocument } from '../src/renderer/src/components/work/AssetDocument'
import { DocumentPreview } from '../src/renderer/src/components/preview/DocumentPreview'
import { useAppStore } from '../src/renderer/src/stores/app_store'

vi.mock('../src/renderer/src/components/preview/DocxPreview', () => ({
  default: ({ name, data }: { name: string; data: Uint8Array }) => (
    <div>{name + ' ' + new TextDecoder().decode(data)}</div>
  ),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

it('opens workspace and conversation documents through the shared Word viewer', async () => {
  const readFile = vi.fn().mockResolvedValue(btoa('workspace'))
  vi.stubGlobal('api', { readFile })
  useAppStore.setState({ activeId: 'chat' })
  const path = 'reports/交付.DOCX'
  render(<FilePreview path={path} text="" editing={false} draft="" onDraft={() => {}} />)
  expect(await screen.findByText('交付.DOCX workspace')).toBeTruthy()
  expect(readFile).toHaveBeenCalledWith('chat', path, 'base64')
  expect(readFile).toHaveBeenCalledTimes(1)
})

it.each([null, 'team'])('uses the same Word viewer for assets in project %s', async (project) => {
  const workRequest = vi.fn().mockResolvedValue({ version: 1, data: btoa('asset') })
  vi.stubGlobal('api', { workRequest })
  render(
    <AssetDocument
      asset={{
        id: 'doc',
        name: '资料.docx',
        kind: 'file',
        size: 5,
        updatedAt: 1,
      }}
      project={project}
      scope={project ?? 'personal'}
      owner={!project}
      initialEdit={false}
    />,
  )
  expect(await screen.findByText('资料.docx asset')).toBeTruthy()
  expect(workRequest).toHaveBeenCalledWith({
    op: 'asset_read',
    project,
    id: 'doc',
  })
  expect(workRequest).toHaveBeenCalledTimes(1)
})

it('does not send an unknown format to the media viewer', () => {
  render(<DocumentPreview path="unknown.bin" data={new Uint8Array()} />)
  expect(screen.getByText('暂不支持预览这种文件。')).toBeTruthy()
})

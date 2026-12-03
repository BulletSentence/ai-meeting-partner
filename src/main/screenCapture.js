import { desktopCapturer, screen } from 'electron'
import { execFile } from 'child_process'
import { mkdtemp, readFile, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { promisify } from 'util'
import Tesseract from 'tesseract.js'

const execFileAsync = promisify(execFile)

function isKdeWayland() {
  return process.platform === 'linux' &&
    process.env.XDG_SESSION_TYPE === 'wayland' &&
    /\bKDE\b/i.test(process.env.XDG_CURRENT_DESKTOP || '')
}

async function captureKdeDesktop(windowToExclude) {
  const tempDirectory = await mkdtemp(join(tmpdir(), 'interview-screen-'))
  const imagePath = join(tempDirectory, 'screen.png')
  const shouldRestoreWindow = windowToExclude && !windowToExclude.isDestroyed() && windowToExclude.isVisible()

  try {
    if (shouldRestoreWindow) {
      windowToExclude.hide()
      // Let the compositor repaint before Spectacle captures the full desktop.
      await new Promise((resolve) => setTimeout(resolve, 180))
    }
    await execFileAsync('spectacle', ['--background', '--fullscreen', '--nonotify', '--output', imagePath], {
      timeout: 30_000
    })
    return await readFile(imagePath)
  } finally {
    if (shouldRestoreWindow && !windowToExclude.isDestroyed()) windowToExclude.show()
    await rm(tempDirectory, { recursive: true, force: true })
  }
}

async function captureElectronDesktop() {
  const primaryDisplay = screen.getPrimaryDisplay()
  const captureWidth = Math.round(primaryDisplay.size.width * primaryDisplay.scaleFactor)
  const captureHeight = Math.round(primaryDisplay.size.height * primaryDisplay.scaleFactor)
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: captureWidth, height: captureHeight }
  })
  const primarySource =
    sources.find((source) => source.display_id === String(primaryDisplay.id)) || sources[0]
  if (!primarySource) throw new Error('No screen source detected.')
  return primarySource.thumbnail.toPNG()
}

/**
 * Captures the full desktop and extracts text using Tesseract.js OCR.
 * @returns {Promise<string>} The extracted text string.
 */
export async function captureScreenAndExtractText(windowToExclude = null) {
  // Electron's Wayland screen capture goes through a chooser. Spectacle can capture KDE directly.
  const image = isKdeWayland()
    ? await captureKdeDesktop(windowToExclude)
    : await captureElectronDesktop()
  const { data: { text } } = await Tesseract.recognize(image, 'eng')
  return text ? text.trim() : ''
}

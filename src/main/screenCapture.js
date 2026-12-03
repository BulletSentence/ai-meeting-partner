import { desktopCapturer, screen } from 'electron'
import Tesseract from 'tesseract.js'

/**
 * Captures the primary screen and extracts text using Tesseract.js OCR.
 * @returns {Promise<string>} The extracted text string.
 */
export async function captureScreenAndExtractText() {
  try {
    const primaryDisplay = screen.getPrimaryDisplay()
    const captureWidth = Math.round(primaryDisplay.size.width * primaryDisplay.scaleFactor)
    const captureHeight = Math.round(primaryDisplay.size.height * primaryDisplay.scaleFactor)
    // Preserve the display's native detail so small code text remains readable to OCR.
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: captureWidth, height: captureHeight }
    })

    const primarySource =
      sources.find((source) => source.display_id === String(primaryDisplay.id)) || sources[0]
    if (!primarySource) {
      throw new Error('No screen source detected.')
    }

    // 2. Convert thumbnail image to a data URL format
    const dataUrl = primarySource.thumbnail.toDataURL()

    // 3. Run Tesseract OCR on the data URL image
    const { data: { text } } = await Tesseract.recognize(dataUrl, 'eng')

    return text ? text.trim() : ''
  } catch (err) {
    console.error(`[Screen Capture] OCR extraction failed: ${err.message}`)
    return ''
  }
}

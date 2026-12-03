import { app, shell, BrowserWindow, dialog, ipcMain, globalShortcut } from 'electron'
import { join } from 'path'
import fs from 'fs/promises'
import { execFileSync } from 'node:child_process'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { startAudioCapture } from './audioCapture'
import { configureTranscriber as configureVosk, processAudioStream as processVosk } from './transcriber'
import { configureTranscriber as configureWhisper, processAudioStream as processWhisper, stopTranscriber as stopWhisper, setTranscriptionHandlers, getTranscriberStatus, listTranscriptionModels, buildWhisperPrompt, getTranscriberPrompt, CHANNEL_OTHERS, CHANNEL_ME } from './whisperTranscriber'
import { isUsableTranscript } from './transcriptFilter'
import { isLikelyInterviewQuestion } from './questionDetector'
import { buildChallengePrompt } from './challengePrompt'
import {
  configureAI,
  generateInterviewHelp,
  getConversationHistory,
  getDefaultCandidateProfile
} from './aiService'
import { captureScreenAndExtractText } from './screenCapture'
import { saveInterviewSession } from './sessionLogger'
import { getProviderState, addProviderKey, removeProvider, selectAgentModel, refreshProviderModels, configureOllama } from './providerSettings'
import { setKwinPrivacy } from './kwinPrivacy'
import { buildCandidateContext } from './candidateContext'

let mainWindow = null

// Rolling context variables
let transcriptSentences = []
let aiTimeout = null

// Session state variables
let currentInterviewData = null
let audioCaptureProcess = null
let transcriptionEngine = 'vosk'
let interviewTranscript = []
let answerGeneration = 0
let challengeCapturePending = false
let contextFolder = ''
let contextIndex = null
let contextError = ''
let contextTask = Promise.resolve()
let contextBusy = false

function contextStatus() {
  return { folder: contextFolder, summary: contextIndex?.summary ?? null, error: contextError }
}

function updateContext(operation) {
  if (contextBusy) return contextTask
  contextBusy = true
  contextTask = Promise.resolve().then(operation).catch(() => {
    contextError = 'Não foi possível carregar a pasta de contexto. Confira o acesso ou selecione outra pasta.'
  }).finally(() => {
    contextBusy = false
  })
  return contextTask
}

function contextSettingsPath() {
  return join(app.getPath('userData'), 'candidate-context.json')
}

async function loadSavedContext() {
  const saved = await fs.readFile(contextSettingsPath(), 'utf8').catch((error) => {
    if (error.code !== 'ENOENT') throw error
    return '{}'
  })
  const { folder } = JSON.parse(saved)
  if (typeof folder !== 'string' || !folder) return
  contextFolder = folder
  contextIndex = await buildCandidateContext(folder)
}
const CONTENT_PROTECTION_SUPPORTED = process.platform === 'darwin' || process.platform === 'win32'
function supportsKwinPrivacy() {
  if (process.platform !== 'linux' || !process.env.XDG_CURRENT_DESKTOP?.toLowerCase().includes('kde') || process.env.XDG_SESSION_TYPE !== 'wayland') return false
  try {
    const version = execFileSync('kwin_wayland', ['--version'], { encoding: 'utf8', timeout: 2000 }).match(/kwin (\d+)\.(\d+)/i)
    return Boolean(version && (Number(version[1]) > 6 || (Number(version[1]) === 6 && Number(version[2]) >= 7)))
  } catch {
    return false
  }
}
const KWIN_PRIVACY_AVAILABLE = supportsKwinPrivacy()
let kwinPrivacyEnabled = false
let kwinPrivacySetup = Promise.resolve()

function getPrivacyState() {
  return {
    supported: CONTENT_PROTECTION_SUPPORTED || KWIN_PRIVACY_AVAILABLE,
    enabled: CONTENT_PROTECTION_SUPPORTED ? Boolean(mainWindow?.isContentProtected()) : kwinPrivacyEnabled,
    mode: KWIN_PRIVACY_AVAILABLE ? 'kwin' : CONTENT_PROTECTION_SUPPORTED ? 'native' : 'unsupported'
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 670,
    show: false,
    autoHideMenuBar: true,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  if (CONTENT_PROTECTION_SUPPORTED) mainWindow.setContentProtection(true)

  globalShortcut.register('CommandOrControl+Shift+S', () => void captureChallenge())

  mainWindow.on('ready-to-show', () => {
    if (mainWindow) {
      mainWindow.show()
      mainWindow.setAlwaysOnTop(true)
      if (KWIN_PRIVACY_AVAILABLE) {
        kwinPrivacySetup = setKwinPrivacy(process.pid, true).then(() => { kwinPrivacyEnabled = true }).catch((error) => {
          console.warn('[Privacy] KWin capture exclusion unavailable:', error.message)
        })
      }
    }
  })
  mainWindow.on('restore', () => {
    mainWindow?.setSkipTaskbar(true)
    mainWindow?.setIgnoreMouseEvents(false)
    mainWindow?.setAlwaysOnTop(true)
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

let currentAudioSource = 'system'
let lastAudioLevelSentTime = 0

function calculateAndSendAudioLevel(chunk) {
  const now = Date.now()
  if (now - lastAudioLevelSentTime < 100) {
    return
  }

  if (!chunk || chunk.length < 2) {
    return
  }

  let sum = 0
  let sampleCount = 0
  for (let i = 0; i < chunk.length - 1; i += 2) {
    const sample = chunk.readInt16LE(i)
    sum += sample * sample
    sampleCount++
  }

  if (sampleCount === 0) return

  const rms = Math.sqrt(sum / sampleCount)
  const referenceMaxRms = 8000
  const rawLevel = (rms / referenceMaxRms) * 100
  const level = Math.min(100, Math.max(0, Math.floor(rawLevel)))

  lastAudioLevelSentTime = now
  if (mainWindow) {
    mainWindow.webContents.send('audio-level', level)
  }
}

function sendAnswer(question, generation, options) {
  return generateInterviewHelp(question, (answer, provider) => {
    if (!currentInterviewData || generation !== answerGeneration) return
    mainWindow?.webContents.send('on-ai-answer', { answer, provider })
  }, options)
}

async function captureChallenge() {
  if (!currentInterviewData) return { ok: false, message: 'Start an interview first.' }
  if (challengeCapturePending) return { ok: false, message: 'A screen capture is already running.' }
  challengeCapturePending = true
  if (aiTimeout) clearTimeout(aiTimeout)
  aiTimeout = null
  const generation = ++answerGeneration
  mainWindow?.webContents.send('challenge-status', 'Reading the challenge on screen…')
  try {
    const screenText = await captureScreenAndExtractText(mainWindow)
    if (!currentInterviewData || generation !== answerGeneration) {
      return { ok: false, message: 'Interview ended before the capture finished.' }
    }
    const request = buildChallengePrompt(screenText)
    if (!request) {
      const message = 'No readable text found. Enlarge the challenge and try again.'
      mainWindow?.webContents.send('challenge-status', message)
      return { ok: false, message }
    }
    mainWindow?.webContents.send('challenge-status', 'Generating a code solution…')
    await sendAnswer(request, generation, { mode: 'challenge' })
    mainWindow?.webContents.send('challenge-status', '')
    return { ok: true, characters: screenText.length }
  } catch (error) {
    const message = `Could not solve the screen challenge: ${error.message}`
    mainWindow?.webContents.send('challenge-status', message)
    return { ok: false, message }
  } finally {
    challengeCapturePending = false
  }
}

function acceptTranscription(text, source, metrics = {}) {
  if (!currentInterviewData || !text?.trim()) return
  if (transcriptionEngine === 'whisper' && !isUsableTranscript(text, {
    ...metrics,
    prompt: getTranscriberPrompt()
  })) return
  const entry = { timestamp: new Date().toISOString(), source, text: text.trim() }
  interviewTranscript.push(entry)
  transcriptSentences.push(`${source === 'mic' ? 'Candidate' : 'Interviewer'}: ${entry.text}`)
  if (transcriptSentences.length > 30) transcriptSentences.shift()
  mainWindow?.webContents.send('on-transcription', entry)
  if (source === 'mic' || isLikelyInterviewQuestion(entry.text)) {
    if (aiTimeout) clearTimeout(aiTimeout)
    const generation = ++answerGeneration
    const recent = interviewTranscript.slice(-6)
    const question = recent.findLast((turn) => turn.source !== 'mic')?.text || entry.text
    const context = transcriptSentences.slice(-6).join('\n')
    aiTimeout = setTimeout(() => sendAnswer(context, generation, { question }), 350)
  }
}

function switchAudioSource(source) {
  if (source !== 'mic' && source !== 'system') return
  currentAudioSource = source
  if (audioCaptureProcess) {
    audioCaptureProcess.kill()
    audioCaptureProcess = null
  }
  if (!currentInterviewData) return
  const captureSource = source
  audioCaptureProcess = startAudioCapture((chunk) => {
    if (!currentInterviewData || currentAudioSource !== captureSource) return
    calculateAndSendAudioLevel(chunk)
    if (transcriptionEngine === 'whisper') {
      processWhisper(chunk, captureSource === 'mic' ? CHANNEL_ME : CHANNEL_OTHERS)
    } else {
      processVosk(chunk, (text) => acceptTranscription(text, captureSource))
    }
  }, captureSource)
}

async function handleStopSession() {
  if (aiTimeout) clearTimeout(aiTimeout)
  aiTimeout = null
  answerGeneration++
  if (audioCaptureProcess) {
    audioCaptureProcess.kill()
    audioCaptureProcess = null
  }
  if (!currentInterviewData) return
  if (transcriptionEngine === 'whisper') await stopWhisper()
  const data = currentInterviewData
  currentInterviewData = null
  await saveInterviewSession(data, getConversationHistory(), interviewTranscript)
  interviewTranscript = []
}

// IPC: Minimize Window
ipcMain.on('minimize-window', () => {
  if (mainWindow) mainWindow.minimize()
})

// IPC: Close Window
ipcMain.on('close-window', () => {
  app.quit()
})

// IPC: Stop Interview Session Manually
ipcMain.handle('stop-interview', async () => {
  console.log('[Main] Stopping interview session manually.')
  await handleStopSession()

  // Unlock mouse events and notify renderer
  if (mainWindow) {
    mainWindow.setIgnoreMouseEvents(false)
    mainWindow.webContents.send('window-unlocked', true)
  }
})

// IPC: Start Interview Session
ipcMain.handle('start-interview', async (_event, data) => {
  await contextTask
  if (currentInterviewData) return
  // Load the matching local speech recognition model before audio capture begins.
  const candidateProfile = configureAI(data, contextIndex)
  currentInterviewData = { ...candidateProfile, transcriberModel: data.transcriberModel || '' }
  const status = getTranscriberStatus()
  transcriptionEngine = status.ready && configureWhisper(candidateProfile.language, data.transcriberModel || '', {
    prompt: buildWhisperPrompt({ meetingContext: `${candidateProfile.jobRole} interview. ${candidateProfile.name}`, terms: [], language: candidateProfile.language })
  }) ? 'whisper' : 'vosk'
  if (transcriptionEngine === 'vosk') configureVosk(candidateProfile.language)
  setTranscriptionHandlers({
    onFinal: (entry) => acceptTranscription(entry.text, entry.channel === CHANNEL_ME ? 'mic' : 'system', { noSpeechProbability: entry.noSpeechProbability, confidence: entry.confidence, durationMs: entry.endMs - entry.startMs }),
    onPartial: (entry) => mainWindow?.webContents.send('on-transcription-partial', entry.text)
  })
  mainWindow?.webContents.send('transcription-engine', transcriptionEngine)

  // Configure AI prompt instructions

  // Reset transcript array
  transcriptSentences = []
  interviewTranscript = []
  answerGeneration++
  if (aiTimeout) {
    clearTimeout(aiTimeout)
    aiTimeout = null
  }

  // Start audio capture in system monitor mode initially
  switchAudioSource('system')

  // Lock click-through on start
  if (mainWindow) {
    mainWindow.setIgnoreMouseEvents(true, { forwardToDesktop: true })
    mainWindow.webContents.send('window-unlocked', false)
  }
})

// IPC: Toggle Audio Source
ipcMain.on('toggle-audio-source', (_event, source) => {
  switchAudioSource(source)
})

ipcMain.handle('capture-challenge', () => captureChallenge())

// IPC: Interactive and Clickthrough Window Hover controls
ipcMain.on('set-window-interactive', () => {
  if (mainWindow) {
    mainWindow.setIgnoreMouseEvents(false)
  }
})

ipcMain.on('set-window-clickthrough', () => {
  if (mainWindow) {
    mainWindow.setIgnoreMouseEvents(true, { forwardToDesktop: true })
  }
})

// IPC: Standard Window Maximize
ipcMain.on('maximize-window', () => {
  if (mainWindow) {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize()
    } else {
      mainWindow.maximize()
    }
  }
})

// IPC Handler: Read and return historical interview sessions
ipcMain.handle('get-saved-sessions', async () => {
  try {
    const dir = join(process.cwd(), 'interviews')
    await fs.mkdir(dir, { recursive: true })
    const files = await fs.readdir(dir)
    const sessions = []
    for (const file of files) {
      if (file.endsWith('.json')) {
        const filePath = join(dir, file)
        try {
          const content = await fs.readFile(filePath, 'utf-8')
          sessions.push({ filename: file, data: JSON.parse(content) })
        } catch (error) {
          console.warn(`[Main] Skipping unreadable interview ${file}: ${error.message}`)
        }
      }
    }
    // Sort descending by filename timestamp
    sessions.sort((a, b) => b.filename.localeCompare(a.filename))
    return sessions
  } catch (err) {
    console.error('[Main] get-saved-sessions failed:', err.message)
    return []
  }
})

ipcMain.handle('get-content-protection', async () => {
  await kwinPrivacySetup
  return getPrivacyState()
})
ipcMain.handle('set-content-protection', async (_event, enabled) => {
  await kwinPrivacySetup
  if (CONTENT_PROTECTION_SUPPORTED) mainWindow?.setContentProtection(enabled === true)
  else if (KWIN_PRIVACY_AVAILABLE) {
    await setKwinPrivacy(process.pid, enabled === true)
    kwinPrivacyEnabled = enabled === true
  }
  return getPrivacyState()
})
ipcMain.handle('ai-providers:get', () => getProviderState())
ipcMain.handle('ai-providers:add-key', (_event, key) => addProviderKey(key))
ipcMain.handle('ai-providers:remove', (_event, id) => removeProvider(id))
ipcMain.handle('ai-providers:select', (_event, { provider, model }) => selectAgentModel(provider, model))
ipcMain.handle('ai-providers:refresh', (_event, id) => refreshProviderModels(id))
ipcMain.handle('ai-providers:ollama', (_event, options) => configureOllama(options))

// Persistent profile values are intentionally exposed without API keys.
ipcMain.handle('get-transcription-options', () => ({ status: getTranscriberStatus(), models: listTranscriptionModels() }))

ipcMain.handle('get-default-candidate-profile', () => getDefaultCandidateProfile())

ipcMain.handle('candidate-context:get', async () => {
  await contextTask
  return contextStatus()
})
ipcMain.handle('candidate-context:select', async () => {
  await updateContext(async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: 'Selecionar pasta de contexto',
      defaultPath: contextFolder || undefined,
      properties: ['openDirectory']
    })
    if (canceled || !filePaths.length) return
    const folder = filePaths[0]
    const index = await buildCandidateContext(folder)
    const settings = contextSettingsPath()
    const temporary = `${settings}.tmp`
    try {
      await fs.writeFile(temporary, JSON.stringify({ folder }), { mode: 0o600 })
      await fs.rename(temporary, settings)
    } finally {
      await fs.rm(temporary, { force: true }).catch(() => {})
    }
    contextFolder = folder
    contextIndex = index
    contextError = ''
  })
  return contextStatus()
})
ipcMain.handle('candidate-context:refresh', async () => {
  await updateContext(async () => {
    if (!contextFolder) return
    contextIndex = await buildCandidateContext(contextFolder)
    contextError = ''
  })
  return contextStatus()
})
ipcMain.handle('candidate-context:remove', async () => {
  await updateContext(async () => {
    await fs.rm(contextSettingsPath(), { force: true })
    contextFolder = ''
    contextIndex = null
    contextError = ''
  })
  return contextStatus()
})

// App Lifecycle
app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.electron')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  void updateContext(loadSavedContext)
  createWindow()

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  handleStopSession()
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('will-quit', () => {
  handleStopSession()
  globalShortcut.unregisterAll()
})

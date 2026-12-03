import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

// Custom APIs for renderer
const api = {
  onTranscription: (callback) => ipcRenderer.on('on-transcription', (_event, value) => callback(value)),
  onTranscriptionPartial: (callback) => ipcRenderer.on('on-transcription-partial', (_event, value) => callback(value)),
  onTranscriptionEngine: (callback) => ipcRenderer.on('transcription-engine', (_event, value) => callback(value)),
  getTranscriptionOptions: () => ipcRenderer.invoke('get-transcription-options'),
  onAiAnswer: (callback) => ipcRenderer.on('on-ai-answer', (_event, value) => callback(value)),
  onChallengeStatus: (callback) => ipcRenderer.on('challenge-status', (_event, value) => callback(value)),
  captureChallenge: () => ipcRenderer.invoke('capture-challenge'),
  startInterview: (data) => ipcRenderer.invoke('start-interview', data),
  stopInterview: () => ipcRenderer.invoke('stop-interview'),
  minimize: () => ipcRenderer.send('minimize-window'),
  close: () => ipcRenderer.send('close-window'),
  onWindowLockChange: (cb) => ipcRenderer.on('window-unlocked', (_e, val) => cb(val)),
  getContentProtection: () => ipcRenderer.invoke('get-content-protection'),
  setContentProtection: (enabled) => ipcRenderer.invoke('set-content-protection', enabled),
  getAiProviders: () => ipcRenderer.invoke('ai-providers:get'),
  addAiProviderKey: (key) => ipcRenderer.invoke('ai-providers:add-key', key),
  removeAiProvider: (id) => ipcRenderer.invoke('ai-providers:remove', id),
  selectAgentModel: (provider, model) => ipcRenderer.invoke('ai-providers:select', { provider, model }),
  refreshAiModels: (id) => ipcRenderer.invoke('ai-providers:refresh', id),
  configureOllama: (options) => ipcRenderer.invoke('ai-providers:ollama', options),
  getDefaultCandidateProfile: () => ipcRenderer.invoke('get-default-candidate-profile'),
  getCandidateContext: () => ipcRenderer.invoke('candidate-context:get'),
  selectCandidateContext: () => ipcRenderer.invoke('candidate-context:select'),
  refreshCandidateContext: () => ipcRenderer.invoke('candidate-context:refresh'),
  removeCandidateContext: () => ipcRenderer.invoke('candidate-context:remove'),
  getSavedSessions: () => ipcRenderer.invoke('get-saved-sessions'),
  toggleAudioSource: (source) => ipcRenderer.send('toggle-audio-source', source),
  onAudioLevel: (cb) => ipcRenderer.on('audio-level', (_e, val) => cb(val)),
  setWindowInteractive: () => ipcRenderer.send('set-window-interactive'),
  setWindowClickthrough: () => ipcRenderer.send('set-window-clickthrough'),
  maximize: () => ipcRenderer.send('maximize-window')
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  window.electron = electronAPI
  window.api = api
}

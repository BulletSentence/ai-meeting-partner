import { useEffect, useState } from 'react'

// eslint-disable-next-line react/prop-types
export default function ProviderSettings({ onClose }) {
  const [state, setState] = useState(null)
  const [key, setKey] = useState('')
  const [url, setUrl] = useState('http://localhost:11434')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const refresh = () => window.api.getAiProviders().then((next) => {
    setState(next)
    setUrl(next.providers.find((provider) => provider.id === 'ollama')?.url || 'http://localhost:11434')
  })
  useEffect(() => { refresh().catch((error) => setMessage(error.message)) }, [])
  async function run(action, success) {
    setBusy(true)
    setMessage('')
    try {
      await action()
      await refresh()
      setMessage(success)
      return true
    } catch (error) {
      setMessage(error.message)
      return false
    } finally {
      setBusy(false)
    }
  }
  return <div className="settings-backdrop" onClick={onClose}>
    <div role="dialog" aria-modal="true" aria-label="AI provider settings" className="settings-dialog" onClick={(event) => event.stopPropagation()}>
      <header className="settings-header"><h2>AI providers</h2><button onClick={onClose}>Close</button></header>
      <p>Enter an OpenAI, Claude, or Gemini key. It is verified and stored encrypted by the system.</p>
      <form className="settings-key-form" onSubmit={async (event) => { event.preventDefault(); if (await run(() => window.api.addAiProviderKey(key), 'Key saved.')) setKey('') }}>
        <input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(event) => setKey(event.target.value)} placeholder="sk-…, sk-ant-…, or AIza…" aria-label="API key" />
        <button disabled={busy || !key.trim()}>{busy ? 'Checking…' : 'Add key'}</button>
      </form>
      {state && !state.encryptionAvailable && <p role="alert">System encryption is unavailable. Cloud keys cannot be saved here.</p>}
      {message && <p role="status" className="settings-message">{message}</p>}
      <div className="provider-list">
        {state?.providers.filter((provider) => provider.id !== 'ollama').map((provider) => <section key={provider.id} className="provider-item">
          <div><strong>{provider.label}</strong> {state.primary === provider.id && <span className="provider-active">Selected</span>}<small>{provider.configured ? `Key ${provider.hint}` : 'No key configured'}</small></div>
          {provider.configured && <div className="provider-actions">
            <select aria-label={`${provider.label} model`} value={provider.model} disabled={busy} onChange={(event) => run(() => window.api.selectAgentModel(provider.id, event.target.value), 'Model selected.')}>
              {provider.models.map((model) => <option key={model} value={model}>{model}</option>)}
            </select>
            <button disabled={busy} onClick={() => run(() => window.api.refreshAiModels(provider.id), 'Models refreshed.')}>Refresh</button>
            <button disabled={busy} onClick={() => run(() => window.api.removeAiProvider(provider.id), 'Key removed.')}>Remove</button>
          </div>}
        </section>)}
        {state?.providers.filter((provider) => provider.id === 'ollama').map((provider) => <section key="ollama" className="provider-item">
          <div><strong>Ollama local</strong> {state.primary === 'ollama' && <span className="provider-active">Selected</span>}<small>{provider.configured ? 'Ready' : 'Disabled'}</small></div>
          <div className="provider-actions">
            <input aria-label="Ollama URL" value={url} onChange={(event) => setUrl(event.target.value)} />
            <button disabled={busy} onClick={() => run(() => window.api.configureOllama({ enabled: !provider.enabled, url }), provider.enabled ? 'Ollama disabled.' : 'Ollama enabled.')}>{provider.enabled ? 'Disable' : 'Enable'}</button>
            {provider.configured && <select aria-label="Ollama model" value={provider.model} disabled={busy} onChange={(event) => run(() => window.api.selectAgentModel('ollama', event.target.value), 'Model selected.')}>
              {provider.models.map((model) => <option key={model} value={model}>{model}</option>)}
            </select>}
          </div>
        </section>)}
      </div>
    </div>
  </div>
}

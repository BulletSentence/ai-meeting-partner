import { execFile } from 'node:child_process'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export async function setKwinPrivacy(pid, enabled) {
  const directory = await mkdtemp(join(tmpdir(), 'interview-copilot-kwin-'))
  const file = join(directory, 'privacy.js')
  const name = `interview-copilot-${pid}-${Date.now()}`
  // KWin owns the screencast pipeline on KDE Wayland. Match only this app's window.
  const script = `
    const windows = workspace.windowList().filter(window => window.pid === ${Number(pid)});
    if (windows.length === 0) throw new Error('Copilot window not found in KWin');
    for (const window of windows) {
      if (typeof window.excludeFromCapture !== 'boolean') throw new Error('KWin capture exclusion unavailable');
      window.excludeFromCapture = ${enabled === true};
      window.keepAbove = true;
    }
  `
  await writeFile(file, script, { mode: 0o600 })
  try {
    const { stdout } = await execFileAsync('gdbus', [
      'call', '--session', '--dest', 'org.kde.KWin', '--object-path', '/Scripting',
      '--method', 'org.kde.kwin.Scripting.loadScript', file, name
    ], { timeout: 5000 })
    const id = Number(stdout.match(/\((-?\d+),?\)/)?.[1])
    if (!Number.isInteger(id) || id < 0) throw new Error('Could not load KWin privacy script')
    try {
      await execFileAsync('gdbus', [
        'call', '--session', '--dest', 'org.kde.KWin', '--object-path', `/Scripting/Script${id}`,
        '--method', 'org.kde.kwin.Script.run'
      ], { timeout: 5000 })
    } finally {
      await execFileAsync('gdbus', [
        'call', '--session', '--dest', 'org.kde.KWin', '--object-path', '/Scripting',
        '--method', 'org.kde.kwin.Scripting.unloadScript', name
      ], { timeout: 5000 }).catch(() => {})
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

# Interview Copilot

Desktop copilot for **interviews in English**. It transcribes the interviewer locally and suggests short, natural answers based on your candidate profile, résumé, and the job description. Use it with the participants’ consent and within the interview platform’s rules.

## Features

- English is the default language; Portuguese remains optional.
- Whisper.cpp transcribes speech with voice activity detection and live partial text. If Whisper is unavailable, the app uses the existing Vosk recognizer.
- The interviewer’s questions trigger suggestions; ordinary statements and short greetings stay in the transcript without unnecessary AI calls. Switch to **MIC / Ask** to ask your own question.
- **AI settings** lets you add OpenAI, Claude, or Gemini keys, choose a model, and enable Ollama. Keys are verified before saving and encrypted with Electron `safeStorage`; the window receives masked keys only.
- On Windows and macOS, **Privacy** starts on and asks Electron to exclude the window from supported screen capture. On Linux, **Ocultar janela** minimizes the window. Restore it from the taskbar or with `Ctrl+Shift+H` when the desktop supports global shortcuts. To keep the copilot visible privately on Linux, share only the interview application's window instead of the full display.
- **📸 Solve screen** (or `Ctrl+Shift+S`) captures the coding challenge or code on screen, reads it with OCR, and asks the selected AI model for a runnable solution, approach, and complexity.
- On KDE Wayland, the capture uses Spectacle in full-desktop background mode, so it does not open the screen picker. Spectacle must be installed. On other desktops, the system capture dialog may still appear.
- Sessions are stored in `interviews/` as JSON, including transcript entries with speaker and timestamp.

## Setup

Requires Linux with PulseAudio or PipeWire and `parec`, Node.js 20, and npm. The Vosk fallback expects an English model in `vosk-model/`. See [INSTALLATION.md](INSTALLATION.md) for system packages and model setup.

```bash
nvm use
npm install
cp .env.example .env
npm run dev
```

Set optional candidate defaults in `.env` (use `\\n` for line breaks):

```env
CANDIDATE_NAME=
CANDIDATE_COLLEGE=
CANDIDATE_JOB_ROLE=Software Engineer
CANDIDATE_JOB_DESCRIPTION=
CANDIDATE_CV_TEXT=
CANDIDATE_LANGUAGE=en-US
```

Click **AI settings** in the app to add a cloud key or enable Ollama. Keys in `.env` are not used for AI requests. The selected model is tried first; the other configured providers are fallbacks.

For the newer Whisper transcription, build its adapter and download an English capable model:

```bash
npm run whisper:build
npm run whisper:model -- small
```

The build script downloads Whisper.cpp into `.cache/`, compiles `bin/whisper-stream`, and downloads Silero VAD. Model files go in `models/`. `WHISPER_CPP_BIN` and `WHISPER_MODELS_DIR` can point to external locations. Select a model in the setup screen. If you skip these steps, Vosk remains available.

## Interview flow

1. Enter your profile, target role, job description, and résumé. Choose **English**.
2. Configure an AI provider in **AI settings**.
3. Start the interview. The app captures system audio first. Use **MIC / Ask** for your own question, then switch back.
4. Click **📸 Solve screen** when a coding challenge is visible. The app reads the screenshot and shows a code solution in the suggestions panel. On Linux, **Ocultar janela** hides or minimizes the copilot; restore it using the shortcut or taskbar shown in the app.
5. Stop the interview to save the transcript and suggestions.

The setup and live views resize with the window. Transcription stays local. Cloud providers receive the recent question context and candidate profile; Ollama runs locally. Windows and macOS capture protection depends on the capture method, so confirm it with the sharing tool you use. Electron does not provide capture exclusion for a visible Linux window.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start development app |
| `npm test` | Run unit tests |
| `npm run lint` | Run ESLint |
| `npm run build` | Build app |
| `npm run whisper:build` | Compile Whisper adapter |
| `npm run whisper:model -- small` | Download English capable Whisper model |

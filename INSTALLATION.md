# Interview Copilot installation

On Linux, install Node.js 20, npm, PulseAudio or PipeWire with `parec`, CMake, a C++ compiler, and Git. For Ubuntu or Debian:

```bash
sudo apt-get update
sudo apt-get install -y build-essential cmake git libnss3 libatk-bridge2.0-0 libx11-xcb1 libdrm2 libgbm1 libasound2 libxshmfence1 pulseaudio-utils
```

Install the app and enable the recommended Whisper transcription:

```bash
nvm use
npm install
cp .env.example .env
npm run whisper:build
npm run whisper:model -- small
npm run dev
```

The Whisper build downloads its source into `.cache/`, compiles `bin/whisper-stream`, and places the voice detector in `models/vad/`. The downloaded speech model goes in `models/`. The model is local and works for English. A larger model may improve accuracy but needs more memory.

If you prefer the Vosk fallback, extract an English Vosk model into `vosk-model/`. Without Whisper or Vosk, transcription cannot run.

In the app, open **AI settings** and add an OpenAI, Claude, or Gemini key, or enable a reachable Ollama instance. The app verifies cloud keys and stores them encrypted through the operating system. API keys in `.env` are ignored. Set candidate defaults in `.env.example`'s fields only if useful.

On Linux, **Ocultar janela** minimizes the copilot window. Restore it from the taskbar or press `Ctrl+Shift+H` when global shortcuts work on your desktop. To keep the copilot visible to you while sharing, share only the interview application's window rather than the full display. Electron's visible-window capture protection works only on Windows and macOS, and should be checked with your sharing application.

For full-desktop challenge capture without a screen picker on KDE Wayland, install the `spectacle` package. The app briefly hides its own window, captures the desktop in the background, restores the window, and runs OCR on the image.

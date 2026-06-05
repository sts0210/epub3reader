# EPUB3 Read-Along Reader

A progressive web app (PWA) for reading EPUB3 audiobooks with synchronized text highlighting — think Kindle Whispersync, but self-hosted.

---

> **AI Disclaimer:** This application was written entirely by [Claude](https://claude.ai) (Anthropic's AI assistant). The human provided requirements and feedback; Claude designed and implemented all code, configuration, and Docker infrastructure across many iterative sessions.

---

## What it does

- **Imports EPUB3 files** with Media Overlay (SMIL) audio sync data directly into the browser — no server needed after loading.
- **Reads along with the narrator**: the current sentence is highlighted in yellow and the page turns automatically as the audio progresses.
- **Paginated layout** (Kindle-style page turns) or continuous scroll, switchable at any time.
- **Click any sentence** to jump the audio to that point and start playing.
- **Table of contents** drawer for jumping directly to any chapter (text + audio follow together).
- **Playback speed** 1.0×–1.5× (remembered per book).
- **Display settings** — font (Original / Literata / Atkinson Hyperlegible / OpenDyslexic), font size, color scheme (Paper / Light / Sepia / Dark), and layout — persisted across sessions.
- **Installable PWA**: on Android Chrome, tap "Install app" to run without browser chrome. On iOS, use Safari → Share → Add to Home Screen.
- **Fully offline** once installed — books are stored in the browser's Origin Private File System (OPFS); nothing leaves the device.

## How EPUB3 files with audio sync are created

This reader is the companion to the **EPUB3 Media Overlay Creator** (the `creator/` and `backend/` parts of this repository). That tool:
1. Accepts an EPUB and a set of MP3 audiobook files.
2. Transcribes the audio via a local Whisper model (Speaches).
3. Aligns the transcript to the EPUB text using sequence matching.
4. Rebuilds the EPUB with embedded SMIL overlays and audio — ready to import here.

## Running in development

```bash
npm install
npm run dev        # https://localhost:5174 (self-signed cert; required for OPFS/PWA)
```

## Deploying with Docker

The app is a static SPA served by nginx. A multi-stage Dockerfile and `docker-compose.yml` are included.

```bash
docker compose build
docker compose up -d   # serves on http://localhost:8088
```

Point an **Nginx Proxy Manager** (or any reverse proxy) at port 8088 with a valid TLS certificate. A real HTTPS origin is required for PWA install to work correctly on Android.

**Example:** create a Proxy Host `reader.yourdomain.com` → forward HTTP to `<server-ip>:8088`, request a Let's Encrypt certificate, enable Force SSL + HTTP/2.

## Tech stack

| Layer | Technology |
|---|---|
| UI framework | React 19 + TypeScript |
| Build tool | Vite 8 |
| EPUB rendering | epub.js 0.3 |
| Book storage | Origin Private File System (OPFS) |
| Metadata / position | IndexedDB (via `idb`) |
| PWA / Service Worker | vite-plugin-pwa (Workbox) |
| Web server (prod) | nginx:alpine |
| Container | Docker multi-stage build |
| Fonts | Literata, Atkinson Hyperlegible, OpenDyslexic (bundled woff2) |

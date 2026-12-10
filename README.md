# 🥷 Ninja Downloader

[![Live Demo](https://img.shields.io/badge/Live-ninjadownloader.ai.studio-ff165d?style=for-the-badge)](https://ninjadownloader.ai.studio)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-00f0ff?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org)
[![React](https://img.shields.io/badge/React-18-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Docker Ready](https://img.shields.io/badge/Docker-Ready-2496ED?style=for-the-badge&logo=docker&logoColor=white)](./Dockerfile)

**Ninja Downloader** is an ultra-fast, self-hosted universal social media video, audio, and photo downloader built with **React, TypeScript, Express, `yt-dlp`, and `ffmpeg`**. Designed with a minimal luxury glass UI (Dark Mode default + Light toggle), installable PWA support, live turbo streaming, and production-grade SEO.

---

## ✨ Key Features

- **⚡ Turbo YouTube Streaming Engine** — Powered by `yt-dlp` + parallel HTTP range chunking + live `ffmpeg` muxing for instant 4K, 2K, 1080p, 720p MP4, YouTube Shorts, and 320kbps MP3 downloads.
- **🌐 11+ Supported Platforms** — Automatic URL detection and clean, watermark-free HD extraction across all major social networks.
- **🎨 Minimal Luxury Glass UI** — Responsive mobile-first design with Dark Mode default, Light Mode toggle, QR code sharing, local history, and PWA home-screen install support.
- **🔍 Production SEO & Speed** — Per-route SSR meta tags, canonical links, dynamic `sitemap.xml`, `robots.txt`, `llms.txt`, Schema.org JSON-LD (`WebApplication`, `HowTo`, `FAQPage`, `BreadcrumbList`), WebP assets, code splitting, and native Brotli/Gzip compression.
- **🛡️ Security Hardened** — SSRF-safe HTTP/DNS guards, HMAC-signed media delivery tokens, rate limiting, strict CSP headers, and zero server-side user tracking.

---

## 📱 Supported Platforms

| Platform | Supported Media |
| :--- | :--- |
| **YouTube** | 4K / 2K / 1080p / 720p MP4 Videos, Shorts, Playlists, Channels, MP3 Audio |
| **Instagram** | Reels (with audio), HD Photos, Carousels, Stories, Profile Avatars |
| **TikTok** | No-Watermark HD MP4 Videos, Photo Slideshows, MP3 Audio |
| **Facebook** | 1080p HD Videos, Facebook Reels, `fb.watch` Short Links |
| **Pinterest** | HD Video Pins, Original Images, Idea Pins, GIFs |
| **X (Twitter)** | HD MP4 Videos, GIFs, Multi-Media Tweets (`x.com` & `twitter.com`) |
| **Reddit** | `v.redd.it` Videos Merged with Audio, Galleries, GIFs |
| **Spotify** | Tracks, Playlists, MP3 Audio, High-Res Album Cover Art |
| **Threads** | HD Videos, Photos, Multi-Media Carousels (`threads.net` & `threads.com`) |
| **Snapchat** | Spotlight HD Videos & Public Stories |
| **LinkedIn** | Native HD MP4 Videos & Feed Media |

---

## 🛠️ Tech Stack

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, React Router v7, Motion, Lucide Icons, Vite PWA
- **Backend:** Node.js, Express, `yt-dlp`, `ffmpeg`, `undici`, native `node:zlib` Brotli/Gzip compression
- **Deployment:** Docker, Google Cloud Run, Render (`render.yaml`), `docker-compose.yml`

---

## 🚀 Quick Start (Local Development)

### Prerequisites
- **Node.js** `>=20.12.0 <24`
- **`ffmpeg`** and **`yt-dlp`** installed and available in your `PATH`

### Install & Run
```bash
git clone https://github.com/<your-username>/ninja-downloader.git
cd ninja-downloader
npm install
cp .env.example .env
npm run dev
```

Open **`http://localhost:3000`** in your browser.

---

## 📦 Production Build

```bash
npm run build
NODE_ENV=production npm start
```

---

## 🐳 Docker & Cloud Run Deployment

The included `Dockerfile` automatically installs `ffmpeg`, `python3`, and the latest `yt-dlp` binary.

```bash
# Build image
docker build -t ninja-downloader .

# Run container
docker run -p 3000:3000 \
  -e NODE_ENV=production \
  -e SITE_URL=https://ninjadownloader.ai.studio \
  ninja-downloader
```

Or use Docker Compose:
```bash
docker compose up --build
```

---

## ⚙️ Environment Variables

See [`.env.example`](./.env.example) for the complete list.

| Variable | Default | Description |
| :--- | :--- | :--- |
| `NODE_ENV` | `development` | Set to `production` for live deployments |
| `PORT` | `3000` | HTTP port the Express server listens on |
| `SITE_URL` | `https://ninjadownloader.ai.studio` (prod) | Canonical origin used for SEO, `sitemap.xml`, and `robots.txt` |
| `SECURITY_SIGNING_KEY` | Auto-generated ephemeral key | 32+ char secret for signing media delivery tokens (`npm run generate-secret`) |
| `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` | Optional | Enables enhanced Spotify Web API metadata lookup |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Optional | Enables Web Push notifications (`npm run generate-vapid`) |
| `MAX_FFMPEG_PROCESSES` | `3` | Maximum concurrent FFmpeg remux/transcode workers |

---

## 🧪 Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Run Express + Vite dev server on port 3000 |
| `npm run build` | Build client (`dist/`) and server bundle (`dist/server.cjs`) |
| `npm start` | Start compiled production server |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm test` | Run unit and security test suites |
| `npm run generate-secret` | Generate a secure 256-bit `SECURITY_SIGNING_KEY` |
| `npm run generate-vapid` | Generate Web Push VAPID keys |

---

## ⚖️ Disclaimer

This project is intended for personal archiving and downloading publicly available content that you own or have permission to save. Users are responsible for complying with the terms of service of respective platforms and applicable copyright laws.

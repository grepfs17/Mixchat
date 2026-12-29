# Mixchat

Mixchat is a multiplatform stream chat client with Twitch as the main platform and support for YouTube and TikTok. It includes 7TV, BTTV, and FFZ emotes, a unified interface for streaming environments, stream replies, badges, and native HLS video support.

![Mixchat Demo](public/demo/complete.webp)

## Core Features

- Multiplatform stream chat with Twitch as the main platform and support for YouTube and TikTok live chat (YouTube and TikTok are linked per Twitch channel).
- Extensive emote support from 7TV, BTTV, and FFZ.
- Enhanced interactive features including stream replies and badges.
- Native HLS support for viewing live streams.

## Desktop App

The desktop app is available at [Mixchat Desktop](https://github.com/grepfs17/MixchatDesktop).

## Technical Foundation

- **Framework**: Astro 7.x
- **UI Library**: React 19.x
- **Adapter**: Node.js (Server-side rendering)
- **APIs**: Twurple (Twitch), youtubei.js / YouTube Data API (YouTube), tiktok-live-connector (TikTok)

## Getting Started

### Prerequisites

- Node.js (LTS version)
- bun (Recommended package manager)

### Installation

```bash
bun install
```

### Environment Configuration

1. Copy `.env.example` to `.env`.
2. Configure your Twitch and YouTube API credentials.
3. Optionally set the TikTok variables to send messages from Mixchat (reading TikTok live chat works without them).
4. Set `TRUST_PROXY=true` when behind a reverse proxy that supplies the rightmost `X-Forwarded-For`. Left unset, Mixchat prefers the adapter socket address and falls back to forwarded headers only when no adapter address is available; `false` always ignores forwarded headers.

### Development

Start the development server:

```bash
bun run dev
```

The application will be accessible at `http://localhost:3000`.

### Production

Create an optimized build:

```bash
bun run build
```

The production server uses the Astro Node adapter.

## YouTube Proxy

YouTube can block server IPs with 403 errors. MixChat optionally routes all InnerTube API calls through a separate proxy that has its own IP and session management. Set `YT_PROXY` and `YT_PROXY_TOKEN` in your `.env` to enable. Two implementations are available: [mixchat-yt-proxy (Vercel)](https://github.com/grepfs17/mixchat-yt-proxy) and [mixchat-yt-proxy-workers (Cloudflare Workers)](https://github.com/grepfs17/mixchat-yt-proxy-workers). See the respective repositories for setup.

## YouTube Live Chat Moderation

When the signed-in YouTube account owns or moderates a linked live stream, MixChat exposes Twitch-style mod actions for YouTube messages: delete, timeout (60s / 5m / 10m / 1h via the inline hover button or context menu) and permanent ban. Actions are routed through the official YouTube Data API v3 (`liveChat.messages.delete` / `liveChat.bans.insert`) using the `youtube.force-ssl` scope that is already requested at sign-in.

The Data API costs **50 quota units per ban** and the default daily quota is **10,000 units** (~200 moderation actions per day before exhaustion). The temporary ban field `banDurationSeconds` accepts values from 1 to 86,400 (1 day). Errors are surfaced as toast notifications; `403 insufficientPermissions` becomes "No permission", `404 modificationNotAllowed` becomes "Can't remove a moderator or the owner's message".

I wouldn't say no to a tip :D
<p>
 <a href="https://ko-fi.com/masterofhollows" >
<img width="100" src="https://cdn.prod.website-files.com/5c14e387dab576fe667689cf/670f5a02fad2b4c413af6d15_support_me_on_kofi_badge_beige.png" alt="Support me on Ko-fi">
 </a>
</p>

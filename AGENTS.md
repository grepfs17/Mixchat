# Mixchat: AI Agent Guide

## Overview

**Mixchat** is an advanced multiplatform stream chat client with **Twitch** as the main platform and support for **YouTube**, **TikTok**, and **Kick**, built with Astro 7.x (SSR + Server) and React 19.x. It surfaces Twitch chat alongside linked YouTube, TikTok, and Kick chats in split or unified views, supports third-party emotes (7TV, BTTV, FFZ) plus Kick native emotes without browser extensions, and includes moderation tools, a song-queue system, giveaways, an HLS video player, Kick embed player, music player, and stream-event notifications.
- Complete tech specs and file structure on SPEC.md

## Operating principles
- Working code only. Plausibility is not correctness. Verify before reporting done.
- Never fabricate file paths, APIs, commit hashes, command output, or test results. Read the file, run the command, or say what is unknown.
- Say when a premise appears wrong before implementing around it.
- Ask before proceeding only when a request has multiple plausible interpretations and the choice materially affects the result.
- Touch only what the task requires. Avoid drive-by refactors, formatting, or cleanup.
- Keep communication direct and concise. Skip flattery, filler, ceremonial openings, and emoji.
- Avoid em dashes (U+2014) and semicolons in comments, prose, and user-facing text. Use commas, colons, periods, or parentheses instead.
- Add comments only when necessary. Keep them concise and easy to read, and explain non-obvious intent instead of restating the code.

## Comand execution
- Use always bun, avoid npm commands. In case of using npx use bunx or bun x instead.
- Prefer running code, tests, linters, and type checks over guessing.
- Read complete errors, logs, and stack traces before fixing them.
- Execute bunx react-doctor@latest at the end to assure the code is healthy and there is no regressions.
- Update SPEC.md if some file was added or removed, if the file structure or tech specs have changed or a dependency was added or removed.


## Environment Variables

| Variable | Purpose |
|----------|---------|
| `PUBLIC_TWITCH_CLIENT_ID` | Twitch app client ID |
| `TWITCH_CLIENT_SECRET` | Twitch app client secret |
| `PUBLIC_GOOGLE_CLIENT_ID` | Google OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret |
| `PUBLIC_KICK_CLIENT_ID` | Kick OAuth client ID (for Kick login, send, and moderation) |
| `KICK_CLIENT_SECRET` | Kick OAuth client secret |
| `PUBLIC_KICK_REDIRECT_URI` | Kick OAuth redirect URI (defaults to `<origin>/auth/kick/callback`) |
| `YT_PROXY` | Comma-separated YouTube proxy URLs |
| `YT_PROXY_TOKEN` | Auth token for YouTube proxies |
| `YT_POTOKEN` | PoToken (bot guard) for YouTube API |
| `YT_VISITOR_DATA` | Visitor data for YouTube API |
| `YT_CLIENT` | YouTube client type (WEB, TVHTML5, etc.) |
| `YT_GENERATE_SESSION_LOCALLY` | Whether to generate YouTube session locally |
| `YT_USER_AGENT` | Custom UA for YouTube requests |
| `YT_CHAT_POLL_MIN_MS` | Minimum poll interval for live chat |
| `YT_METADATA_POLL_MIN_MS` | Minimum poll interval for metadata |
| `YT_DEBUG` | Enable YouTube debug logging |
| `ORIGIN` | Origin URL for referrer header |
| `TRUST_PROXY` | Set to `"false"` for direct/desktop deployments; forwarded headers use the rightmost `X-Forwarded-For` otherwise (default true) |
| `PUBLIC_URL` | Public-facing application URL |
| `PUBLIC_TWITCH_ONLY` | Set to `"true"` to disable all non-Twitch integrations (YouTube, TikTok, Google Drive) |
| `TIKTOK_API_KEY` | Euler Stream API key for TikTok Live (signing, sending) |
| `TIKTOK_SESSION_ID` | TikTok `sessionid` cookie for authenticated sending |
| `TIKTOK_TT_TARGET_IDC` | TikTok `tt-target-idc` cookie value (default `useast1a`) |
| `TIKTOK_OWNER_TWITCH` | Twitch login permitted to send messages as the configured TikTok session |
| `TIKTOK_MAX_SESSIONS` | Max concurrent TikTok live chat sessions (default 200) |
| `TIKTOK_MAX_SESSIONS_PER_IP` | Max concurrent distinct TikTok sessions per client IP (default 5) |
| `TIKTOK_MAX_SETUPS_PER_IP_PER_MINUTE` | Max new upstream TikTok connections per IP per minute (default 12) |
| `TIKTOK_MAX_SETUPS_PER_MINUTE` | Global new upstream TikTok connection cap when no trusted client IP is available (default 120) |
| `TIKTOK_MAX_ATTACHES_PER_MINUTE` | Max SSE reconnects/attaches to existing TikTok sessions per minute (default 60) |
| `MIXCHAT_DESKTOP_DEV` | Set to `"1"` on the dev server when the Tauri shell uses it, enabling `/api/desktop/open` and the Google handoff routes |

## Commands

| Command | Purpose |
|---------|---------|
| `bun run dev` | Start dev server (localhost:3000) |
| `bun run build` | Production build (Astro SSR) |
| `bun run preview` | Preview production build |
| `bun run test` | Run Vitest test suite |
| `bun run type-check` | Run TypeScript type checker (`tsc --noEmit`) |
| `bun run lint` | Run Bun's linter (`bun lint`), fails above the warning ceiling |
| `bun run fmt` | Format TypeScript with Bun's formatter (`bun fmt`) |
| `bun run fmt:check` | Check TypeScript formatting without writing |
| `bun run astro` | Astro CLI |
| `bun run doctor` | Run react-doctor for code quality |

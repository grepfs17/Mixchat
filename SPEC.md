## Core Stack

| Layer | Technology |
|-------|-----------|
| Framework | Astro 7.x (SSR, Node adapter, standalone output) |
| UI Library | React 19.x + React DOM |
| Language | TypeScript (7.x) with strict mode |
| Bundler | Vite 7.x (via Astro) |
| Package Mgr | Bun |
| Testing | Vitest 4.x + jsdom + Testing Library |
| CSS | Plain CSS files with CSS custom properties (themes) |
| Icons | react-icons (FA icons) |
| Sanitization | DOMPurify |

## Key Dependencies

| Package | Purpose |
|---------|---------|
| `@twurple/chat` | Twitch IRC chat (anonymous read-only client-side connection) |
| `youtubei.js` | YouTube InnerTube API (chat, metadata, player) |
| `tiktok-live-connector` | TikTok LIVE WebSocket client (chat, gifts, super fan, subscriptions) |
| `hls.js` | HLS video player for M3U8 streams |
| `bgutils-js` | Bot guard utilities (PoToken generation for YouTube) |
| `jsdom` | DOM environment for BotGuard PoToken generation in Node |
| `twemoji` | Emoji rendering fallback |

## Project Structure

```
mixchat/
├── src/
│   ├── components/          # React components
│   │   ├── chat/            # Chat UI (largest subsystem)
│   │   │   ├── shared/      # Shared chat components (input, banners, panels, modals, empty states)
│   │   │   ├── unified/     # Unified chat (merged Twitch+YouTube+TikTok)
│   │   │   ├── display/     # Display-mode chat components
│   │   │   ├── ChatApp.tsx  # Central chat orchestrator component
│   │   │   ├── ChatAppChrome.tsx  # Chat banners + streamer tool chrome
│   │   │   ├── ChatAppContent.tsx # Split/unified chat layout branches
│   │   │   ├── SplitLayout.tsx
│   │   │   └── ThemeMascots.tsx
│   │   ├── dev/             # Dev-only components (chat styling gallery)
│   │   ├── notes/           # Stream notes archive (app modal + standalone page fallback)
│   │   ├── wheel/           # Wheel Spin tool (canvas wheel, options, history, manager)
│   │   ├── app/             # AppContainer sub-components (sidebar, home, chat view, modals, loading screen)
│   │   ├── AppContainer.tsx # Root app component (orchestrates hooks, delegates layout to app/)
│   │   ├── LoginPanel.tsx   # Sidebar with channel list + settings
│   │   ├── StreamEmbed.tsx  # Twitch embed / HLS player
│   │   ├── TwitchVods.tsx   # Offline channel VOD list + inline VOD player
│   │   ├── StreamGrid.tsx   # Grid of live channels
│   │   ├── LandingPage.tsx  # Unauthenticated landing
│   │   ├── Logo.tsx         # Theme-accent inline-SVG wordmark (React)
│   │   ├── Logo.astro       # Same wordmark for prerendered pages
│   │   ├── OnboardingWizard.tsx  # First-run setup wizard
│   │   ├── FirefoxTrackingProtectionModal.tsx  # Firefox ETP notice popup (home + global)
│   │   ├── TikTokLinker.tsx # Sidebar modal for linking TikTok accounts to Twitch channels
│   │   ├── LinkChannelPicker.tsx # Searchable followed-channel picker shared by YouTube/TikTok linkers
│   │   └── ...              # Misc components (WatchlistManager, YouTubeLinker, etc.)
│   ├── hooks/               # Custom React hooks
│   │   ├── app/             # App-level hooks (auth, channels, settings, embed, stream monitor, onboarding, loading, selection)
│   │   ├── chat/            # Chat hooks (state, messages, moderation, emotes, song queue, lazy history, VOD chat replay + info)
│   │   │   ├── chatAppStateHelpers/  # Decomposed helpers for ChatApp state
│   │   │   ├── twitchChatHelpers/     # Twitch connection lifecycle helpers
│   │   │   └── eventSubHelpers/       # EventSub consumer hooks
│   │   └── ui/              # Generic UI hooks (countdown timer)
│   ├── lib/                 # Pure business logic & utilities (no React import)
│   │   ├── twitch.ts        # Twitch Helix API client (moderation, users, streams, follows)
│   │   ├── twitchGifs.ts    # Twitch Giphy GIF tag parsing + chat text segmentation
│   │   ├── twitchReply.ts   # Twitch reply mention-prefix stripping for quoted previews
│   │   ├── youtube.ts       # YouTube InnerTube client (proxy-aware, PoToken, throttled)
│   │   ├── youtubeStreamSelection.ts # Live-broadcast picker selection + persistence
│   │   ├── tiktokLinks.ts   # TikTok username linking storage + username normalization
│   │   ├── tiktokLive.ts    # Server-side TikTok connection factory + event/parser helpers
│   │   ├── tiktokTypes.ts   # TikTok message shape shared by server and chat UI
│   │   ├── tiktokChat.ts    # Client fetch wrapper for sending TikTok messages
│   │   ├── emotes/          # Emote system (7TV, BTTV, FFZ, Twitch, search, parser)
│   │   ├── songQueue/       # Song queue system (server+client: types, IDB, API, extraction)
│   │   ├── musicPlayer/     # Music player (client-side IndexedDB)
│   │   ├── notes/           # Viewer stream notes (types, VOD matching/links, IndexedDB)
│   │   ├── streamerTools/   # Giveaways, polls, predictions, history, chat helpers, past playlists
│   │   ├── streamTools/     # Shared stream-tools state, relay types + client API
│   │   ├── wheel/           # Wheel Spin (types, client API, canvas draw, IDB owner tokens)
│   │   ├── settings/        # Settings types
│   │   ├── click.ts         # Plain-left-click predicate + in-app anchor click helper for notes links
│   │   ├── openVodEvent.ts  # Cancelable "open this VOD in the viewer" request
│   │   ├── chatLayout.ts    # Per-channel chat layout and YouTube embed resolution
│   │   ├── themes.ts        # Chat themes (CSS variable definitions)
│   │   ├── types.ts         # Core types (TwitchMessage, PlatformSession, ChatTheme, etc.)
│   │   ├── constants.ts     # App constants (mod commands, YT user agent)
│   │   ├── logoPaths.ts     # SVG path data traced from the logo webp files
│   │   ├── version.ts       # Display version + the git branch baked in at build time
│   │   ├── oauthSession.ts  # OAuth popup + postMessage listener
│   │   ├── confirm.ts       # In-page async alert/confirm dialogs (window.alert/confirm are unusable in the Tauri shell)
│   │   ├── desktopShell.ts  # Runtime shell detection + system-browser opener + Twitch help window bridge
│   │   ├── secureRequest.ts  # Request-scheme check that gates the Secure flag on auth cookies
│   │   ├── google.ts        # Google API fetch wrapper (rate limiting, quota tracking)
│   │   ├── googleDrive.ts   # Google Drive backup/restore for settings
│   │   ├── clientAddress.ts # Client IP for rate-limit keys (forwarded headers only with TRUST_PROXY; socket address or unknown fallback otherwise)
│   │   └── ...              # Badges, chat history, chat colors, potoken, emojiShortcodes, etc.
│   ├── server/              # Server-side state stores
│   │   ├── songQueueStore.ts   # In-memory song queue storage
│   │   ├── songQueueConfig.ts  # Song queue configuration (rate limits, etc.)
│   │   ├── songQueueApi.ts     # Song queue API route helpers
│   │   ├── wheelStore.ts       # Wheel Spin JSON file store (create/update/delete/public read)
│   │   ├── wheelConfig.ts      # Wheel store base directory resolution
│   │   ├── wheelApi.ts         # Wheel API route helpers (json, owner token, channel parsing)
│   │   ├── wheelAuth.ts        # Server-verified channel ownership + Twitch moderator access
│   │   ├── streamToolsConfig.ts  # Stream tools data directory resolution
│   │   ├── streamToolsSettings.ts # Per-channel Stream tools access settings (enabled, allowMods, modAccess, allowedMods)
│   │   ├── streamToolsState.ts    # Shared Giveaway + Music Player state (versioned, atomic)
│   │   ├── streamToolPollRelay.ts # Ephemeral mod -> broadcaster poll command relay
│   │   ├── googleHandoff.ts    # Short-lived Tauri Google OAuth handoff store (PKCE, single use)
│   │   └── providerTokens.ts   # Refresh provider access tokens from httpOnly refresh cookies
│   ├── pages/               # Astro pages + API routes
│   │   ├── index.astro      # Main app page
│   │   ├── notes.astro      # All stream notes archive (local IndexedDB)
│   │   ├── channel/[name].astro  # Direct channel link page
│   │   ├── s/[sessionId].astro   # Embed page (stripped-down chat)
│   │   ├── wheel/index.astro     # Wheel Spin manager (opens from Stream tools in a new tab)
│   │   ├── wheel/[wheelId].astro # Shared/public wheel page
│   │   ├── dev/chat-preview.astro # Dev-only chat styling, banners, drawers + streamer tools gallery (blocked in prod by middleware)
│   │   ├── auth/            # OAuth callback pages (twitch, youtube)
│   │   ├── desktop/         # Desktop-only pages (twitch-activate redirect)
│   │   ├── help/twitch-login.astro # Desktop Twitch login guide (auto-opens during device login)
│   │   └── api/             # API endpoints (song-queue, wheel, stream-tools, youtube-proxy, youtube-video-start, tiktok-stream-chat, tiktok-send, moderation, twitch-vod-chat/info/download, twitch-vod-download, etc.)
│   │       ├── auth/google/desktop/  # Tauri Google OAuth handoff start + poll
│   │       └── desktop/open.ts       # Desktop-only system-browser opener
│   ├── styles/              # CSS stylesheets (theme system, component styles)
│   ├── contexts/            # React contexts (ModerationContext)
│   └── client/              # Client-side entry points (songQueuePublic)
├── test/                    # Mirror of src structure for tests
├── public/                  # Static assets
```

## Architecture & Key Patterns

### 1. Data Flow

- **Auth**: OAuth popup → callback page → postMessage → parent window stores session in localStorage. The postMessage payload and the desktop poll responses carry profile fields and the access token only: refresh tokens stay in httpOnly cookies and never reach client JavaScript.
- **Twitch Chat**: client-side `@twurple/chat` (anonymous read-only IRC) → `useTwitchChat` hook → `useChatMessages` → renders via ChatDisplay. Sending goes through `/api/twitch-proxy` (Helix Send Chat Message). Twitch caps messages at 500 characters (`TWITCH_CHAT_MESSAGE_LIMIT`), so the Twitch inputs show a character counter from 100 characters out, warn during the last 25, and flag over-limit messages. Giphy GIF chat messages (GIF Keyboard) are parsed from the IRC `gifs` tag (`start-end|<gifID>|<gifURL>`) in `src/lib/twitchGifs.ts` and rendered inline as `<img class="chat-gif">` in `TwitchMessageContent`. `@mentions` are rendered in the mentioned user's chat colour (username → colour map built from loaded messages in `src/lib/chatColors.ts`), and reply previews colour the `@author` header and strip a repeated `@author` prefix from the quoted content (`src/lib/twitchReply.ts`).
- **YouTube Chat**: Server-side polling via `youtubei.js` InnerTube → SSE or periodic fetch → `YouTubeChat` component. All viewers share one anonymous session per video. The viewer's OAuth token is never attached to InnerTube requests, so the server cannot read moderator-only AutoMod holds. Held messages are reviewed in YouTube's own chat UI, where the current `Top chat` filter and approve/deny controls live. Guest chats that fail end after 30s with the HTTP status in the error message. A channel can run several broadcasts at once (landscape desktop plus vertical mobile), each with its own chat: `useYoutubeStreams` collects every live candidate from `/api/youtube-live`, prefers a landscape one by default, and keeps the viewer's pick (stored per Twitch channel) shared by the chat and the embed so switching streams never leaves them on different broadcasts. The picker appears in the chat header indicators and in the embed header when the YouTube player is active.
- **TikTok Chat**: Twitch stays the primary chat; TikTok accounts are linked per Twitch channel in the separate `TikTokLinker` modal (stored under `mixchat_tiktok_links:v1`, included in settings backups). `GET /api/tiktok-stream-chat?username=<handle>` opens a shared server-side `tiktok-live-connector` session per handle and streams SSE events to `TikTokChat`. Chat comments, gifts (inline highlighted rows with gift name, count, and diamond total), and Super Fan / subscription events are shown; likes, follows, shares, joins, questions, and battles are ignored by design. Author avatars are not rendered, only usernames and TikTok badge labels. Gift combo ticks update in place by group id, sender, and gift (falling back to message id when no group id is present). Sessions have a 30s disconnect grace period, idle reaping, heartbeats, a per-IP cap on concurrent distinct sessions (`TIKTOK_MAX_SESSIONS_PER_IP`, default 5), and a separate per-IP cap on new upstream connections (`TIKTOK_MAX_SETUPS_PER_IP_PER_MINUTE`, default 12). Existing-session SSE reconnects use a separate attach budget (`TIKTOK_MAX_ATTACHES_PER_MINUTE`, default 60) and do not consume the setup budget. Forwarded headers use the rightmost `X-Forwarded-For` unless `TRUST_PROXY=false`, which ignores them (requiring proxies to strip or overwrite inbound `X-Forwarded-For`). When no client IP is available, the per-IP caps degrade to the global `TIKTOK_MAX_SETUPS_PER_MINUTE` (default 120) setup cap plus the global `TIKTOK_MAX_SESSIONS` cap. `connection.connect()` is wrapped in a 20s timeout. The client connects with one EventSource directly, no separate probe request, and the route reports setup/permission/capacity failures as SSE `stream-error` events with status and retryability metadata so permanent errors stop auto-retrying. Module timers and state live behind `globalThis` guards so dev HMR does not duplicate reapers or shutdown listeners. Sending is optional: when `TIKTOK_API_KEY`, `TIKTOK_SESSION_ID`, and `TIKTOK_OWNER_TWITCH` are configured, `/api/tiktok-send` sends through `tiktok-live-connector` and the panel shows an input; otherwise the panel shows a read-only bar. The send route only accepts the configured owner's Twitch channel and verifies through `authorizeChannel` that the authenticated caller is that channel's broadcaster, so viewers, moderators, and other accounts cannot post through the instance's TikTok session. TikTok messages merge into Unified chat with a TikTok platform tag and status indicator, and are stored in IndexedDB like the other platforms.
- **Storage**: All user settings persisted to `localStorage` with versioned keys. Google Drive backup/restore available. Chat messages are additionally persisted to IndexedDB (`src/lib/chatHistoryStorage.ts`) for lazy-loading older history (see §11).
- **Server State**: Song queue uses server-side in-memory store (`songQueueStore`) with live polling via API routes.

### 2. Component Architecture

- **AppContainer** is the root component orchestrating sessions, channels, embed, settings, and stream monitoring. Its layout is delegated to focused sub-components under `src/components/app/` (AppSidebar, HomeChannelView, ChatView, AppModals, LoadingScreen), with onboarding, initial-loading, and channel-selection logic in dedicated `src/hooks/app/` hooks. The initial LoadingScreen renders real stages (session restore, token refresh, followed-channel fetch) with a progress bar instead of a generic spinner. A failed followed-channel fetch sets `channelsError`, which LoginPanel shows instead of the empty state while manual join stays available.
- **ChatApp** is the central chat component receiving all settings as props and delegating to individual chat panels, banners, and modal overlays.
- **Offline channels**: `useEmbedState` exposes `channelIsLive` from the same 30s Helix status poll that drives the viewer count. When the selected Twitch channel is offline, `ChatView` replaces the Twitch player with `src/components/TwitchVods.tsx`, which has two tabs: **Latest VODs** and **Featured Clips**. The same panel is available for online channels through a separate film/archive action in the embed header, which lets viewers browse VODs and clips without leaving the live channel. The player-type switch is hidden while the archive is open, and the header shows a **Live** back control. Archive mode is scoped to the selected channel (switching channels or picking a live player exits it) and renders a **LIVE** or **OFFLINE** badge in the archive header. VODs play through the Twitch JS Embed (`video` option). A VOD opened from a stream-note timestamp passes that note's offset as `ActiveMedia.startTimeMs`, which `TwitchJSEmbed` applies through the embed's `time` option and a READY seek so playback starts at the saved moment. Clips play through Twitch's non-interactive clip iframe (`https://clips.twitch.tv/embed?clip=<slug>&parent=<domain>`), because Twitch does not support the JS embed for clips. The offline players use the browser's hostname for `parent` (falling back to `/api/parent-domain`), so Twitch's frame-ancestors check matches the real page origin. The back control reuses the existing embed header instead of adding a second bar. The browse pane stays mounted behind the player, so returning from a VOD or clip keeps its loaded pages, tab, and scroll position. Clips also expose an optional **Open in Clip Explorer** action, both as an overlay on each card and in the embed header, linking to `https://twitchclipexplorer.grepfs.xyz/?v=<clip URL>`. The clips tab mirrors Twitch's filters: a **Featured only** toggle and a period select (`Last 24 hours`, `Last 7 days`, `Last 30 days`, `All time`). VODs come from `GET /api/twitch-videos?login=<channel>&after=<cursor>` (Helix `/users` to resolve the id, then `/videos?type=archive&sort=time&first=100`). Clips come from `GET /api/twitch-clips?login=<channel>&period=<day|week|month|all>&featured=<true|false>&after=<cursor>` (Helix `/clips?broadcaster_id=...&first=50`, adding `started_at`/`ended_at` for the period and `is_featured=true` when requested). Both use a 60s in-memory page cache plus a 10 min user-id cache, return the next pagination cursor, and fetch subsequent pages automatically via an `IntersectionObserver` sentinel (infinite scroll) until every page is loaded. A page-load failure shows a **Retry** action instead of looping. Clip thumbnails require the `clips-media-assets*.twitch.tv` CSP img-src entries and the clip player requires `clips.twitch.tv` in `frame-src`. Styles live in `src/styles/TwitchVods.css`. While a VOD is playing, `ChatView` lifts the active media selection so `ChatApp` can replace live chat with that VOD's chat replay. `src/hooks/chat/useVodChat.ts` polls `GET /api/twitch-vod-chat?video_id=<id>&offset=<seconds>` (or `&cursor=<cursor>`) which proxies Twitch's public `VideoCommentsByOffsetOrCursor` GQL operation with the Android client ID to avoid the web client's integrity check. The hook buffers comments roughly 20 seconds ahead of the player's `getCurrentTime()`, reveals them in sync, resets on seeks, and marks the messages as preloaded so lazy live history is not mixed in. The message input and YouTube live chat are hidden while a Twitch VOD is playing. `src/hooks/chat/useVodInfo.ts` fetches the VOD title and category through `GET /api/twitch-vod-info?video_id=<id>` (GQL `video { title game }` plus the `VideoPlayer_ChapterSelectButtonVideo` GAME_CHANGE moments) so the chat header shows the VOD metadata instead of the live stream info, switches its status badge to **VOD**, and disables title/category editing. The category follows the player clock and updates when playback crosses a mid-VOD category change. Chat stats and Stream notes are hidden in VOD mode, and a download action exports the full chat as JSON or HTML through the streaming `GET /api/twitch-vod-chat-download?video_id=<id>&format=<json|html>` endpoint (HTML timestamps link back to the Twitch VOD at that offset). A separate action streams the highest-quality VOD variant as a single `.ts` file (or `.mp4` when the VOD uses fMP4) through `GET /api/twitch-vod-download?video_id=<id>`. That route requires a Twitch session validated through `https://id.twitch.tv/oauth2/validate`, reads one segment chunk per stream pull so a slow client cannot buffer the VOD in server memory, and rejects playlist/variant/segment URLs outside Twitch's CDN hosts. The download action preflights it with `HEAD` so auth and rate-limit errors surface as notifications instead of being saved as a JSON file. The chat export stops paging when the client disconnects. Both endpoints rate-limit by the rightmost `X-Forwarded-For` hop through `src/lib/clientAddress.ts`, and `GET /api/twitch-vod-info` keeps a 10 min cache capped at 500 videos. Clips do not load a chat replay.
- All `useXxx` hooks are self-contained custom hooks that own their state, effects, and derived values.

### 3. State Management

- Custom hooks with `useState`/`useEffect`/`useCallback` (no Redux, no Zustand).
- Props drilled through component hierarchy (intentional, no global state library).
- React Context used only for `ModerationContext` (mod actions shared across message components).

### 4. Chat Theme System

- Themes defined in `src/lib/themes.ts` as CSS variable overrides.
- 9 built-in themes (default, one-dark, catppuccin, night-owl, monokai, sublime-material, mushu, lunita, twitch).
- Applied via `data-chat-theme` attribute on root element.

### 5. Emote System

- `src/lib/emotes/`: modular providers: `7tv.ts`, `bttv.ts`, `ffz.ts`, `twitch.ts`.
- `parser.ts`: parses message text, replaces emote codes with `<img>` elements.
- `modifiers.ts`: BTTV (`w!`, `h!`, `v!`, `z!`, …) and FFZ (`ffzX`, `ffzW`, `ffzCursed`, …) emote modifier vocabulary and CSS-effect mapping.
- `search.ts`: global emote search across all providers.
- `usage.ts`: local per-emote usage counts, used to rank autocomplete suggestions.
- Autocomplete works in Twitch chat and, with **Show emote autocomplete on YouTube** (`showEmoteAutocompleteOnYoutube`, localStorage `mixchat_emote_autocomplete_on_youtube`, default off, suboption of rendering third-party emotes on YouTube), in the YouTube chat input too. It uses the same shared emote maps and colon/default modes, including when the unified input is set to send to both platforms.
- `hooks.ts`: React hooks for fetching emotes per channel.
- `state.ts`: global emote cache (Map-based, populated from provider APIs).
- Supports BTTV prefix modifiers (attached/chained, e.g. `w!h!KEKW`) and FFZ
  effect words typed after an emote (`KEKW ffzX`). `z!` overlays an emote onto
  the preceding one. FFZ Hidden modifier emotes are excluded from the emote map.
- All emotes rendered via CSS `background-image` with lazy loading.

### 6. Moderation

- **Twitch**: Uses Twitch Helix API (ban, timeout, unban, delete, clear, warn, announce, shoutout, automod, create/end poll, create/manage prediction) via `src/lib/twitch.ts` → proxied through `/api/twitch-proxy`. The proxy forwards `PATCH` so polls can be ended and predictions can be locked, resolved, or canceled. One handler serves every verb (`src/pages/api/twitch-proxy.ts`), checks the Helix allowlist against the normalised pathname (so `..` segments, percent-encoded separators, and backslashes cannot reach an unlisted endpoint), and rate-limits through `src/lib/clientAddress.ts`.
- **YouTube**: Uses YouTube Data API v3 (delete, timeout, ban) with quota tracking (50 units per ban, 10K daily default). AutoMod held messages are not exposed by the Data API and are reviewed in YouTube's own chat UI instead of being mirrored in Mixchat. The Data API only supports per-broadcast bans, so every ban entry point opens `src/components/chat/shared/YouTubeBanDialog.tsx` before calling the API. The dialog explains that the user is banned from the current live stream only and offers an "Open YouTube chat popout" action so the user can choose "Hide user" from the official chat menu to hide them channel-wide.
- Moderation state (`ModerationContext`) shared across message rendering components.

### 7. YouTube Proxy System

- All InnerTube API calls can be routed through a Vercel proxy farm (see `youtube.ts`).
- Hash-based videoId distribution + failover + cooldown for failed proxies.
- The proxy secret stays in `Authorization`. Chat reads run anonymously, so no viewer OAuth token is forwarded through the proxy.
- Optional auto-generated PoToken (bot guard token) via `src/lib/potoken.ts`.

### 8. Song Queue

- **Server**: In-memory store (`songQueueStore`) per channel with rate limiting (`songQueueConfig`). RESTful API routes at `/api/song-queue/`. Session ids are 24-char alphanumeric strings validated before use as file names (`src/server/songQueueStore.ts`).
- **Client**: `useSongQueue` hook polls the server. Messages in chat can be "ingested" to auto-detect song requests.
- **Extraction**: `src/lib/songQueue/extract.ts`: parses YouTube URLs from chat messages, validates via oEmbed/duration probe.
- **Public API**: `src/client/songQueuePublic.ts`: standalone client for embedding song requests on stream pages.

### 9. Music Player

- Fully client-side: songs stored in IndexedDB (`src/lib/musicPlayer/idb.ts`).
- Playlist management, shuffle, repeat, crossfade support.
- Built-in audio element with basic visualization.

### 10. EventSub (Twitch)

- `src/hooks/chat/useEventSub.ts`: manages EventSub subscription lifecycle.
- Individual consumer hooks in `eventSubHelpers/`: hype train, polls, predictions, raids, bits, automod, and chat moderation. `useChatModerateEventSub` subscribes to `channel.moderate` (requires the moderator read scopes plus a broadcaster or moderator session) so delete, ban, and timeout messages can show the acting moderator's name. IRC `CLEARCHAT` / `CLEARMSG` do not carry that name, so `src/lib/twitchModerationActions.ts` bridges the EventSub and IRC events by target login with a short TTL.
- Uses Twitch Helix EventSub API with subscription deduplication.
- Channel point redemptions are **not** EventSub-based (the old broadcaster-only `channel.channel_points_custom_reward_redemption.add` subscription was removed). `eventSubHelpers/useChannelPointRedemptionsPubSub.ts` is the redemption feed: it listens on Twitch PubSub topic `community-points-channel-v1.<broadcasterId>` and works for any authenticated user on any channel. Duplicate redemptions across IRC / PubSub are collapsed by a shared `rewardId+userId` window in `useChatMessages` / `useLiveEvents`. Its connection state is surfaced in the chat header status dropdown. Requires the PubSub websocket origin in the CSP (`wss://pubsub-edge.twitch.tv`).

### 11. Chat History & Lazy Loading

- **Rendered limit vs stored limit**: chat surfaces only keep a bounded in-memory window (the "Max messages in chat" setting, default 200). Older messages stay in IndexedDB (retained for `CHAT_HISTORY_MAX_AGE_HOURS`, currently 5 days).
- **Storage**: `src/lib/chatHistoryStorage.ts` persists every message keyed `platform:id` per channel. A `channel_timestamp` compound index (DB v4) backs paged reads via `getChannelHistory(channel, { before, limit, platforms })`, newest-first internally, returned ascending.
- **Lazy loading**: `src/hooks/chat/useLazyChatHistory.ts` is shared by `ChatDisplay`, `UnifiedChat`, `YouTubeChat`, and `TikTokChat`. Scrolling near the top fetches the next page, prepends it, and restores scroll position (anchoring) so the viewport does not jump. Loaded history is bounded by `maxHistory`.
- **No gaps**: messages that roll off the front of the live window while it is full are absorbed into the loaded-history window, keeping the timeline contiguous. Removals from a not-yet-full window are treated as deletions and are **not** resurrected.
- **Pruning**: `pruneMessages` runs hourly (and on mount) to drop records older than the retention window.

### 12. Chat Stats

- **Entry point**: A bar-chart button in the stream-info actions row (`ChatHeader` → `StreamInfoBar`) opens an overlay next to the Twitch/YouTube action dropdowns. Those dropdowns group per-platform links: Twitch (stream popout, moderator page) and YouTube (chat popout, current live stream).
- **Stats**: The accumulator in `src/lib/chatStats.ts` folds messages in as they stream by, so counts survive the in-memory window cap (evicted messages are already accounted for). It tracks unique chatters, unique users with the Twitch moderator badge, and repeated-message groups (content normalized case-insensitively with whitespace collapsed), retaining each entry's timestamps. Deleted/optimistic and non-chat message types are excluded from message counts. Message ids are deduped in a session-scoped `seen` set that is never pruned, so a message counted live is not recounted when it reappears in a stream backfill or a recent-messages reload. The accumulator resets on channel switch or when the stream start changes.
- **Per-stream scope**: Stats cover the current broadcast only, bounded below by `streamStartedAt` from `useStreamInfo` (plumbed through `useChatAppState` → `ChatApp` → `ChatDisplay`). Live folding ignores pre-stream messages, and the backfill reads IndexedDB with `getAllChannelHistory(channel, { since: streamStart })`. When the channel is not live there is no stream start, so stats fall back to the current session (non-preloaded messages only). The 5-day IndexedDB retention is unchanged. Only the stats scope is limited.
- **Time window**: A filter bar selects `Stream` (default, the whole current stream), `30 min`, `5 min`, or `2 min`. `buildChatStats(store, limit, window, notBefore)` rebuilds the whole result against `max(notBefore, window cutoff)` (repeated entries need count ≥ 2 inside it. Messages, chatters and mods are counted inside it too). Relative windows are refreshed every 15s while the overlay is open so they age even when chat is idle. The overlay header and footer state which scope is shown ("This stream · since HH:MM" or "This session").
- **Rendering**: `src/components/chat/shared/ChatStatsOverlay.tsx` (styles in `src/styles/chat/ChatStatsOverlay.css`) shows a time-window filter bar, then Chatters and Messages summary cards on one row, followed by an always-expanded Mods section listing the moderator users. The collapsed-by-default "Most repeated messages" section expands the top-50 repeated messages (count ≥ 2), each listing its users. Both lists have a "Copy names" action. Repeated-message counts can be cleared per entry (refresh icon on each row) or all at once via a "reset all counters" button on the section header, which requires a second confirming click. Resetting entries leaves the Chatters/Messages/Mods stats intact. The drawer is `min(100%, max(50%, 300px))` of the chat pane, keeps the header close button visible, and wraps its filters, cards and footer when the pane is narrow.

### 13. Wheel Spin (streamer tool)

- **Entry point**: The "Wheel Spin" item in the Stream tools list (`src/components/chat/shared/StreamerToolsModal.tsx`). Unlike the in-modal tools it opens in a **new browser tab** at `/wheel?channel=<channelKey>`. The tool appears for the streamer and for Twitch moderators when the streamer allowed moderator access (`showStreamTools`).
- **Page**: `src/pages/wheel/index.astro` (manager) and `src/pages/wheel/[wheelId].astro` (shared/public view) both render `src/components/wheel/WheelApp.tsx` (`client:only="react"`). Styles live in `src/styles/wheel.css` and use the app theme tokens (`vars.css` / `themes.css`). The stored chat theme is applied on mount.
- **Canvas wheel**: `src/lib/wheel/draw.ts` (pure) renders the slices with the app accent palette. `wheelGeometry(size)` puts the rim at `0.49` of the canvas so the wheel fills it, and `computeWheelFontSize` binary-searches the largest font satisfying both constraints a label has: its length hub-to-rim (clearing hub and rim by `LABEL_GUTTER`) and its height across the wedge. The wedge is evaluated at the label's **innermost** end, where the slice is narrowest — measuring at the midpoint let long labels on ~16 slices spill into their neighbours. Both bounds shrink with the font, so one search covers them, replacing the old count-based guesswork. `WheelStage` measures the canvas (not the padded stage) so the drawing box matches the layout box. `src/components/wheel/WheelStage.tsx` owns rotation, the 8s CSS spin transition, the spin/win sounds (`public/wheel/wheel-effect.mp3`, `public/wheel/win-effect.mp3`), and derives the winner from the final angle. The option list is snapshotted at spin start (and editing controls are disabled while spinning) so the drawn slices always agree with the announced winner.
- **Data model**: `WheelRecord` (id, name, options[], channelName/channelPlatform, `ownerTokenHash`, timestamps, `isPublic`, `allowDuplicates`, `version`, `history`) in `src/lib/wheel/types.ts`. Options are trimmed and capped at `MAX_WHEEL_OPTIONS` (200) for both the single-add field and the bulk textarea, whose placeholder states the cap; once reached the panel shows a "Maximum of 200 options reached" hint and disables the add actions (removing stays available). Repeats are dropped case-insensitively unless `allowDuplicates` is set, which lets one option fill as many slices as the user adds (so it is more likely to win). Winners are stored newest-first on the record and capped at `MAX_WHEEL_HISTORY`.
- **Persistence**: One JSON file per wheel at `{baseDir}/{wheelId}.json` via `src/server/wheelStore.ts` (atomic temp-file + rename, per-wheel in-process mutex). Base dir resolves from `MIXCHAT_WHEEL_DIR`, else `<cwd>/data/wheels` (`src/server/wheelConfig.ts`). Wheel ids are minted from a 24-char alphanumeric alphabet and validated (`^[A-Za-z0-9]{24}$`) before being used as file names, so a crafted id cannot escape the store directory. Public reads strip `ownerTokenHash`.
- **API**: `GET/POST /api/wheel` (list by channel / create) and `GET/PATCH/DELETE /api/wheel/[wheelId]` (public-or-owner read: owner-token **or** channel-trust mutations). `POST` with `X-HTTP-Method-Override: DELETE` is supported for proxies. Helpers in `src/server/wheelApi.ts`. Rate-limited via `src/lib/rateLimit.ts`.
- **Authorization**: A `channelKey` is only a claim. The channel-trust path (list, create, channel read, channel mutate/delete) additionally requires a server-verified identity from the httpOnly provider cookie: `src/server/wheelAuth.ts` resolves the Twitch login (`/helix/users`) or YouTube channel id (`channels.list?mine=true`) and compares it to the claimed channel. When the access-token cookie is missing or rejected, it mints a new one from the refresh-token cookie via `src/server/providerTokens.ts` (the same refresh used by `/api/refresh-token`) and retries, so the standalone `/wheel` page self-heals expired sessions. Verified identities are cached briefly. Failed refreshes are cooled down. Owner tokens (IndexedDB, `src/lib/wheel/tokenStore.ts`) bypass the provider check but never grant access to another channel's wheel. Provider lookup failures fail closed (401/403).
- **CRUD**: The manager can create, rename, edit options, toggle **Allow duplicates**, and delete. The toggle lives in the Options panel header, is part of the unsaved draft (so it travels with *Save changes*), and switching it off immediately de-duplicates the draft. `PATCH` takes `allowDuplicates` alongside `options`; when only `options` arrive, the stored flag decides whether repeats survive. Editing requires the owner token, a verified matching channel identity, or moderator access. Sharing controls were removed from the manager once streamer/moderator channel access existed, but the `isPublic` field and `/wheel/<id>` public page remain so previously shared links keep working.
- **Layout**: one column with no sidebar gutter, so the wheel and every panel centre on `.wheel-layout`. The sidebar is `position: absolute` outside the layout box (`right: calc(100% + 24px)`), parked in the page's left margin; below 1920px there is no margin to spare, so it drops back into the flow above the main column. The stage is `min(100%, 100dvh - 250px)` so the wheel and its Spin button still fit a 1080p viewport instead of being cut off. There is no ambient particle background.
- **Spinning**: only the broadcaster may spin. `GET /api/stream-tools/access?channelKey=` answers `owner` / `moderator` / `none` (owner first, then the moderator path of `authorizeChannel`). `WheelApp` starts from `none` and fails closed when the lookup errors, so the spin button stays locked until ownership is confirmed, with a warning banner for moderators; everything else stays editable. A moderator is locked out even when an owner token is present (creating a wheel hands the creator its token), so only the broadcaster role or, on a standalone link with no channel claim, an owner token unlocks the spin. While a spin is running every edit control is disabled, including switching or deleting wheels and clearing winners. `WheelStage` clears its pending spin timeout on unmount so navigating away cannot record a winner for an unmounted view.
- **Live sync**: `WheelApp` polls `GET /api/wheel/<id>` every 2s (name, options, winners) and the channel's wheel list every 10s (creations, deletions, renames). A changed `version` replaces the local copy and, unless the viewer has unsaved edits or a spin in progress, the name/options drafts too. This is how a save, rename, delete, or winner recorded by the other party appears without a reload. Client calls throw `WheelApiError` carrying `status`/`Retry-After`; on a 429 both pollers pause for that duration instead of continuing to hit the limiter. `wheel-list` allows 120/min, matching `wheel-read`, because it is now a polled read. A 404 on the active wheel means it was deleted elsewhere: `forgetWheel` clears the selection, falls through to the next wheel (or the empty state) and records the id in `deletedIdsRef`, which also filters it out of any list response that was already in flight so a stale poll cannot revive it.
- **Winner history**: stored newest-first on the wheel record (capped at `MAX_WHEEL_HISTORY`), so the streamer and moderators see the same list. Recording a winner (`addHistory`) through channel trust is owner-only, so a moderator's channel-authorized PATCH is rejected, though owner-token writes still work. A late history response is ignored when another wheel has been selected since the spin.
- **Winner overlay**: `WheelWinnerOverlay` renders a confetti layer from `src/components/wheel/WheelConfetti.tsx`. Pieces are built once per mount (70 by default, `buildConfetti` takes an injectable `random` for tests) and animated purely in CSS via the `wheel-confetti-fall` keyframe, with each piece's horizontal drift baked into a `--confetti-drift` custom property — no timers and no rAF loop. The layer is `aria-hidden` and `pointer-events: none`, and sits behind the winner box (`position: relative; z-index: 1`) so the name stays readable. It renders nothing under `prefers-reduced-motion: reduce`, which also disables the keyframes as a second line of defence. `PATCH` accepts `addHistory` (prepend) and `clearHistory`.

### 14. Stream tools (streamer + moderator control)

- **Naming**: the UI label is **Stream tools** (the internal settings key `streamerToolsEnabled` is unchanged to avoid a settings migration).
- **Access model**: the streamer's local `streamerToolsEnabled` switch is the master switch and is mirrored to a server-side per-channel setting (`enabled`). A second flag, `allowMods`, is toggled from the Stream tools modal and is only writable by the broadcaster. Under it sits a **Give access to** radio group: `modAccess: "all"` (default) grants every Twitch moderator, `modAccess: "selected"` grants only the entries in `allowedMods` (`{ id, login }`, deduped by id with the login lowercased for display). Selections are bounded: `MAX_ALLOWED_MODS` (500) entries of at most `MAX_MOD_FIELD_LENGTH` (64) chars each. The write route rejects anything larger, and the store drops out-of-limit entries on read and on write. The "Only selected moderators" option expands a checkbox list of the channel's moderators loaded by `useChannelModerators` from `GET /helix/moderation/moderators` through `/api/twitch-proxy` (needs the `moderation:read` scope, so sessions created before it show a reconnect hint instead of the list). Rows render only once the fetch has settled, so a grant never flashes as "not a moderator" while the list is still loading, and grants Twitch no longer lists stay visible marked "not a moderator" so they can be cleared. The checkbox carries an info icon that opens a nested dialog summarising what moderators can and cannot do; Escape unwinds that dialog before the Stream tools one. Public read: `GET /api/stream-tools/settings?channelKey=...`; owner-only write: `PUT /api/stream-tools/settings`, which parses the body with `readJsonBody` (16 KB cap) and rejects malformed or oversized selections (`src/server/streamToolsSettings.ts`, base dir `MIXCHAT_STREAM_TOOLS_DIR` else `<cwd>/data/stream-tools`). Stored settings written before `modAccess`/`allowedMods` existed read back as `"all"` / `[]`.
- **Moderator verification**: `src/server/wheelAuth.ts` accepts `{ allowModerators: true }`. When the claimed identity does not match the channel, and the channel is Twitch, and `enabled && allowMods`, it rejects callers whose Twitch user id is not in `allowedMods` when `modAccess` is `"selected"` (matched on id, so a renamed login cannot move a grant, and a missing id fails closed; this is only a pre-filter), then resolves the caller id + the broadcaster id (`getTwitchUserByLogin`) and checks `GET /helix/moderation/channels?user_id=...` with the caller's own token (scope `user:read:moderated_channels`). Moderator status is cached for 60s; settings are read fresh so revoking access takes effect immediately. **YouTube moderators are never granted access.** Owner tokens and matching identities still work as before.
- **UI gating**: `ChatApp` computes `showStreamTools = enabled && (isOnOwnChannel || (isTwitchModerator && allowMods && (modAccess !== "selected" || allowedMods.some(m => m.id === myUserId))))` via `useStreamToolsSettings` (5s polling). `useModeration` now clears `isModerator` on channel change so a mod of the previous channel cannot keep the button. Desktop builds only ever show tools to the broadcaster.
- **Shared Giveaway**: `useGiveaway` takes an optional `channelKey`; when set, config/phase/timer/entries/winner live in `src/server/streamToolsState.ts` and are polled every 2s (`/api/stream-tools/giveaway`). Every authorized client posts matching chat entries (`action: ingest`, deduped by `platform:userId` server-side), the server auto-reveals once `endsAt` passes, and `action: claimAnnounce` makes exactly one client post the winner message. Poll results and action responses are applied only when their `version` is newer, so a GET that started before start/cancel/reveal cannot revert the UI. Entry fields are length-limited and rebuilt from validated properties, request bodies are capped (`src/server/jsonBody.ts`), and the entry count stays at `MAX_ENTRIES`. The **Recent winners** history is also server-side: the server appends an entry when a giveaway transitions to `revealed` (manual reveal or auto-reveal, never twice for the same giveaway), keeps the newest 50, returns it as `history` on every read and action response, and `action: clearHistory` wipes it for all clients at once. Without a `channelKey` (desktop, tests) the original local behaviour is kept, including the `localStorage` history.
- **Polls**: Native Twitch polls are available to Affiliates and Partners only. `ChatApp` derives `affiliateEligible` from `twitchSession.broadcasterType`; non-eligible broadcasters still see the tool but `PollPanel` shows a warning and disables creation. The **Poll** tool creates and ends Twitch polls through Helix (`POST/PATCH /helix/polls`) using the broadcaster's httpOnly token. `usePollCreator` owns the config form and calls `createTwitchPoll` / `endTwitchPoll`; Twitch limits are enforced in `src/lib/streamerTools/poll.ts` (question 1-60 chars, 2-5 unique choices of 1-25 chars, duration 15-1800s, optional Channel Points and Bits voting). `/createpoll` and `/endpoll` are local commands swallowed before chat; both work for the broadcaster and, when the streamer allows mods, for approved moderators. **Hydration**: EventSub only reports events that fire after the subscription is live, so `useLiveEventHydration` (`src/hooks/chat/chatAppStateHelpers/useLiveEventHydration.ts`) restores an in-progress poll when the broadcaster opens or reloads Mixchat on their own channel. It calls `getActiveTwitchPoll` (`GET /helix/polls?first=1` through the proxy) and adopts the poll only when the newest one is `ACTIVE`. A live EventSub update always wins, because the state updater keeps any existing poll. Helix requires `broadcaster_id` to match the token user, so this stays streamer-only and viewers still have no poll data source. No new scope is needed.
- **Mod poll relay**: Helix requires the broadcaster token, so a moderator's create/end request is queued in `src/server/streamToolPollRelay.ts` (`/api/stream-tools/poll`). The broadcaster's open client polls the relay every 2s, claims the pending command, executes it with its own token, and acks the result. Moderator clients read the relayed poll state; the broadcaster mirrors `channel.poll.*` EventSub updates back to the relay so mods see live votes. Only the broadcaster (`authorizeChannel` without `allowModerators`) may claim/ack/sync/reset; approved mods may only enqueue create/end. Pending requests expire after 2 minutes and the relay is in-memory, so it is lost on server restart and requires a single server process. Predictions are not relayed yet and remain broadcaster-only.
- **Predictions**: Native Twitch predictions are available to Affiliates and Partners only and require Channel Points, so `PredictionPanel` shows the same eligibility warning and disables creation for non-eligible broadcasters. The **Prediction** tool creates and manages Channel Points predictions through Helix (`POST/PATCH /helix/predictions`). `usePredictionCreator` owns the config form and exposes `start`, `lock`, `resolve(winningOutcomeId)`, `cancel`, and `startNew`; limits live in `src/lib/streamerTools/prediction.ts` (title 1-45 chars, 2-10 unique outcomes of 1-25 chars, prediction window 30-1800s). Channel Points must be enabled on the channel. `/createprediction` opens the tool, `/lockprediction` locks the active prediction, and `/cancelprediction` cancels it; all are local commands swallowed before reaching chat. Resolving requires choosing the winning outcome in the panel. Live state comes from the existing `channel.prediction.*` EventSub subscriptions and renders in `PredictionPanel`. Requires the `channel:manage:predictions` scope, so existing sessions must reconnect Twitch once. **Hydration**: the same `useLiveEventHydration` hook calls `getActiveTwitchPrediction` (`GET /helix/predictions?first=1` through the proxy) and restores the newest prediction while it is `ACTIVE` or `LOCKED`, so a reload during the prediction window or the lock phase keeps the banner. Resolved and canceled predictions are ignored, and a live EventSub update always wins. This is streamer-only for the same Helix restriction and needs no new scope.
- **Ads Manager**: broadcaster-only tool (hidden from moderators, whose tokens cannot call the endpoints). `AdPanel` (`src/components/chat/shared/AdPanel.tsx`) renders the schedule owned by `useAdBreakNotice` (a single poller shared with the ad-break banner and minimized pill) and shows the next ad break countdown, snoozes available, pre-roll-free time, and last ad break time, using Twitch Ads Manager wording. **Snooze** calls `POST /helix/channels/ads/schedule/snooze` (pushes the next break back 5 minutes) and **Run Ad Break** calls `POST /helix/channels/commercial` with a selectable 30-180s length. Helpers `getTwitchAdSchedule` / `snoozeTwitchNextAd` / `startTwitchCommercial` live in `src/lib/twitch.ts`. Requires the `channel:read:ads`, `channel:manage:ads`, and `channel:edit:commercial` scopes (added to `TWITCH_SCOPES`), so existing sessions must reconnect Twitch once. There is no EventSub event for ads, hence the polling. The panel accepts a `preview` prop used by the dev chat-preview page to render with simulated data and no network calls.
- **Ad break notice banner**: replicates Twitch's chat warning shown to the broadcaster shortly before an automatic ad break (Twitch's own notice is first-party; the only public signal is polling `next_ad_at`, since EventSub's `channel.ad_break.begin` fires only when ads are already running). `useAdBreakNotice` (`src/hooks/chat/useAdBreakNotice.ts`) polls the ad schedule every 30s while the user is on own channel and a live stream is playing (`ChatAppChrome`), and surfaces a notice when `next_ad_at` is within 5 minutes (plus a 2-minute past-grace window). `AdBreakBanner` (`src/components/chat/shared/AdBreakBanner.tsx`, tone `ads` in `BannerShell` + `src/styles/chat/AdBreakBanner.css`) renders in the event-banner stack with the countdown, "Snoozes available: N", and a Snooze button calling the same Helix snooze endpoint as the Ads Manager tool. Dismissing hides only the current break (keyed by `next_ad_at`, so a snoozed break re-shows with the new time). If the schedule request is unauthorized (missing scopes), polling stops until the user reconnects Twitch. A static-data card for this banner lives on the dev chat-preview page.
- **Minimized Ads Manager**: minimizing the Stream tools modal while the Ads tool is active (the modal's minimize button is always enabled for it) closes the modal and shows `AdsIndicator` (`src/components/chat/shared/AdsIndicator.tsx`), a giveaway-indicator-style pill in the chat corner with the next ad break countdown, "Snoozes left", and a Snooze shortcut; clicking it reopens the modal directly in the Ads tool. The pill's data comes from the same `useAdBreakNotice` schedule poll, so the countdown keeps running while the modal is closed. The pill also carries a length picker (30-180s) and a **Run** button calling `runCommercial` (`POST /helix/channels/commercial` through `startTwitchCommercial`), with the button showing the pending length while the request is in flight. It disappears when the modal is closed without minimizing (X button or Escape) and reappears only from a new minimize. ChatApp tracks visibility via `adsIndicatorVisible`, wired through `onMinimizeStreamerTools` (the modal now reports the active tool on minimize).
- **Shared Music Player**: `useMusicPlayer` takes `{ channelKey, isHost }`. Playlists + settings + `isPlaying` are stored in the same channel state and pushed with a 250ms debounce using optimistic concurrency (`PUT /api/stream-tools/music` returns 409 + the current state when the version moved). The version check and write share the channel lock (`mutateStreamToolsStateIfVersion`), so two writers with the same expected version cannot both pass. Switching channels resets the loaded flag, version, and local playlist state, and in-flight responses are ignored for the previous channel. Track fields are length-limited and rebuilt (unknown properties are dropped), and request bodies are capped (`src/server/jsonBody.ts`). Only the broadcaster's client is the **audio host**: it renders the YouTube player and follows `isPlaying`/`volume`/`currentIndex`; moderator clients render a "Playing on the broadcaster's device" placeholder and can still edit playlists, seek state, and play/pause. Existing local IndexedDB playlists are migrated to the server once, and only for the host.
- **Song Queue**: `loadSessionForChannel` / `mutateSessionWithAccess` in `src/server/songQueueApi.ts` add a channel-trust fallback to every owner-token route (read, patch, close, append, item patch/delete, play, announce claim, past read/patch/delete, bulk delete). Creating a channel-bound session (`POST /api/song-queue` with `channelName`/`channelPlatform`) now requires verified channel ownership (broadcaster or allowed moderator), so an anonymous caller cannot poison the queue that `GET /api/song-queue/active` hands out, while queues without a channel still work as standalone share links. `GET /api/song-queue/active` lets an authorized moderator adopt the channel's current open queue without the owner token, and `useSongQueue` polls it every 3s so streamer and moderators stay in sync. A stored ended (tokenless) session is cleared and the channel's newer active queue is adopted on reload and when a poll or refresh discovers the end. `POST /api/song-queue/[sessionId]/announce` claims the current item's "now playing" announcement on the session, so only one open client posts it to chat.
- **Desktop**: `IS_DESKTOP` hides Wheel Spin and Song Queue from the tool list, disables the song-queue hook, and never grants moderator access (the desktop server is local, so a remote moderator cannot reach it).

### 15. First-message marks

- **Existing Twitch marks**: messages carrying the Twitch `first-msg` IRC tag (`TwitchMessage.isFirstMessage`) keep their original badge unchanged: the teal **"First Message"** label/highlight, shown unconditionally regardless of any setting.
- **Setting**: the Global Settings → Chat checkbox **Mark first messages per stream** (`markFirstMessages`, localStorage `mixchat_mark_first_messages_per_stream`, default off) additionally marks each author's first message in the current stream with a **distinct indigo "First message on stream" badge** (label + highlight, `EVENT_CONFIG["first-message-on-stream"]`), client-side, for both platforms (covers tag-less Twitch messages and all YouTube messages).
- **Per-channel scope**: under the checkbox (when enabled) a multi-select lists the user's Twitch following list (`allTwitchChannels` from `useTwitchChannels`, threaded AppContainer → AppSidebar → LoginPanel → EmbedConfigModal) with a search filter. The picked channel logins are stored in `markFirstMessageChannels` (localStorage `mixchat_mark_first_messages_channels`, in the settings backup). An empty selection applies on every channel; otherwise `ChatAppContent` gates the flag with `isFirstMessageChannelInScope(selectedTwitchChannelName, ...)` before passing it to the chat surfaces. Selected channels that are no longer followed render as stale rows so they can be cleared.
- **Badge priority** (`TwitchEventIcon`): the tag badge wins over everything (unchanged); the stream badge renders only when no other event label applies, so cheers/subs keep their own labels. When a message has the tag, the stream badge is suppressed and the teal style is used.
- **Tracking**: `src/hooks/chat/useFirstMessageIds.ts` scans a surface's rendered message list, keyed per platform (`platform:id`), scoped by `channel + streamStartedAt` (session fallback when offline, same rule as chat stats; resets on scope change). Each author keeps their earliest in-scope message id even after it leaves the rendered window, so marks do not drift onto a later message; a later-arriving earlier message (lazy history) moves the mark. `ChatDisplay`, `UnifiedChat`, and `YouTubeChat` each run the hook and pass a per-message `showFirstMessage` prop down to `TwitchMessageContent` / `YouTubeMessageContent` (Twitch effective mark = tag OR setting-gated scan result; the class/style follow which badge applies). YouTube marks render the shared `.message.first-message` style with indigo vars plus the `First message on stream` `yt-event-label`, and only on plain messages (event messages keep their own label).

### 16. Stream notes

- **Entry point**: a notes button (`MdEditNote`, `data-stream-notes-trigger`) in the stream-info actions row of `ChatHeader` (`StreamInfoActions`), next to the Chat stats button. It is available to every viewer, not only the streamer or moderators, and stays available during Twitch VOD playback.
- **Overlay**: `src/components/chat/shared/StreamNotesOverlay.tsx` (styles in `src/styles/chat/StreamNotesOverlay.css`), modeled on `ChatStatsOverlay`: a slide-in panel over the chat that closes on Escape or an outside click (the trigger is excluded so it does not immediately re-close). Opening notes closes chat stats and vice versa. The panel is self-contained: it takes `channel`, `streamStartedAt`, optional `vodId` / `streamTitle` / `getVodOffsetMs`, and `onClose`, then loads and mutates its own notes. Its header links to the current VOD (or the channel's VOD list while live) and opens the all-notes modal. Like the stats drawer it is at least 300px wide (up to the full pane), and its header actions and compose footer wrap so the close and add actions stay reachable on narrow panes.
- **Stream identity**: each note stores the stream it belongs to. Live notes key on `channel + streamStartMs`, offline notes on `channel + page-session anchor`, and VOD notes on `channel + vodId`. `noteStreamKey`/`streamScopeKey` in `src/lib/notes/types.ts` define the grouping, and `noteVodUrl` builds the exact `https://www.twitch.tv/videos/<id>` link when a VOD id is known, otherwise `https://www.twitch.tv/<channel>/videos`. `noteMixchatVodUrl`/`mixchatChannelVodUrl` build the matching in-app routes (`/channel/<login>?vod=<id>&t=<time>` or `?archive=1`), which `parseMixchatVodDeepLink` reads in `AppContainer` and `ChatView` opens in the archive player (`parseVodTimeParam` accepts both `1h2m3s` and bare seconds). `ChatView` consumes that deep link on the first channel selection and reports it back through `onInitialVodConsumed`, so `AppContainer` drops it and a later remount (home, logout) cannot reopen the same VOD. The notes overlay and all-notes page resolve a live note's VOD id by matching the channel's archive list to `streamStartMs` (30-minute tolerance via `src/lib/notes/vod.ts`, closest match) and persist it, so past live notes get exact links after the broadcast ends.
- **Timestamps**: a note is stamped with the elapsed stream time (`Date.now() - streamStartedAt`) formatted exactly like the header `.uptime-display` (`1h 23m 45s`, `23m 45s`, `3d 2h 15m`). VOD notes use the player playhead instead (`vodOffsetMs`, read from `vodPlayerRef`), so they keep the moment inside the VOD. The timestamp chip links to the VOD at that moment (`https://www.twitch.tv/videos/<id>?t=1h2m3s`) when the VOD id is known, otherwise to the channel's VOD list. A normal click opens that moment in Mixchat's archive player (`ActiveMedia.startTimeMs` reaches `TwitchJSEmbed` as its `time` option and a READY seek), while modified clicks keep the Twitch fallback. When the channel has a linked YouTube live stream, live notes also store that video id plus the video's actual start time (fetched from `/api/youtube-video-start`, which reads `getInfo(...).basic_info.start_timestamp`), so a YouTube stream that started later than Twitch still gets a correct second timestamp link (`https://www.youtube.com/watch?v=<id>&t=65s`). The all-notes page resolves missing YouTube start times for older notes. VOD notes skip the YouTube link because their playhead is Twitch-specific. A separate copy button keeps the old copy-to-clipboard action. Without a live stream the anchor is the page-load time (`performance.timeOrigin`) and the note is labeled `Session · <date>`. The compose button shows the live elapsed time, ticking every second while the panel is open. Each note stores the anchor it was written against, so notes from earlier streams keep their original elapsed time.
- **Interactions**: compose box (Ctrl/Cmd+Enter submits, capped at `MAX_NOTE_LENGTH`), an **Include timestamp** checkbox (on by default) to save a note without a timestamp, search filter, newest first, click the timestamp chip to open the VOD at that time inside Mixchat, a YouTube chip when the channel has a linked live stream, a copy button for the raw timestamp, inline edit, and delete behind a second confirming click (3s window). The overlay header and every archive group also show a `Watch on YouTube` button linking to the plain video URL, sitting next to the VOD button. Notes from another stream show a `Stream · <date>` / `VOD <title>` label with a VOD link that also opens in-app.
- **All notes page**: `src/components/notes/NotesArchiveModal.tsx` renders the archive as an app-level modal over the current view, including the landing page, and is lazy-loaded (`React.lazy`) so the archive stays out of the landing bundle. The stream-notes drawer's **All notes** action dispatches `mixchat:show-notes-archive` and closes the drawer, while the footer **Notes** chip is marked with `data-notes-archive-link`; `AppContainer` listens for both and opens the modal. The modal traps Tab inside its dialog, restores focus on close, and closes on Escape, its header **Close** button, or a backdrop press that began on the backdrop (a drag from inside the dialog cannot close it). Timestamp and VOD links open the moment in the mounted viewer through `dispatchOpenVodEvent` when that viewer is on the note's channel, closing the modal as they go, and fall back to normal navigation to the `/channel/...?vod=...&t=...` route otherwise. `src/pages/notes.astro` still mounts `src/components/notes/NotesArchive.tsx` (styles in `src/styles/NotesArchive.css`) as a client-only standalone fallback for direct links, no-JS, and modified clicks. The archive reads every note from IndexedDB, groups them by stream, sorts groups by their newest note, and renders the channel, note count, timestamp chips, search, and per-group VOD links. Each group's VOD button takes the exact VOD id from any note in the group, not only the first. The page is `noindex` and local-only, like the notes themselves.
- **Storage**: IndexedDB `mixchat_notes` v1 (`src/lib/notes/idb.ts`), store `notes` keyed by `id` with a `channel` index, newest-first reads. New optional fields (`vodId`, `vodOffsetMs`, `youtubeVideoId`, `youtubeStartMs`, `streamTitle`) are filled with nulls when reading legacy rows. Each channel keeps its newest `MAX_NOTES_PER_CHANNEL` (500) notes, older ones are pruned on write. Storage failures are swallowed, matching the other IDB wrappers.
- **Backup**: notes are serialized into the file and Google Drive backups under the synthetic `mixchat_stream_notes` key (`exportSettings`/`importSettings`, `backupSettingsToDrive`/`restoreSettingsFromDrive`), the same special-case pattern as event sounds. Restore writes them back by id and drops malformed rows.

### 17. Chat layout (unified vs split vs official embed)

- **Global default**: Global Settings → Chat → **Unify chats** (`unifyChatEnabled`, localStorage `mixchat_unify_chat`, default on). When on, `ChatAppContent` renders the merged `UnifiedChat` (Twitch chat with linked YouTube and TikTok chats together); when off, `SplitChatContent` renders Twitch chat and the linked YouTube chat/embed and TikTok panel as separate panes. **Use official YouTube chat embed** (`useYoutubeEmbed`, localStorage `mixchat_use_youtube_embed`) replaces the custom YouTube chat when the layout is split. The global setters keep both flags mutually exclusive, and unified chat takes precedence if both are somehow saved as on.
- **TikTok in split vs unified**: with a linked TikTok account, `SplitChatContent` stacks a `TikTokPanel` beside the YouTube panel (both flex-share the secondary pane height) and `UnifiedChat` includes TikTok messages when unified mode is on; TikTok is read-only unless the server has `TIKTOK_API_KEY` and `TIKTOK_SESSION_ID` configured.
- **Per-channel overrides**: under the checkbox, a searchable picker lists the Twitch following list (same `allTwitchChannels` threading as first-message marks) with a `Default` / `Unified` / `Split (custom YouTube chat)` / `Official YouTube embed` select per channel. Overrides are stored as a login-keyed map in `mixchat_unify_chat_channels` (`ChatLayoutChannelOverrides`, included in file and Google Drive backups) whose values are `unified`, `split`, or `embed`. A missing entry follows the global default. Saved overrides for channels that are no longer followed stay listed as stale rows so they can be cleared, and the picker's search stays available when only saved rows remain. `normalizeChatLayoutChannelOverrides` trims and lowercases keys and migrates legacy boolean values (`true` unified, `false` split) on load so imported or hand-edited maps resolve and can be removed.
- **Resolution**: `resolveChatLayout` (`src/lib/chatLayout.ts`) matches the channel login case-insensitively and ignores surrounding whitespace. `ChatView` resolves the effective `unifyChatEnabled` and `useYoutubeEmbed` for `selectedTwitchChannelName` before passing them to `ChatApp`, so the layout branch, YouTube polling, and scroll behavior all use the same per-channel mode. Explicit per-channel choices win in both directions, including turning the official embed on or off for a single channel.
- **Official YouTube chat (desktop)**: with the official embed enabled in the Tauri shell, `YouTubePanel` renders `DesktopYouTubeChat` (`src/components/chat/shared/DesktopYouTubeChat.tsx`, styles in `src/styles/chat/DesktopYouTubeChat.css`) as a placeholder while the shell places its own popout over the rectangle through `youtubeChatSync` / `youtubeChatDetach` (`src/lib/desktopShell.ts`). Panel toolbar styles live in `src/styles/chat/YouTubePanel.css`.

## Project Conventions

### Naming
- **Components**: PascalCase (e.g., `ChatApp.tsx`, `StreamEmbed.tsx`)
- **Hooks**: `useCamelCase` (e.g., `useChatAppState.ts`, `useTwitchChat.ts`)
- **Libraries**: Lowercase (e.g., `twitch.ts`, `youtube.ts`, `badges.ts`)
- **CSS files**: Match component name (e.g., `ChatApp.css` → component in `ChatApp.tsx`)
- **Test files**: Mirror src structure under `test/` (e.g., `test/lib/emotes.test.ts`)

### Coding Patterns
- **No barrel exports**: Prefer direct imports from file paths.
- **Explicit props**: Components define their own props inline or via exported interface.
- **CSS classes over inline styles**: Components use CSS classes defined in co-located or shared CSS files.
- **Inline styles allowed** for dynamic values (e.g., `style={{ color: userColor }}`).
- **Schema imports**: Use `import pkg from "../../package.json" with { type: "json" };` for JSON imports.
- **Path alias**: `@/*` maps to `./src/*` (TypeScript paths config).

### CSS Architecture
- **Theme variables** in `src/styles/themes.css` and `src/styles/vars.css`.
- **Theme-aware logo**: `Logo.tsx` / `Logo.astro` render the wordmark as inline SVG from `src/lib/logoPaths.ts` (potrace trace of the former `public/logo.webp` / `public/logo-twitch.webp`, now removed). The X mark (plus Twitch emote in twitch-only builds) fills with `--color-accent`, so it follows the active theme; the wordmark fills `--color-text-white`. Social cards use the static 1200x630 covers `public/og-cover.png` / `public/og-cover-twitch.png`, generated from the same vector data (scrapers cannot run JS or theme a raster).
- **Global reset** in `src/styles/global.css`.
- Each component has an associated CSS file in `src/styles/`.
- Chat-specific CSS lives under `src/styles/chat/`.

### Testing
- **Framework**: Vitest with jsdom environment.
- **Setup**: `test/setup.ts` (global mocks for dialogs, crypto, etc.).
- **Pattern**: Tests mirror the source tree under `test/`.
- **Commands**: `bun run test`, `bun run type-check`, `bun run lint`, `bun run fmt:check`.
- **Lint and format**: Bun 1.5 built-in `bun lint` and `bun fmt`, configured in `bunfig.toml` (`[lint]`, `[fmt]`). `bun run lint` runs with `--max-warnings=753` as a ceiling that ratchets down as existing warnings (mostly `no-explicit-any` and `no-unused-vars`) are fixed. Lower it when that happens. `fmt` covers `src`, `test`, and root `.mjs`/`.ts` config files, not CSS or markdown.
- **CI**: `.github/workflows/ci.yml` runs on PRs and pushes to `main` with Bun only: frozen install, `astro sync`, type-check, lint, format check, test, and build. Scripts run with `bun --bun` so Vitest and Astro do not fall back to Node.

### Storage
- **localStorage keys** are versioned: `mixchat_{key}:v{number}`
- **Storage migration** handled in `src/lib/storageMigration.ts`.
- Settings are backed up to Google Drive via `src/lib/driveSync.ts`. The Backup & Restore tab can auto-save them every 5 minutes (`useAutoDriveBackup`, localStorage `mixchat_auto_backup_drive`), only while the Google session has Drive access. The opt-in stays local to the browser and is excluded from file and Drive backups, so a restore cannot start recurring uploads. Auto-save skips unchanged payloads, shares a serialized upload queue with manual saves and restores, and reports the last result next to the checkbox. A queued auto-save is dropped when consent, the Drive account, or a Drive restore changes before it runs. A failed notes read aborts the upload so the existing backup remains intact.

### Auth Flow

**Web (hosted site):**
1. User clicks "Login with Twitch/Google" → popup opens.
2. Backend handles OAuth callback at `/auth/twitch/callback` or `/auth/youtube/callback`.
3. Session data sent back to opener via `postMessage({ type: "mixchat_session", session })`.
4. Parent window receives, stores in `localStorage`.
5. On app load, sessions restored from `localStorage` via `useAuthSessions`.

**Desktop (public-client OAuth, built with `PUBLIC_APP_PLATFORM=desktop`):**
- `src/lib/constants.ts` exposes `IS_DESKTOP` (from `PUBLIC_APP_PLATFORM`) and the shared `TWITCH_SCOPES`.
- Twitch uses the OAuth **Device Code Grant** via `/api/auth/twitch/device/start` (returns the user code) and `/api/auth/twitch/device/poll` (sets the auth cookies on approval). A Public Twitch app is used, so no client secret. UI: `src/components/TwitchDeviceLoginModal.tsx`.
- Google/YouTube uses **PKCE** with a Google "Desktop app" OAuth client. The desktop build has two delivery modes:
  - **Tauri (`?mixchat-shell=tauri` or `window.__MIXCHAT_SHELL__ === "tauri"`)**: `POST /api/auth/google/desktop/start` creates a pending handoff (`src/server/googleHandoff.ts`) and returns the Google URL. The app opens it with `POST /api/desktop/open`, which spawns the system browser from the local server. The callback recognizes the handoff state, exchanges the code with the stored PKCE verifier, and stores the result in the handoff. The app polls `POST /api/auth/google/desktop/poll`, which sets the httpOnly auth cookies in the app's own cookie jar and returns the session. This avoids the embedded-webview block, the missing `window.opener`, and the page reload caused by navigating the WebView2 window. When `bun run dev` runs the web bundle against the Tauri shell, these routes and `/api/desktop/open` are enabled only if the dev server is started with `MIXCHAT_DESKTOP_DEV=1`. A normal dev server returns 404. Twitch remains on the web flow in that mode. The legacy Google popup path is disabled in desktop builds so a baked client ID is never paired with a runtime client secret.
  - **Legacy popup**: `/api/auth/google/pkce` issues the challenge and stores the verifier cookie, and the popup callback posts the session through `window.opener`.
- Handoff records live for 10 minutes, are capped at 20, and are single use. Drive-only grants use the same flow with `flow: "drive"`.
- `astro.config.mjs` sets `ssr.noExternal: true` and keeps `jsdom` external in desktop builds. `jsdom` reads a stylesheet relative to `__dirname`, which breaks when bundled into ESM, so the Tauri prepare step installs only `jsdom` next to the server bundle. Everything else is bundled and needs no `node_modules`.
- The embedded Twitch player authenticates with Twitch's own web session, not the API access token. The app opens `/desktop/twitch-activate?url=...` (`src/pages/desktop/twitch-activate.ts`) instead of `twitch.tv` directly, so the shell can promote it to a child webview (`twitch-activate`) that shares the WebView2 profile, and that one login also stores Twitch cookies for the player. The handler only redirects to `https://*.twitch.tv` URLs, so when the shell does not intercept it the flow still works. The device poll then creates the API session. When the device login starts, the shell also opens the login guide (`/help/twitch-login`) in a `twitch-help` child webview, and when the login succeeds or is cancelled it closes both child windows through the `/desktop/twitch-close` route. **Account > Log in to Twitch player** remains as a fallback that opens `https://www.twitch.tv/login` and reloads the main window on close.
- Twitch token refresh (`/api/refresh-token`, `src/server/providerTokens.ts`) omits the client secret for desktop builds (Public app). Google refresh (`refresh-token`, `providerTokens`, `gdrive.ts`) still sends its desktop client secret.
- Desktop builds resolve `/api/parent-domain` from the loopback request host instead of the baked `site`, so the Twitch embed's `parent` matches the app origin.
- Desktop builds bind the server to `127.0.0.1` (`astro.config.mjs` `server.host`), because `@astrojs/node` standalone otherwise resolves the default `host: true` to `0.0.0.0` and would expose `/api/desktop/open` and the OAuth handoff endpoints to the LAN. A runtime `HOST` env var still overrides this.
- The confidential web flows are unchanged. `src/pages/auth/twitch/callback.ts` returns 404 in desktop mode.

## Common Tasks Guide

### Adding a new setting
1. Add state + setter in `useChatSettings` hook.
2. Add prop to `SettingsProps` interface in `src/lib/settings/types.ts`.
3. Thread through `AppContainer` → `LoginPanel` (for sidebar) and/or `OnboardingWizard`.
4. Wire into `ChatApp` if needed for chat behavior.

### Adding a new event type for Twitch EventSub
1. Create consumer hook in `src/hooks/chat/eventSubHelpers/`.
2. Wire subscription in `useEventSub.ts` (add to `subscriptionConfigs`).
3. Connect to `useChatAppState` via `chatAppStateHelpers`.
4. Create banner/notification component in `src/components/chat/shared/`.

### Showing build metadata (version / git branch)

- `src/lib/version.ts` exports `DISPLAY_VERSION` (from `package.json`, prerelease suffix stripped) and `GIT_BRANCH`.
- The branch is **not** read at runtime: `astro.config.mjs` runs `git rev-parse --abbrev-ref HEAD` (falling back to a short SHA when detached, `""` when git is unavailable) and injects it through Vite's `define` as `__GIT_BRANCH__`, so both the SSR template and the client bundle get a plain string.
- `version.ts` guards with `typeof __GIT_BRANCH__ === "string"`, so a context without the define (Vitest) degrades to `""` instead of throwing on an undeclared identifier.
- The footer (`src/layouts/MainLayout.astro`) renders `Branch: <name>` in a chip next to `DISPLAY_VERSION`, and omits it when empty; both chips are hidden below 900px.

### Adding a new emote provider
1. Create provider module in `src/lib/emotes/` (e.g., `newProvider.ts`).
2. Implement fetch by channel and global emotes.
3. Register in `src/lib/emotes/index.ts`.
4. Add search support in `src/lib/emotes/search.ts`.

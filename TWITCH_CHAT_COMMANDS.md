# Twitch Chat Commands

Reference for the Twitch chat slash commands currently supported by Mixchat.

## Mixchat commands

| Command | Usage | Description | Access |
|---|---|---|---|
| `/announce` | `/announce <message>` | Send a highlighted announcement | Broadcaster or moderator |
| `/pin` | `/pin <message>` | Send a message and pin it to chat | Broadcaster or moderator |
| `/unpin` | `/unpin` | Unpin the current pinned chat message | Broadcaster or moderator |
| `/shoutout` | `/shoutout <username>` | Send a Twitch shoutout to another channel | Broadcaster or moderator |
| `/clear` | `/clear` | Clear Twitch chat | Broadcaster or moderator |
| `/ban` | `/ban <username> [reason]` | Permanently ban a user | Broadcaster or moderator |
| `/timeout` | `/timeout <username> <duration> [reason]` | Temporarily time out a user. Duration accepts `s`, `m`, `h`, or `d` suffixes | Broadcaster or moderator |
| `/unban` | `/unban <username>` | Remove a ban from a user | Broadcaster or moderator |
| `/untimeout` | `/untimeout <username>` | Remove a timeout from a user | Broadcaster or moderator |
| `/warn` | `/warn <username> <reason>` | Send a Twitch warning to a user | Broadcaster or moderator |
| `/raid` | `/raid <username>` | Start a raid to another channel | Broadcaster only |
| `/unraid` | `/unraid` | Cancel the current raid | Broadcaster only |
| `/createpoll` | `/createpoll` | Open the Twitch poll creator in Stream tools | Broadcaster or approved moderator with Stream tools enabled |
| `/endpoll` | `/endpoll` | End the active Twitch poll | Broadcaster or approved moderator with Stream tools enabled |
| `/createprediction` | `/createprediction` | Open the Twitch prediction creator in Stream tools | Broadcaster with Stream tools enabled |
| `/lockprediction` | `/lockprediction` | Lock the active Twitch prediction | Broadcaster with Stream tools enabled |
| `/cancelprediction` | `/cancelprediction` | Cancel the active Twitch prediction | Broadcaster with Stream tools enabled |

### Notes

- Twitch chat commands are only handled while a Twitch session is active and the selected channel is Twitch.
- Poll and prediction commands are local commands. They are intercepted before sending and do not reach Twitch chat.
- Twitch API permissions are enforced by Twitch for moderation commands.
- Unknown slash commands are sent through Twitch as normal chat messages.

## Streamer.bot Chat comparison

Streamer.bot Chat's built-in Twitch slash commands and their Mixchat equivalent.

| Streamer.bot Chat command | Mixchat support |
|---|---|
| `/title <title>` | Not a slash command, title edit is available in the UI |
| `/game <name>` | Not a slash command, category edit is available in the UI |
| `/me <message>` | Not supported |
| `/announce [color] <message>` | Partial, Mixchat `/announce <message>` has no color argument |
| `/timeout <user> <duration> [reason]` | `/timeout` |
| `/ban <user> [reason]` | `/ban` |
| `/unban <user>` | `/unban` |
| `/mod <user>` | Not supported |
| `/unmod <user>` | Not supported |
| `/vip <user>` | Not supported |
| `/unvip <user>` | Not supported |
| `/slow <duration>` | Not supported |
| `/slowoff` | Not supported |
| `/subscribers` | Not supported |
| `/subscribersoff` | Not supported |
| `/commercial <duration>` | Not a slash command, Run Ad Break is available in the Ads UI |
| `/raid <channel>` | `/raid` |
| `/raidcancel` | `/unraid` |
| `/shoutout <user>` | `/shoutout` |
| `/unpin` | `/unpin` |
| `/clear/twitch` | `/clear` |

Streamer.bot Chat local commands `/clear`, `/clear/overlay`, and `/action` are not Twitch commands and are not included in the comparison.

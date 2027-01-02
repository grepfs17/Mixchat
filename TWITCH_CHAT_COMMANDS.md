# Twitch Chat Commands

Reference for the Twitch chat slash commands currently supported by Mixchat.

## Mixchat commands

| Command | Usage | Description | Access |
|---|---|---|---|
| `/announce` | `/announce [color] <message>` | Send a highlighted announcement with an optional `blue`, `green`, `orange`, `purple`, or `primary` color | Broadcaster or moderator |
| `/me` | `/me <message>` | Send an action message | Any viewer |
| `/title` | `/title <title>` | Set the stream title | Broadcaster |
| `/game` | `/game <name>` | Set the stream category | Broadcaster |
| `/pin` | `/pin <message>` | Send a message and pin it to chat | Broadcaster or moderator |
| `/unpin` | `/unpin` | Unpin the current pinned chat message | Broadcaster or moderator |
| `/shoutout` | `/shoutout <username>` | Send a Twitch shoutout to another channel | Broadcaster or moderator |
| `/mod` | `/mod <username>` | Add a moderator to the channel | Broadcaster |
| `/unmod` | `/unmod <username>` | Remove a moderator from the channel | Broadcaster |
| `/vip` | `/vip <username>` | Add a VIP to the channel | Broadcaster |
| `/unvip` | `/unvip <username>` | Remove a VIP from the channel | Broadcaster |
| `/slow` | `/slow [seconds]` | Enable slow mode, 3 to 120 seconds, default 60 | Broadcaster or moderator |
| `/slowoff` | `/slowoff` | Disable slow mode | Broadcaster or moderator |
| `/subscribers` | `/subscribers` | Enable subscribers-only mode | Broadcaster or moderator |
| `/subscribersoff` | `/subscribersoff` | Disable subscribers-only mode | Broadcaster or moderator |
| `/commercial` | `/commercial [seconds]` | Run a commercial break, 30, 60, 90, 120, 150, or 180 seconds, default 60 | Broadcaster |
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
- `/announce`, `/title`, `/game`, `/mod`, `/unmod`, `/vip`, `/unvip`, `/slow`, `/slowoff`, `/subscribers`, `/subscribersoff`, and `/commercial` require Twitch scopes added after the initial release. Existing sessions must reconnect Twitch once.
- Twitch API permissions are enforced by Twitch for moderation and chat settings commands.
- Unknown slash commands are sent through Twitch as normal chat messages.

## Streamer.bot Chat comparison

Streamer.bot Chat's built-in Twitch slash commands and their Mixchat equivalent.

| Streamer.bot Chat command | Mixchat support |
|---|---|
| `/title <title>` | `/title` |
| `/game <name>` | `/game` |
| `/me <message>` | `/me` |
| `/announce [color] <message>` | `/announce [color] <message>` |
| `/timeout <user> <duration> [reason]` | `/timeout` |
| `/ban <user> [reason]` | `/ban` |
| `/unban <user>` | `/unban` |
| `/mod <user>` | `/mod` |
| `/unmod <user>` | `/unmod` |
| `/vip <user>` | `/vip` |
| `/unvip <user>` | `/unvip` |
| `/slow <duration>` | `/slow` |
| `/slowoff` | `/slowoff` |
| `/subscribers` | `/subscribers` |
| `/subscribersoff` | `/subscribersoff` |
| `/commercial <duration>` | `/commercial` |
| `/raid <channel>` | `/raid` |
| `/raidcancel` | `/unraid` |
| `/shoutout <user>` | `/shoutout` |
| `/unpin` | `/unpin` |
| `/clear/twitch` | `/clear` |

Streamer.bot Chat local commands `/clear`, `/clear/overlay`, and `/action` are not Twitch commands and are not included in the comparison.

# Server Directory

An [Equicord](https://github.com/Equicord/Equicord) user plugin that adds a **Server Directory** to every server you're in: a searchable, filterable list of its members, built to answer questions like *who never talks here?*, *who looks like an alt?* or *who can actually ban people?* in a couple of clicks.

> [!NOTE]
> This is a user plugin: it isn't shipped with Equicord, so you need a [devbuild](https://github.com/Equicord/Equicord#installing-equicord-devbuild) to use it.

## Contents

- [Features](#features)
- [Opening the directory](#opening-the-directory)
- [Filters](#filters)
- [Which members are listed](#which-members-are-listed)
- [Scans](#scans)
- [Settings](#settings)
- [Installation](#installation)
- [Limitations](#limitations)
- [Privacy](#privacy)
- [License](#license)

## Features

- 📇 **Member list** for any server, with avatar, display name, username, badges, join date and account creation date.
- 👤 **Open profiles** with a click. Right click a member for **Open Profile**, **Message**, **Copy User ID** and **Copy Username**.
- 🔎 **Search** by display name, username, nickname or user ID, and narrow the list down to a single role.
- 🧩 **Filters** with live counters for silent users, possible alts, moderators, managers, Nitro users, badges, muted members and more. Combine them with **All filters** (AND) or **Any filter** (OR).
- ↕️ **Sorting** by join date, account age, name or message count.
- 🏷️ **Tags** on every row explaining *why* a member matches: which permissions they have, how soon after creating the account they joined, why they count as muted, who invited them.
- 📤 **Export CSV** of the current list, ready for Excel or Google Sheets.

## Opening the directory

Any of these opens the directory for that server:

- The **Server Directory** button in the channel toolbar (next to threads, pins and the member list).
- Right click a server icon → **Server Directory**.
- Server name dropdown → **Server Directory**.

## Filters

### Main filters

| Filter | Matches |
| --- | --- |
| **Silent Users** | Members with no messages in the channels you can read. Needs a [message scan](#scans). |
| **Possible ALTs** | Members who joined the server within 24 hours (configurable) of creating their Discord account. The tag tells you the exact gap. |
| **Mod Powers** | Members who can kick, ban, timeout, manage messages, nicknames or threads, or mute, deafen and move people in voice. Administrators count too. |
| **Owner Powers** | The server owner, administrators, and members with Manage Server, Manage Roles, Manage Channels or Manage Webhooks. |
| **Nitro Users** | Nitro confirmed from the profile, or likely from Nitro only perks: animated avatar, profile banner, server avatar, display name style, boosting. Likely ones are tagged `Nitro?`. |
| **Muted Users** | Members who are timed out, server muted in voice, still pending rules screening, or unable to write in any channel because of their roles and channel overrides. |

### Badge filters

One filter per badge, shown with the badge icon and named **`<Badge> Badge`** (for example *HypeSquad Bravery Badge*).

- Badges stored in public flags work right away: Discord Staff, Partnered Server Owner, Moderator Programs Alumni, HypeSquad Events, Bravery, Brilliance, Balance, Bug Hunter, Golden Bug Hunter, Active Developer, Early Verified Bot Developer, Early Supporter.
- Badges that only exist on the profile (Nitro and its tenure tiers, Server Booster levels, Quest, Originally Known As, and so on) show up after a [profile scan](#scans).

### More filters

| Filter | Matches |
| --- | --- |
| Boosters | Currently boosting the server. |
| Bots | Bot accounts. |
| New Accounts | Account created in the last 7 days (configurable). |
| No Roles | Members without any role. |
| Default Avatar | Members who never set an avatar. |
| Rejoined | Members who left and joined again. |
| Pending Screening | Members who haven't accepted the server rules yet. |
| Flagged Spammers | Accounts Discord flagged as likely spammers. |
| Quarantined | Members whose name, bio or server tag got quarantined by AutoMod. |
| Unusual DM Activity | Members Discord flagged for unusual DM activity. Only moderators receive this data. |

## Which members are listed

Discord doesn't send the full member list of a server to regular members, so what you see depends on your permissions.

- **You're a moderator** (Administrator, Manage Server, Kick, Ban, Timeout, Manage Roles or Manage Nicknames): the plugin loads every member through the same endpoint Discord's own *Members* page uses. You also see who invited each member and how they joined (invite, vanity URL, Server Discovery...).
- **You're a regular member**: you see the members your client already knows, such as online members from the member list, people who wrote in channels you opened and people in voice channels. The header shows how many members are loaded out of the server total, and the list grows as Discord loads more.

## Scans

Two pieces of information aren't available without extra requests, so they're fetched on demand. Both scans:

- run only on the members currently shown, so you can filter first and scan only what you care about;
- send one request at a time with a pause in between, and wait whenever Discord asks to slow down;
- can be stopped at any time and update the list as they go;
- are saved locally, so you never have to scan the same member twice.

**Scan messages** finds silent users through Discord's message search. Instead of one search per member, it searches up to 25 members at once: a group with no results is silent as a whole, otherwise everyone who shows up in the results has written and only the rest of the group gets searched again. On servers full of lurkers this is many times faster. Before trusting group results, the plugin checks that search really combines several authors and falls back to one member at a time if it doesn't. Members who write later are removed from the silent list automatically. **Forget message scan** clears the saved results for the server.

**Scan profiles** fetches member profiles to confirm Nitro and read every profile badge.

> [!WARNING]
> Every request is one your own client could send, but hundreds of them in a row aren't normal traffic. Keep the default delays and don't scan huge servers in one go.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| Toolbar button | On | Show the Server Directory button in the channel toolbar. |
| Auto load members | On | Load the full member list when you open the directory on a server where you're a moderator. |
| ALT window | 24 hours | Max time between account creation and joining for **Possible ALTs**. |
| New account age | 7 days | Max account age for **New Accounts**. |
| Search delay | 1500 ms | Pause between message searches. |
| Profile delay | 2000 ms | Pause between profile fetches. |

## Installation

1. Set up an Equicord devbuild by following the [official instructions](https://github.com/Equicord/Equicord#installing-equicord-devbuild).
2. Clone this repo into the user plugins folder:
   ```sh
   cd Equicord/src/userplugins
   git clone https://github.com/Centoventotto/PerServerDirectory.git
   ```
3. Build and inject:
   ```sh
   pnpm build
   pnpm inject
   ```
4. Restart Discord and enable **ServerDirectory** in the plugins list.

To update, run `git pull` in the plugin folder, build again and restart Discord.

## Limitations

- **Full member lists are moderator only.** Getting every member without moderation permissions would mean scraping the member list, which Discord treats as selfbot behaviour, so the plugin doesn't do it.
- **Silent Users only covers channels you can read.** Someone who only writes in channels hidden from you will look silent, and deleted messages don't count.
- **Nitro isn't public data.** Without a profile scan it's an educated guess.
- **Muted Users is computed from permissions**, so it can be slightly off in unusual setups such as forum only or voice only servers.

## Privacy

Everything runs inside your Discord client and talks only to Discord. Scan results (message counts, Nitro type and badge ids per user) are stored locally in Equicord's DataStore and never leave your machine.

## License

[GPL-3.0-or-later](LICENSE)

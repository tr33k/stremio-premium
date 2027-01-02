<div align="center">

<img src="./images/icon.png" width="96" alt="">

# Stremio Premium

An unofficial Stremio desktop app with a better player, downloads and rooms to watch together.<br>
Windows, macOS and Linux.

[![Release](https://img.shields.io/github/v/release/tr33k/stremio-premium?style=flat-square&color=7B5BF5&cacheSeconds=3600)](https://github.com/tr33k/stremio-premium/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/tr33k/stremio-premium/total?style=flat-square&color=7B5BF5&cacheSeconds=3600)](https://github.com/tr33k/stremio-premium/releases)
[![License](https://img.shields.io/badge/license-MIT-7B5BF5?style=flat-square)](LICENSE.md)

[Features](#features) · [Install](#install) · [Settings and shortcuts](#settings-and-shortcuts) · [How skipping works](#how-skipping-works) · [Privacy](#privacy) · [Build](#build-from-source)

</div>

![A paused film in the player, with its title, quality, audio and subtitles on the left and the clock at the top](./images/screenshots/player.jpg)

Stremio Premium is a fork of [Stremio Enhanced](https://github.com/REVENGE977/stremio-enhanced). You sign in with your normal Stremio account, and your library and add-ons work as usual. You don't need to install Stremio Service, because the app runs the streaming server itself.

> [!NOTE]
> This project is not affiliated with or endorsed by Stremio or Smart Code OOD. "Stremio" is a trademark of its owner. The app doesn't host or provide any content, and it doesn't unlock Stremio's paid features.

## Features

| Feature | What it does |
| --- | --- |
| [Player info](#player-info) | Quality, audio, subtitles, download speed and end time |
| [Skip buttons](#skip-intro-recap-and-credits) | Skip intros, recaps and credits with a click, or intros and recaps automatically |
| [Search](#search) | Suggestions with posters while you type |
| [Stream list](#stream-list) | Streams as cards, with filters and sorting |
| [Downloads](#downloads) | Save videos, pause and continue, and watch offline |
| [Watch Together](#watch-together) | Rooms with synced playback, live chat and voice chat |
| [Subtitle styles](#subtitle-styles) | Four looks for add-on subtitles |
| [Night mode](#night-mode) | Evens out loud and quiet parts |
| [Clear Cache](#clear-cache) | Frees the disk space used by watched streams |

### Player info

The picture at the top of this page shows the player when you pause.

- Resolution, codec, frame rate, HDR format and audio format are read from the video that's playing, not from the release name.
- The top bar shows peers, download speed, the clock and the time the video ends.
- When a title starts, its age rating and content warnings appear for a moment. They come from IMDb and Wikidata, or Kitsu for anime.
- Pausing shows the title logo, the audio and subtitle tracks, the file size and the source. Subtitles move up while this is on screen, so the two don't overlap.

### Skip intro, recap and credits

Click the button to skip, or × to keep watching. The parts you can skip are also marked on the seek bar. A setting skips intros and recaps automatically; credits always wait for your click.

![The Skip credits button above the seek bar, with the credits marked on it](./images/screenshots/skip-credits.jpg)

The times come from the file's chapters and from free databases that viewers fill in. [How skipping works](#how-skipping-works) explains how they are chosen and when they can be wrong.

### Search

Suggestions show the poster, year and IMDb rating, and open the title directly. Small typos are fine. Popular titles come from Stremio's own list and show up at once. New and little-known ones come from Cinemeta a moment later. Enter searches all your add-ons, as before.

### Stream list

Each stream is a card with the quality and HDR format on top, and the size, codec, audio, seeders and languages below. The last used and downloaded streams are at the top of the list.

![The page of a film, with its streams as cards on the right and the quality filter above them](./images/screenshots/stream-list.jpg)

- Pick a quality above the list. The button next to it filters by size, HDR and codec, and sorts by seeders or size.
- The filters go by what the add-on wrote about each stream. One that doesn't mention its size or codec is hidden when you filter by that.
- To get Stremio's own list back, turn off **Stream Cards** in the settings.

### Downloads

The button next to play saves a stream to your computer. The Downloads page in the sidebar lists everything you saved, and your downloads are also on the home page, below Continue Watching.

![The Downloads page, with one film downloading and three finished ones below it](./images/screenshots/downloads.jpg)

- Pause and continue whenever you like. Unfinished downloads continue the next time you start the app.
- Play a video from this page, even while it's still downloading.
- When you play a stream you downloaded, the saved file is used.
- Episodes of a series are grouped. Search the list, show only movies or series, and sort by name, size or date.
- Select several videos with Ctrl, Shift or Ctrl + A, then move or delete them together.
- Right-click a video to rename it, move it to another folder or drive, or open it in another player.
- Choose the download folder at the top of the page, and see how much space your downloads take up.

Live streams and YouTube videos can't be downloaded.

### Watch Together

Click the people icon in the top bar, create a room and send the code to your friends. When the host opens a movie or episode, it opens for everyone, and play, pause, skipping and speed stay in step.

![A film playing next to the Watch Together panel, with three people in the room and one of them talking](./images/screenshots/watch-together.jpg)

**Staying in sync**

- If someone is still loading, the others wait.
- If you pause or skip on your own, only your video changes. **Catch up to host** brings you back.
- Only the host chooses what everyone watches.
- When the host closes the video to look for something else, the others wait.
- The host can make others co-hosts, mute people, or let everyone control the video.
- **Transfer room** in the room options makes someone else the host.
- A 3-2-1 start begins the video for everyone at once.

**Live chat**

- The chat button at the bottom of the panel opens it next to the video. New messages come in at the bottom.
- The host's and co-hosts' names are highlighted.
- A dot on the people icon shows that there are new messages.
- Messages are encrypted and aren't saved. People who join later don't see what was written before.

**Voice chat**

- The mic button is next to the people icon, and the panel shows who's talking.
- Voices and the video have their own volume, and the video gets quieter while someone talks.
- Use headphones, or the others may hear your video.
- Voice doesn't work on every network, because there's no server to help when two people can't reach each other directly. Chat and sync still work then, through the relays.

**What everyone needs**

- Everyone needs this app and their own add-ons.
- If the same file isn't in your add-ons, the closest one opens, and you can still pick another.
- If someone has a different cut, the panel shows how much longer or shorter it is, and you can shift your video to match.

There's no account and no server of ours. [Privacy](#privacy) explains what is sent and who can see it.

### Subtitle styles

Add-on subtitles have four styles, at the bottom right of the subtitle menu: Default, Classic, Yellow and Boxed.

![The subtitle menu in the player, with the languages, the delay, size and position, and the four styles](./images/screenshots/subtitle-styles.jpg)

Default looks like embedded subtitles and follows the color, outline, size and position from Stremio's settings. Embedded subtitles only follow those settings, and picture-based ones (PGS) can't be restyled at all.

### Night mode

A switch in the audio menu that makes loud parts quieter and quiet parts louder. The audio delay is in the same menu.

![The audio menu in the player, with the track, the delay and night mode turned on](./images/screenshots/night-mode.jpg)

### Clear Cache

Torrents you stream are saved on your disk while you watch. **Clear Cache** in the Player settings shows how much space they take up and deletes them. Your library, watch progress and downloads are kept.

### From Stremio Enhanced

- mpv as the built-in player
- Upscaling shaders (Anime4K, FSRCNNX, ArtCNN, FidelityFX CAS) and frame interpolation
- Seek bar thumbnails and a stats overlay
- Themes, plugins and a marketplace for both
- Gamepad support and Discord Rich Presence

## Install

Download version 1.1.0 for your platform, or browse every file on the [release page](https://github.com/tr33k/stremio-premium/releases/latest).

| Platform | Download |
| --- | --- |
| **Windows** (x64) | [Installer](https://github.com/tr33k/stremio-premium/releases/download/v1.1.0/Stremio-Premium-1.1.0-win-x64-Setup.exe) · [Portable](https://github.com/tr33k/stremio-premium/releases/download/v1.1.0/Stremio-Premium-1.1.0-win-x64-Portable.exe) |
| **Windows** (ARM64) | [Installer](https://github.com/tr33k/stremio-premium/releases/download/v1.1.0/Stremio-Premium-1.1.0-win-arm64-Setup.exe) · [Portable](https://github.com/tr33k/stremio-premium/releases/download/v1.1.0/Stremio-Premium-1.1.0-win-arm64-Portable.exe) |
| **macOS** (Apple Silicon) | [Installer](https://github.com/tr33k/stremio-premium/releases/download/v1.1.0/Stremio-Premium-1.1.0-mac-arm64-Installer.pkg) · [Disk image](https://github.com/tr33k/stremio-premium/releases/download/v1.1.0/Stremio-Premium-1.1.0-mac-arm64.dmg) |
| **macOS** (Intel) | [Installer](https://github.com/tr33k/stremio-premium/releases/download/v1.1.0/Stremio-Premium-1.1.0-mac-x64-Installer.pkg) · [Disk image](https://github.com/tr33k/stremio-premium/releases/download/v1.1.0/Stremio-Premium-1.1.0-mac-x64.dmg) |
| **Linux** (x64) | [.deb](https://github.com/tr33k/stremio-premium/releases/download/v1.1.0/Stremio-Premium-1.1.0-linux-amd64.deb) · [AppImage](https://github.com/tr33k/stremio-premium/releases/download/v1.1.0/Stremio-Premium-1.1.0-linux-x86_64.AppImage) · [.tar.gz](https://github.com/tr33k/stremio-premium/releases/download/v1.1.0/Stremio-Premium-1.1.0-linux-x64.tar.gz) |
| **Linux** (ARM64) | [.deb](https://github.com/tr33k/stremio-premium/releases/download/v1.1.0/Stremio-Premium-1.1.0-linux-arm64.deb) · [AppImage](https://github.com/tr33k/stremio-premium/releases/download/v1.1.0/Stremio-Premium-1.1.0-linux-arm64.AppImage) · [.tar.gz](https://github.com/tr33k/stremio-premium/releases/download/v1.1.0/Stremio-Premium-1.1.0-linux-arm64.tar.gz) |

On Windows and macOS, take the installer. The portable version runs without installing. On Linux, use the .deb on Ubuntu and Debian and the AppImage on anything else. You need at least Ubuntu 24.04, Debian 13 or Fedora 39.

The app isn't code-signed, so Windows and macOS may warn you the first time. On Windows, click More info > Run anyway. On macOS, allow it under System Settings > Privacy & Security. Only do this for files from the release page above.

On first launch the app downloads the streaming server, and FFmpeg if you don't have it, so you need to be online.

### Updating

Update from the app's settings, or install the new version over the old one. You stay signed in and keep your settings. If you use the portable version, the .deb or the .tar.gz, download the new file from the release page instead.

### Uninstalling

On Windows, uninstalling also removes your sign-in and everything else the app stored. On macOS and Linux, delete the data folder yourself:

- macOS: `~/Library/Application Support/stremio-premium`
- Linux: `~/.config/stremio-premium`

## Settings and shortcuts

The app has its own group in Stremio's settings, called **Stremio Premium**. The skip buttons, player info, age ratings and stream cards can be turned off there, under **Player**.

![The Player page in the Stremio Premium group of the settings](./images/screenshots/settings.jpg)

These shortcuts work in the built-in player, on top of Stremio's own:

| Shortcut | Action |
| --- | --- |
| <kbd>Alt</kbd> + <kbd>←</kbd> / <kbd>→</kbd> | Previous or next chapter |
| <kbd>Shift</kbd> + <kbd>A</kbd> | Change the aspect ratio |
| <kbd>M</kbd> | In a Watch Together room: microphone on or off |
| <kbd>Shift</kbd> + <kbd>M</kbd> | In a Watch Together room: mute the video, like <kbd>M</kbd> does outside of one |
| <kbd>I</kbd> | Show or hide the stats overlay |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>U</kbd> | Open the shader menu |

## How skipping works

If the file has chapters with names like "Opening" or "Credits", the app uses those. They're exact for your copy.

It also asks [IntroDB](https://introdb.app), [TheIntroDB](https://theintrodb.org) and [SkipDB](https://skipdb.tv), for everything the chapters don't name. If none of them know the episode and it's an anime, it asks [AniSkip](https://github.com/aniskip) too. They get the title's ID, the season and episode, and the length of the video. Nothing about your account is sent.

All of these databases have some wrong entries, so the app compares them:

1. Impossible times are dropped, like an intro in the second half of the episode. So are studio logos.
2. Times made for a much longer or shorter cut count less.
3. The time most databases agree on is used.
4. If there are chapters near that time, or two chapters as far apart as the intro is long, the app moves the time to them. Those chapters don't need names.
5. If the databases disagree and the chapters don't help, there is no intro or recap button.

The video itself is never scanned, so this doesn't slow down playback.

It doesn't work, or not well, when:

- Nobody has added the episode yet. This is common with new and little-known shows.
- Only one database has the episode and its time is wrong. There's nothing to compare it with.
- The file has no chapters. The times can then be off by a few seconds.
- You have another cut than the one that was timed, and the file has no chapters.
- Stremio doesn't know what the video is, for example your own files. Named chapters still work.

You can add missing times or correct wrong ones on [IntroDB](https://introdb.app) and [TheIntroDB](https://theintrodb.org).

## Privacy

There's no account and no server for this app. Besides Stremio and your add-ons, it contacts these services:

| Used for | Service | What it gets |
| --- | --- | --- |
| Skip times | IntroDB, TheIntroDB and SkipDB, and AniSkip for anime | The title's ID, the season and episode, and the length of the video |
| Age ratings | Tiffara (for IMDb's ratings), Wikidata, and Kitsu for anime | The title's ID |
| Search suggestions | Cinemeta, Stremio's own catalog | What you type in the search field |
| Matching anime IDs | ani.zip and arm.haglund.dev | The title's ID |
| Watch Together | Public Nostr relays | Messages encrypted with the room code |
| Direct connections in Watch Together | A Cloudflare server that helps people find each other | Nothing besides your IP address |
| Updates, marketplace and shaders | GitHub | Nothing besides your IP address |

Like every website you open, these services can see your IP address. Nothing about your Stremio account is sent to them. FFmpeg is downloaded once if you don't have it. Themes and plugins you install can contact other services.

In Watch Together:

- The relays can't see what you watch.
- Stream links are never sent.
- People in a room are connected directly, for voice and faster messages, so they can see each other's IP address. Only join rooms of people you trust.

## Build from source

Requires Node.js 20+.

```bash
git clone https://github.com/tr33k/stremio-premium.git
cd stremio-premium
npm install
npm run dev
```

Package installers with `npm run build:win`, `build:mac:arm64`, `build:mac:x64` or `build:linux:x64`. Tagging a release (`v*`) builds and publishes every platform through GitHub Actions.

## Contributing

Issues and pull requests are welcome. You can [report a bug](https://github.com/tr33k/stremio-premium/issues/new?template=bug_report.md) or [request a feature](https://github.com/tr33k/stremio-premium/issues/new?template=feature_request.md), and the [contributing guide](.github/CONTRIBUTING.md) explains how to send changes. Please report security problems as described in the [security policy](.github/SECURITY.md).

## Credits

Built on [Stremio Enhanced](https://github.com/REVENGE977/stremio-enhanced), created by [@REVENGE977](https://github.com/REVENGE977). Changes in this fork by [@tr33k](https://github.com/tr33k).

Powered by [Stremio Web](https://github.com/Stremio/stremio-web), [mpv](https://mpv.io) and [Electron](https://www.electronjs.org).

Skip times by [IntroDB](https://introdb.app), [TheIntroDB](https://theintrodb.org), [AniSkip](https://github.com/aniskip) and [SkipDB](https://skipdb.tv), whose data is available under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/).

The screenshots show [Sintel](https://durian.blender.org) and other open movies, © Blender Foundation, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).

## License

[MIT](LICENSE.md)

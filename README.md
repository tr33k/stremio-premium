<div align="center">

<img src="./images/icon.png" width="96" alt="">

# Stremio Premium

An unofficial Stremio desktop app with a better player.<br>
Windows, macOS and Linux.

[![Release](https://img.shields.io/github/v/release/tr33k/stremio-premium?style=flat-square&color=7B5BF5&cacheSeconds=3600)](https://github.com/tr33k/stremio-premium/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/tr33k/stremio-premium/total?style=flat-square&color=7B5BF5&cacheSeconds=3600)](https://github.com/tr33k/stremio-premium/releases)
[![License](https://img.shields.io/badge/license-MIT-7B5BF5?style=flat-square)](LICENSE.md)

[Install](#install) · [How skipping works](#how-skipping-works) · [Report a bug](https://github.com/tr33k/stremio-premium/issues/new?template=bug_report.md) · [Request a feature](https://github.com/tr33k/stremio-premium/issues/new?template=feature_request.md)

</div>

![Paused player with the title logo, quality, audio and subtitle info, download speed and end time](./images/screenshots/pause-screen.jpg)

This is a fork of [Stremio Enhanced](https://github.com/REVENGE977/stremio-enhanced). You sign in with your normal Stremio account, and your library and add-ons work as usual. You don't need to install Stremio Service, the app runs the streaming server itself.

Not affiliated with or endorsed by Stremio or Smart Code OOD. "Stremio" is a trademark of its owner. The app doesn't host or provide any content, and it doesn't unlock Stremio's paid features.

## Features

### Skip intro, recap and credits

Click the button to skip, or × to keep watching. There's a setting to skip intros and recaps automatically. The times come from the file's chapters and from free databases that viewers fill in, [more on that below](#how-skipping-works).

![Skip credits button in the player, with the credits marked on the seek bar](./images/screenshots/skip-button.jpg)

### Stream list

Streams are shown as cards, with quality and HDR on top and size, codec, audio, seeders and languages below. You can switch back to the normal look in Settings > Player.

Pick a quality above the list. The button next to it has the filters for size, HDR and codec, and sorts by seeders or size. The filters go by what the add-on wrote about each stream, so one that does not mention its size or codec is hidden when you filter by that.

### Downloads

The button next to play saves the video to your computer. Press it again to pause or continue, or to show the file when it is done. The x next to it stops the download, and the bin deletes a finished one. Unfinished downloads continue the next time you start the app. When you play a downloaded stream, the saved file is used. Everything you download is on the home page, below Continue Watching. You can pause, continue and delete it there too. Downloads in the sidebar lists it all with speed, time left and size, and has the download folder. You can play a video from there, even while it is still downloading. You can search and sort the list, and select several videos to delete them together. Live streams and YouTube videos cannot be downloaded.

### Player info

- Resolution, codec, frame rate, HDR format and audio format. This is read from the video that's playing, not from the release name.
- Peers, download speed, clock and the time the video ends.
- Age rating and content warnings when a title starts. They come from IMDb and Wikidata, or Kitsu for anime.
- Title logo, tracks and source when you pause.

### Subtitle styles

Add-on subtitles can be shown in four styles. Default looks like embedded subtitles and follows the color, outline, size and position from Stremio's settings. Embedded subtitles only follow those settings, and picture-based ones (PGS) can't be restyled at all.

<img src="./images/screenshots/subtitle-styles.jpg" width="640" alt="Subtitles menu with the Default, Classic, Yellow and Boxed styles">

### Night mode

A switch in the audio menu that makes loud parts quieter and quiet parts louder. The audio delay is in the same menu.

<img src="./images/screenshots/night-mode.jpg" width="640" alt="Audio menu with the delay and night mode">

### Clear Cache

Torrents you stream are saved on your disk while you watch. Under Settings > Player you can see how much space they take up and delete them. Your library, watch progress and downloads are kept.

<img src="./images/screenshots/clear-cache.jpg" width="640" alt="Clear Cache setting with 2.4 GB saved">

### From Stremio Enhanced

- mpv as the built-in player
- Upscaling shaders (Anime4K, FSRCNNX, ArtCNN, FidelityFX CAS) and frame interpolation
- Seek bar thumbnails and a stats overlay
- Themes, plugins and a marketplace for both
- Gamepad support and Discord Rich Presence

## Install

Download version 1.0.2 for your platform, or browse every file on the [release page](https://github.com/tr33k/stremio-premium/releases/latest).

| Platform | Download |
| --- | --- |
| **Windows** (x64) | [Installer](https://github.com/tr33k/stremio-premium/releases/download/v1.0.2/Stremio-Premium-1.0.2-win-x64-Setup.exe) · [Portable](https://github.com/tr33k/stremio-premium/releases/download/v1.0.2/Stremio-Premium-1.0.2-win-x64-Portable.exe) |
| **Windows** (ARM64) | [Installer](https://github.com/tr33k/stremio-premium/releases/download/v1.0.2/Stremio-Premium-1.0.2-win-arm64-Setup.exe) · [Portable](https://github.com/tr33k/stremio-premium/releases/download/v1.0.2/Stremio-Premium-1.0.2-win-arm64-Portable.exe) |
| **macOS** (Apple Silicon) | [Installer](https://github.com/tr33k/stremio-premium/releases/download/v1.0.2/Stremio-Premium-1.0.2-mac-arm64-Installer.pkg) · [Disk image](https://github.com/tr33k/stremio-premium/releases/download/v1.0.2/Stremio-Premium-1.0.2-mac-arm64.dmg) |
| **macOS** (Intel) | [Installer](https://github.com/tr33k/stremio-premium/releases/download/v1.0.2/Stremio-Premium-1.0.2-mac-x64-Installer.pkg) · [Disk image](https://github.com/tr33k/stremio-premium/releases/download/v1.0.2/Stremio-Premium-1.0.2-mac-x64.dmg) |
| **Linux** (x64) | [.deb](https://github.com/tr33k/stremio-premium/releases/download/v1.0.2/Stremio-Premium-1.0.2-linux-amd64.deb) · [AppImage](https://github.com/tr33k/stremio-premium/releases/download/v1.0.2/Stremio-Premium-1.0.2-linux-x86_64.AppImage) · [.tar.gz](https://github.com/tr33k/stremio-premium/releases/download/v1.0.2/Stremio-Premium-1.0.2-linux-x64.tar.gz) |
| **Linux** (ARM64) | [.deb](https://github.com/tr33k/stremio-premium/releases/download/v1.0.2/Stremio-Premium-1.0.2-linux-arm64.deb) · [AppImage](https://github.com/tr33k/stremio-premium/releases/download/v1.0.2/Stremio-Premium-1.0.2-linux-arm64.AppImage) · [.tar.gz](https://github.com/tr33k/stremio-premium/releases/download/v1.0.2/Stremio-Premium-1.0.2-linux-arm64.tar.gz) |

On Windows and macOS, take the installer. The portable version runs without installing. On Linux, use the .deb on Ubuntu and Debian and the AppImage on anything else. You need at least Ubuntu 24.04, Debian 13 or Fedora 39.

The app isn't code-signed, so Windows and macOS may warn you the first time. On Windows, click More info > Run anyway. On macOS, allow it under System Settings > Privacy & Security. Only do this for files from the release page above.

On first launch the app downloads the streaming server, and FFmpeg if you don't have it, so you need to be online.

### Updating

Update from the app's settings, or install the new version over the old one. You stay signed in and keep your settings. If you use the portable version, the .deb or the .tar.gz, download the new file from the release page instead.

### Uninstalling

On Windows, uninstalling also removes your sign-in and everything else the app stored. On macOS and Linux, delete the data folder yourself:

- macOS: `~/Library/Application Support/stremio-premium`
- Linux: `~/.config/stremio-premium`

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

## Build

Requires Node.js 20+.

```bash
git clone https://github.com/tr33k/stremio-premium.git
cd stremio-premium
npm install
npm run dev
```

Package installers with `npm run build:win`, `build:mac:arm64`, `build:mac:x64` or `build:linux:x64`. Tagging a release (`v*`) builds and publishes every platform through GitHub Actions.

## Contributing

Issues and pull requests are welcome, see the [contributing guide](.github/CONTRIBUTING.md). Please report security problems as described in the [security policy](.github/SECURITY.md).

## Credits

Built on [Stremio Enhanced](https://github.com/REVENGE977/stremio-enhanced), created by [@REVENGE977](https://github.com/REVENGE977). Changes in this fork by [@tr33k](https://github.com/tr33k).

Powered by [Stremio Web](https://github.com/Stremio/stremio-web), [mpv](https://mpv.io) and [Electron](https://www.electronjs.org).

Skip times by [IntroDB](https://introdb.app), [TheIntroDB](https://theintrodb.org), [AniSkip](https://github.com/aniskip) and [SkipDB](https://skipdb.tv), whose data is available under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/).

Screenshots show [Sintel](https://durian.blender.org), © Blender Foundation, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).

## License

[MIT](LICENSE.md)

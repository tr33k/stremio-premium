<div align="center">

<img src="./images/icon.png" width="96" alt="Stremio Premium">

# Stremio Premium

The Stremio desktop client, rebuilt for people who care about playback.

[![Release](https://img.shields.io/github/v/release/tr33k/stremio-premium?style=flat-square&color=7B5BF5&cacheSeconds=3600)](https://github.com/tr33k/stremio-premium/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/tr33k/stremio-premium/total?style=flat-square&color=7B5BF5&cacheSeconds=3600)](https://github.com/tr33k/stremio-premium/releases)
[![License](https://img.shields.io/badge/license-MIT-7B5BF5?style=flat-square)](LICENSE.md)
[![Platforms](https://img.shields.io/badge/windows%20·%20macos%20·%20linux-7B5BF5?style=flat-square)](https://github.com/tr33k/stremio-premium/releases/latest)

[Download](https://github.com/tr33k/stremio-premium/releases/latest) · [Report a bug](https://github.com/tr33k/stremio-premium/issues/new?template=bug_report.md) · [Request a feature](https://github.com/tr33k/stremio-premium/issues/new?template=feature_request.md)

</div>

> [!IMPORTANT]
> **Stremio Premium is an unofficial, community-built client.** It is not affiliated with, endorsed by or sponsored by Stremio or Smart Code OOD. "Stremio" is a trademark of its respective owner. This project does not host, provide or distribute any content.

## What it adds

Everything Stremio already does works as usual.

### New in this fork

**Skip intro, recap and credits.** Timings come from the file's own chapters, [TheIntroDB](https://theintrodb.org) and, for anime, [AniSkip](https://aniskip.com), then get lined up with the chapters in your copy of the episode. Skip with one click or automatically, or close the prompt with × to keep watching. The button fills up as the intro plays.

**Media info from the video itself.** Resolution, codec, bit depth, frame rate, HDR10 / HDR10+ / Dolby Vision and audio, including Atmos, DTS-HD MA and DTS:X, come from what mpv is decoding. A wrong release name doesn't show wrong info.

```
4K  HEVC 10-bit 23.976 fps DV HDR10+   English DD+ Atmos 5.1   English add-on
```

**Pause screen.** Pausing shows the title logo, media info, audio and subtitle tracks, year, genre and source.

**Live stream stats.** Peers, download speed, downloaded amount, clock and end time sit in the player bar and follow the player controls.

**Subtitle styles.** Classic, Yellow or Boxed, picked in the player's subtitles menu. For add-on subtitles only, embedded ones keep their own look.

**Night mode.** A switch in the audio menu that evens out loud and quiet parts, for watching at low volume.

**Maturity ratings.** Age rating and content descriptors appear as a title starts, sourced from IMDb parental guidance and Wikidata, and for anime from Kitsu when IMDb has nothing.

**No Stremio Service needed.** The streaming server and ffmpeg are downloaded and run by the app itself.

### From Stremio Enhanced

These come from [Stremio Enhanced](https://github.com/REVENGE977/stremio-enhanced) by REVENGE977:

- Embedded mpv player in place of the browser player
- Upscaling shaders (Anime4K, FSRCNNX, ArtCNN, FidelityFX CAS) and frame interpolation
- Seek bar thumbnails and a stats overlay
- Themes, plugins and an in-app marketplace
- Gamepad navigation and Discord Rich Presence

## Screenshots

<table>
  <tr>
    <td colspan="2"><img src="./images/screenshots/skip-intro.png" alt="Player with the skip intro button, maturity rating, stream stats and media info"></td>
  </tr>
  <tr>
    <td colspan="2" align="center">Skip intro, maturity rating, stream stats and media info</td>
  </tr>
  <tr>
    <td colspan="2"><img src="./images/screenshots/pause-screen.png" alt="Pause screen with title logo, media info and tracks"></td>
  </tr>
  <tr>
    <td colspan="2" align="center">Pause screen</td>
  </tr>
  <tr>
    <td width="50%"><img src="./images/screenshots/subtitle-styles.png" alt="Subtitles menu with Classic, Yellow and Boxed styles"></td>
    <td width="50%"><img src="./images/screenshots/night-mode.png" alt="Audio menu with the night mode switch"></td>
  </tr>
  <tr>
    <td align="center">Subtitle styles</td>
    <td align="center">Night mode</td>
  </tr>
</table>

## Install

Download version 1.0.1 for your platform, or browse every file on the [release page](https://github.com/tr33k/stremio-premium/releases/latest).

| Platform | Download |
| --- | --- |
| **Windows** (x64) | [Installer](https://github.com/tr33k/stremio-premium/releases/download/v1.0.1/Stremio-Premium-1.0.1-win-x64-Setup.exe) · [Portable](https://github.com/tr33k/stremio-premium/releases/download/v1.0.1/Stremio-Premium-1.0.1-win-x64-Portable.exe) |
| **Windows** (ARM64) | [Installer](https://github.com/tr33k/stremio-premium/releases/download/v1.0.1/Stremio-Premium-1.0.1-win-arm64-Setup.exe) · [Portable](https://github.com/tr33k/stremio-premium/releases/download/v1.0.1/Stremio-Premium-1.0.1-win-arm64-Portable.exe) |
| **macOS** (Apple Silicon) | [Installer](https://github.com/tr33k/stremio-premium/releases/download/v1.0.1/Stremio-Premium-1.0.1-mac-arm64-Installer.pkg) · [Disk image](https://github.com/tr33k/stremio-premium/releases/download/v1.0.1/Stremio-Premium-1.0.1-mac-arm64.dmg) |
| **macOS** (Intel) | [Installer](https://github.com/tr33k/stremio-premium/releases/download/v1.0.1/Stremio-Premium-1.0.1-mac-x64-Installer.pkg) · [Disk image](https://github.com/tr33k/stremio-premium/releases/download/v1.0.1/Stremio-Premium-1.0.1-mac-x64.dmg) |
| **Linux** (x64) | [.deb](https://github.com/tr33k/stremio-premium/releases/download/v1.0.1/Stremio-Premium-1.0.1-linux-amd64.deb) · [AppImage](https://github.com/tr33k/stremio-premium/releases/download/v1.0.1/Stremio-Premium-1.0.1-linux-x86_64.AppImage) · [.tar.gz](https://github.com/tr33k/stremio-premium/releases/download/v1.0.1/Stremio-Premium-1.0.1-linux-x64.tar.gz) |
| **Linux** (ARM64) | [.deb](https://github.com/tr33k/stremio-premium/releases/download/v1.0.1/Stremio-Premium-1.0.1-linux-arm64.deb) · [AppImage](https://github.com/tr33k/stremio-premium/releases/download/v1.0.1/Stremio-Premium-1.0.1-linux-arm64.AppImage) · [.tar.gz](https://github.com/tr33k/stremio-premium/releases/download/v1.0.1/Stremio-Premium-1.0.1-linux-arm64.tar.gz) |

The streaming server is set up automatically on first launch, using FFmpeg if it's already installed. Uninstalling removes everything the app stored, including your sign-in.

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

Issues and pull requests are welcome. Start with the [contributing guide](.github/CONTRIBUTING.md); report vulnerabilities through the [security policy](.github/SECURITY.md).

## Credits

Built on [Stremio Enhanced](https://github.com/REVENGE977/stremio-enhanced), created by [@REVENGE977](https://github.com/REVENGE977). Additional enhancements by [@tr33k](https://github.com/tr33k).

Powered by [Stremio Web](https://github.com/Stremio/stremio-web), [mpv](https://mpv.io) and [Electron](https://www.electronjs.org).

## License

[MIT](LICENSE.md). Unofficial project, not affiliated with Stremio.

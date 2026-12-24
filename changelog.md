# Changelog

## Unreleased

- Lighter player: fixed the subtitles menu redrawing its size buttons about 60 times a second while open, and cut most of the repeated page searches during playback.
- Peers and speed are checked every 5 seconds while the player controls are hidden, still every second when you can see them.
- Linux .deb: installs the ALSA sound library it needs.

## 1.0.0

The first release of Stremio Premium. Everything Stremio does, plus:

**New in this fork**

- **Skip intro, recap and credits.** Timings from the file's chapters, TheIntroDB and AniSkip, lined up with the cuts in your copy of the episode. One click, or fully automatic.
- **Media info from the file.** Resolution, codec, HDR10 / HDR10+ / Dolby Vision, Atmos and channel layout, read straight from the video.
- **Pause screen** with the title logo, media info, audio and subtitle tracks, year and genre.
- **Live stream stats** in the player bar: peers, speed, clock and when the episode ends.
- **Maturity ratings** as a title starts, for movies, shows and anime.
- **No Stremio Service needed.** The streaming server and ffmpeg are set up by the app.

**From [Stremio Enhanced](https://github.com/REVENGE977/stremio-enhanced) by [REVENGE977](https://github.com/REVENGE977)**

- Embedded mpv with upscaling shaders (Anime4K, FSRCNNX, ArtCNN, FidelityFX CAS) and frame interpolation
- Seek bar thumbnails and a stats overlay
- Themes, plugins and a marketplace, gamepad navigation and Discord Rich Presence

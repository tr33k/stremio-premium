# Changelog

## Unreleased

- Fixed the video and subtitles loading again, up to three times, when you started watching within a few seconds of opening the app.
- Skip intro is much lighter: it no longer runs ffmpeg to check the video while you watch.
- Online intro times that are a few seconds off now line up with your file's chapters, even unnamed ones.

## 1.0.1

Lighter, faster, and a player that looks like it belongs in Stremio.

**New**

- **Subtitle styles.** Classic, Yellow or Boxed in the subtitles menu, for add-on subtitles only. Embedded ones keep their own look.
- **Night mode.** A switch in the audio menu that evens out loud and quiet parts.
- **Downloaded amount** in the top bar, next to the peers and speed.
- **More media info.** Bit depth, frame rate, DTS-HD MA, DTS:X and add-on subtitles. It comes from what mpv is decoding, so a wrong release name no longer shows wrong info.

**Better**

- Age rating, stats and skip button restyled to match Stremio's own controls. The skip button fills up as the intro plays.
- Skip button shows up about 7 seconds sooner on files without chapters, and right away after seeking into an intro.
- Add-on subtitles load faster, and a stuck download no longer holds them up.
- Lighter player, faster start and a much smaller install.
- Closing the window now quits the app by default. "Close to system tray" is still in the settings, and a saved choice is kept.

**Fixed**

- The subtitles menu kept redrawing its size buttons while open.
- Add-on subtitles started before the video did.
- Skipping could jump to the end of the video, or past a long first chapter called "Opening".
- The skip button covered open menus and flashed back after a skip.
- Slow or failed skip lookups blocked the next episode.
- The title and age rating ran into the peers and clock.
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

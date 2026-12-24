# Changelog

## Unreleased

- Lighter player: fixed the subtitles menu redrawing its size buttons about 60 times a second while open, and cut most of the repeated page searches during playback.
- Peers, speed and media info are no longer checked while the player controls are hidden. The file's details are read when it starts instead of over and over.
- Age rating, peers/clock and skip button restyled to match Stremio's own player controls. The skip button fills up as the intro plays.
- Media info comes from what mpv is decoding, including Atmos, DTS-HD MA, DTS:X, HDR10+ and Dolby Vision, so a wrong release name no longer shows wrong info. Adds bit depth and frame rate.
- Add-on subtitles (OpenSubtitles etc.) now show in the media row too.
- Player: subtitle style (Classic, Yellow, Boxed) for add-on subtitles in the subtitles menu, it doesn't change embedded ones, night mode in the audio menu.
- Add-on subtitles no longer start before the video does.
- Add-on subtitles load faster, and a stuck download no longer holds them up for 10 seconds or more.
- Closing the window now quits the app by default. "Close to system tray" is still in the settings, and a saved choice is kept.
- Top bar: the title and age notice no longer run into the peers and clock.
- Top bar: shows how much of the file is downloaded, next to the peers and speed.
- Skip button shows up about 7 seconds sooner on files without chapters.
- Skip button shows up right away after seeking into an intro.
- Skip data: slow or failed lookups time out and get retried, and no longer block the next episode.
- Skip button: stays out of the way of open menus, doesn't flash back after a skip, and gives the keyboard back to the player.
- Skipping can no longer jump to the end of the video because of incomplete skip data, or past a long first chapter called "Opening".
- Much smaller install: the video library was packed twice, and screenshots and debug files were included.
- Faster start: libraries only load when they're needed, and the window no longer waits for the streaming server check.
- Finding ffmpeg no longer freezes the app for a moment at startup and during skip scans.
- Controller support does nothing in the background while no controller is connected.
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

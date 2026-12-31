# Changelog

## Unreleased

- New: redesigned Watch Together panel, with the picture of what you watch on top.
- New: your Stremio profile name and photo are shown in the room. You can type another name before you join.
- New: M turns your microphone on and off while you're in a room, and Shift + M mutes the video.
- New: the host can transfer the room to anyone in it, in the room options.
- Changed: only the host chooses what everyone watches.
- Better: when the host opens another stream of the same movie or episode, everyone changes to it and goes on from the same spot.
- Better: when the host closes the video to look for something else, the others wait instead of watching on alone.
- Fixed: live channels didn't stay in sync. Everyone now lines up on the channel's own time.
- Fixed: friends could stay on the old video when the host opened another one.
- Fixed: a host who left the room or lost the connection came back as a guest. They get their room back now.
- New: the Downloads page works like a file manager. Episodes of a series are grouped, you can sort by name, size or date, and select with Ctrl, Shift and Ctrl + A. Right-click a video to rename it, move it to another folder or drive, or open it in another player.
- New: the Downloads page shows how much space your downloads take up, and a waiting download can go first.
- Changed: the Downloads page follows Stremio's look and your theme.
- Changed: the stream list always opens at the top, with all add-ons and all qualities. Sorting and the other filters are still remembered.
- Fixed: the first time you played a downloaded torrent after starting the app, it was downloaded again in the background.
- Fixed: the stream list opened scrolled down when it had a last used stream.

## 1.1.0

Watch with friends, save videos for offline, and a stream list that's easier to read.

**New**

- **Watch Together.** Create a room from the people icon in the top bar and send the code to your friends. Titles open for everyone, and play, pause, skipping and speed stay in step. When someone is still loading, the others wait. Everyone needs this version and their own add-ons. If yours don't have the same file, the closest one opens.
- **Voice chat** in Watch Together, with a mic button in the player. Voices and the video have their own volume, and the video gets quieter while someone talks. It doesn't work on every network.
- **Downloads.** A button next to play saves a stream, with pause and continue. The Downloads page in the sidebar shows the speed, time left and everything you saved, and has the download folder. You can play a video before it's finished, and a downloaded stream plays from the saved file.
- **Stream cards.** Quality, HDR, size, codec, audio, seeders and languages are easy to read, and the last used and downloaded streams are at the top. You can turn them off in Settings > Player.
- **Filters** above the stream list for quality, size, HDR and codec, and sorting by seeders or size. Your choice is remembered.

**More on Watch Together**

- The host is in control, and can make others co-hosts, mute people or let everyone control the video.
- If you pause or skip on your own, "Catch up to host" brings you back.
- A 3-2-1 start begins the video for everyone at once.
- There's no account. Messages go through public relays, encrypted with the room code, and stream links are never sent.

**Better**

- Your downloads are on the home page, below Continue Watching. Unfinished ones continue the next time you start the app.
- Subtitles move up while the media info is on screen, so the two don't overlap.

**Fixed**

- Player info showed 4K for names like "1080p UHD BluRay" when the file itself couldn't be read.

**Removed**

- "Show the time on the player" in Stremio's player settings. The player already has a clock.

## 1.0.2

More accurate skip buttons, videos that start faster, and a way to clear the cache.

**New**

- **Clear Cache** in Settings > Player shows how much space watched streams take up and deletes them.
- **Default subtitle style** for add-on subtitles. They now look like embedded ones and follow your subtitle settings in Stremio. Classic, Yellow and Boxed are still there.

**Skip buttons**

- Intro times are a lot more accurate. The app now asks IntroDB and SkipDB as well as TheIntroDB, goes with what most of them agree on and lines that up with your file's chapters.
- It tells extended and normal cuts of the same episode apart.
- No button when the databases contradict each other and the chapters don't settle it, instead of one in the middle of a scene.
- No more buttons for studio logos, for opening scenes that a database took for a recap, or for a recap in the very first episode of a show.
- Skip credits stops at a scene in the middle of the credits when there is one.
- Much lighter: it no longer runs ffmpeg to check the video while you watch.
- Fixed wrong intro times on slow streams, buttons missing after going back to the player, and buttons not returning after the connection was gone.

**Better**

- Videos start faster. The sound device and the end of the file are made ready while the video is still loading.
- Linux: the built-in player works without installing extra libraries, and the AppImage no longer needs libfuse2.
- The streaming server's log no longer grows forever.

**Fixed**

- The video and subtitles loaded again, up to three times, when you started watching within a few seconds of opening the app.
- Some torrents started without the add-on's trackers, which left them with fewer peers.
- Videos didn't stream when the check for a new streaming server got stuck.
- A black picture when a new video started right as the last one stopped.
- Words in italics were tiny in add-on subtitles.
- Downloads failed for files with a "%" in their name.
- The window grew a little on every start, and forgot it was maximized when you closed it while minimized.
- Updates got stuck when your Downloads folder was moved or has another name.
- Updating turned "Launch when Windows starts" off.
- Windows ARM64: FFmpeg was downloaded again on every start.
- stremio:// links didn't open the app on macOS, stopped working after closing the portable version, and stayed behind after uninstalling.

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

# blip

a bare bones video editor for game clips. Cut out the good part, see how big the file will be, and share it.

![blip with a clip open](docs/screenshot.png)

## What it does

- **Timeline:** split, trim, join and delete sections, with snapping, as many video and audio tracks as you need, and tabs for several videos at once
- **Recordings:** opens MP4, MOV, MKV and WebM. Recordings with separate game and mic sound can be split into their own tracks
- **Picture:** crop, reframe for tall or square video, color correction and grading, looks, transitions, captions, speed and still frames
- **Sound:** noise reduction, volume, fades, tone, and evening out loud and quiet parts
- **Export:** 360p to 4K as MP4 or WebM, with the file size of each shown first. "Shrink to fit" keeps a video under Discord's limits. MP3 and M4A for sound only

Your recordings are read where they are. They are never changed, copied or uploaded.

## Install on Windows

Download `blip-setup.exe` from the [latest release](https://github.com/rynsockhands/blip/releases/latest) and run it. The app isn't code-signed, so Windows may show "Windows protected your PC". Click **More info**, then **Run anyway**.

After that, blip updates itself. It looks for a new release when it starts and shows a button when there is one. You can also use **Check for updates** in the blip menu, or turn the check off in Settings.

## Releasing a new version

1. Raise the version number:

   | Command | For | Example |
   | --- | --- | --- |
   | `npm run bump patch` | Small changes and fixes | 1.1.0 → 1.1.1 |
   | `npm run bump minor` | Medium changes, new features | 1.1.0 → 1.2.0 |
   | `npm run bump major` | Major stable releases | 1.1.0 → 2.0.0 |

2. Write what changed under the new number in `CHANGELOG.md`. People see this text in blip.
3. Commit and push to `main`.

GitHub then builds the installer, tests it on Windows, adds the tag and publishes the release. Pushes that don't change the version number only test the build.

## Run it from the source

You need [Node.js](https://nodejs.org) 22 or newer.

```
npm install
npm start
```

`npm run dist` builds the installer into `dist/`. Run it on a Windows PC.

## What's where

| Path | What it is |
| --- | --- |
| `src/` | The editor: page, styles and code |
| `src/js/model.js` | The project and every edit that can be made to it |
| `src/js/render.js`, `audio.js` | Drawing and sound, shared by the preview and the export |
| `src/lib/` | [Mediabunny](https://mediabunny.dev) and its encoders, with their licenses |
| `app/` | The Windows app around it (Electron), including the updater |
| `scripts/` | Preparing the app, version numbers and release notes |
| `CHANGELOG.md` | Release notes |

The fonts come from [Fontsource](https://fontsource.org). Their licenses are included with the app.

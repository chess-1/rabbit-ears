<img src="brand/icon.svg" width="96" alt="Rabbit Ears logo">

# Rabbit Ears

Your own live TV channels at home, from a Mac.

**[Add your server](#add-your-server)** · **[What it is](#what-it-is)** · **[Quickstart](#quickstart)** · **[How to use it](#how-to-use-it)** · **[Watch away from home](#watch-away-from-home)**

## Add your server

Have Rabbit Ears running? Put your station on the public list, and people can find it under **Stations** in the guide. New here? Do the [Quickstart](#quickstart) first.

1. In the control room, open **Server settings**, **Away from home**, and turn on **Public access**.
2. On your router, forward the port shown there to your Mac.
3. In **Channel settings**, **Who can watch**, turn on **Public channel** for each channel you want to share. All channels are private until you do.
4. On a phone with Wi-Fi off, open the address shown under Public access. The browser warns you the first time, because your Mac makes its own certificate. You should then see your sign-in page.
5. **[Fill in the form](https://github.com/chess-1/rabbit-ears-stations/issues/new?template=station.yml)** with your station's name, its address with the port, and what is on. You need a free GitHub account.

Each station is checked before it goes on the list. It then shows up within a few minutes.

Being on the list does not let anyone in. People still need an account from you, or they ask for one on your sign-in page and you approve it.

> **Before you send it:** the form is public right away, even if the station is not approved. Anyone can find your home's IP address from what you list, even if you use a web name. It shows roughly where you live.

To change or remove a station, reply on the form you sent in. The list is kept in [rabbit-ears-stations](https://github.com/chess-1/rabbit-ears-stations).

## What it is

Rabbit Ears turns a folder of videos into TV channels. Everyone who tunes in sees the same thing at the same time, with a guide that shows what is on and what comes next.

- Up to ten channels of your own videos or pictures, and a channel of preview clips from the others
- Fades to a UniFi camera and back
- Messages, a sports ticker and your own logo
- Plays in any web browser on your home network
- Can be watched away from home, by people you give an account

Your videos stay on your Mac and stream straight from it. None are uploaded to another server.

Apps for iPhone, iPad, Apple TV and Apple Vision Pro are being tested. They are not in the App Store yet.

## Quickstart

You need a Mac with macOS 13 or newer.

1. Download the app:
   - **[Apple silicon (M1 or newer)](https://github.com/chess-1/rabbit-ears/releases/latest/download/Rabbit-Ears.dmg)**
   - **[Intel](https://github.com/chess-1/rabbit-ears/releases/latest/download/Rabbit-Ears-Intel.dmg)**

   Not sure which? Open the Apple menu, then About This Mac.
2. Open the download and drag **Rabbit Ears** to **Applications**.
3. Open Rabbit Ears from Applications. The first time, your Mac says it can't check the app, because it is not registered with Apple yet. Press **Done**. Then open **System Settings**, **Privacy & Security**, scroll down and press **Open Anyway**.
4. In the control room, open **Server settings**, **Updates and reset**, and press **Check for updates**. The download is not always the newest version, and this brings it up to date. You do not need to download the app again.
5. Drop in some videos. MP4, MOV, MKV, AVI and most others work. Copy-protected ones, such as iTunes purchases, do not.
6. To watch, open the address next to **Watch at**, on Home, on any phone, computer or TV browser on your Wi-Fi.

If the Mac asks about local network access or a folder, allow it. Closing the window leaves your channels on air. Quitting stops them.

Downloads are on the [Releases page](https://github.com/chess-1/rabbit-ears/releases).

<details>
<summary>Start it from Terminal instead</summary>

You need [Homebrew](https://brew.sh).

1. [Download the project](https://github.com/chess-1/rabbit-ears/archive/refs/heads/main.zip). If your Mac does not unzip it by itself, double-click it.
2. In Terminal, install the two things it needs:

   ```
   brew install node ffmpeg
   ```

3. Start it:

   ```
   bash ~/Downloads/rabbit-ears-main/server/start.sh
   ```

4. Open the control room on that Mac: <http://localhost:8081>

Leave Terminal open while you broadcast. Press Control-C to stop.

</details>

## How to use it

Everything is run from the control room, which only opens on the Mac itself.

| To do this | Go to |
|---|---|
| Add a channel, name it, or move it in the guide | The tabs, and **Channel settings** |
| Play videos in a random order | **Random**, above the running order |
| Start shows on the hour or half hour | **Channel settings**, Start times |
| Play commercials between shows | Pick a folder in **Server settings**, then turn them on in **Channel settings** |
| Show pictures instead of videos | **Channel settings**, Basics |
| Add a UniFi camera | **Server settings**, Cameras |
| Lock a channel with a PIN | **Channel settings**, Who can watch |
| Mark a channel as adults only | **Channel settings**, Who can watch. This is a label, so add a PIN to keep children out |
| Use your own name and logo | **Server settings**, General |
| Ask people to sign in at home too | **Server settings**, At home |
| See every channel live at once | **Home**, Console |
| See how many people watch, and which channels they watch most | **Home**, Metrics |
| Watch a few channels at once on the Mac | **Home**, then click each channel |
| Let people outside request an account on the web, but watch only in the app | **Server settings**, Away from home, Web browser |
| Let only the app play your channels | **Server settings**, At home or Away from home, Web browser. Pick Disabled |
| Choose 720p or 1080p | **Server settings**, General |
| Get a new version | **Server settings**, Updates and reset. Your videos and settings stay as they are |

More on each of these is in the [server guide](server/README.md). What is new is in the [changelog](CHANGELOG.md).

## Watch away from home

Public access is off until you turn it on. Steps 1 to 4 of [Add your server](#add-your-server) set it up. You do not have to be on the public list.

- **Accounts:** make one for each person. Choose which channels they see, how long it lasts and how many devices they can use.
- **Requests:** people can ask for an account on your sign-in page. Nothing opens until you approve it. You can turn this off.
- **Security code:** the apps show a code when they are set up away from home. It should match the one under Public access.
- **Someone else's station:** press **Stations** at the top right of the guide, pick one, then sign in or request access there.

Only share videos you have the right to share.

## Staying safe

- The connection from outside is encrypted. On your home network it is not.
- Anyone on your home network can watch the channels you have not locked, unless you ask people to sign in at home too, in Server settings. A PIN is for keeping family and guests out of a channel. It is not strong security.
- To help protect your videos, turn off web viewing, so only the apps work. They go black when someone records or shares the screen. Nothing can stop someone filming a screen with another camera.
- An update is code that runs on your Mac. By default it comes from this project.

## For developers

| Folder | What is in it |
|---|---|
| `server/` | The server, control room and web page |
| `mac/` | The Mac app and the script that builds it |
| `brand/` | The logo and app icon |
| `design/` | Early drawings of the screens |

To publish an update, raise `version` in `server/package.json`, add a section with that number to `CHANGELOG.md`, and push to `main`. Servers that check for updates see it within a day. Installed apps do not need a new download for this. To make a new download, for example after a change in `mac/`, go to Actions, Mac app, and press Run workflow.

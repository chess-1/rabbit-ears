# Rabbit Ears server

Plays up to ten channels of your videos or pictures, fades to a UniFi camera and back, and streams to any web browser on your network, with a guide.

## Start it

New here? The [Quickstart](../README.md#quickstart) has the Mac app and every step. To run it from Terminal instead:

    bash ~/Downloads/rabbit-ears-main/server/start.sh

It needs Node 20+ and ffmpeg (`brew install node ffmpeg`). The control room opens at http://localhost:8081. Keep the Terminal window open while you broadcast. Control-C quits.

If you have the Mac app, the control room is the app window instead. Closing the window leaves the channels on air, and quitting stops them.

- **Videos:** drop them in the control room, or put them in `Movies/Rabbit Ears`. Each added channel has a folder of its own inside that one. MP4, MOV, AVI, WMV, MKV, WebM, FLV, MPG and most other formats work. Copy-protected files (such as iTunes purchases) do not.
- **Guide names:** the pencil beside a video gives it a name and a description. Without a name, the guide shows the file name.
- **Guide order:** drag the tabs, or use Channel settings > Basics.
- **Home:** every channel at a glance, what needs a look, and Screens off. Click a channel to watch it in a floating window. Up to four can be open.
- **Console:** the button on Home opens every channel live in a window of its own that you can move to any monitor, with left and right sound meters, viewers at home and outside, the time left and what is next. It makes no streams: a channel that rests shows a small picture of its video, without the message and scores. Nothing runs once the window is closed.
- **Metrics:** at the bottom of Home. People at home and from outside, and the most watched channels. Someone counts once they have watched a channel for a minute. People are kept as codes, not names or addresses, in `watching.json` on this Mac, for a little over a year.
- **Spatial channels:** only the Vision Pro app shows them. It gets your original files, kept in step with the schedule, so they cost the Mac almost nothing to run.
- **Removing and resetting:** removing a channel moves its videos to the Trash. Reset, in Server settings, deletes the videos in the Rabbit Ears folder for good, with every channel and setting. Picture folders, the website folder and other files are never touched.
- **Channel Previews:** the tab after Home. Turn it on for a channel of random clips from the others. Everything else about it is in its Channel settings. Locked channels are left out unless you tick them. Its sound can come from an internet radio station, found through the free Radio Browser directory. Stations can have ads and talk, and are for use at home.
- **Pictures:** Channel settings > Basics > Pictures, then choose folders. JPG, PNG, WebP, GIF, BMP, TIFF, and HEIC on a Mac. The guide shows one title for the whole channel.
- **Cameras:** Server settings > Cameras, with the RTSPS link from UniFi Protect. Then select it in a channel, wait for its picture, and press Fade to camera.
- **Local website:** Server settings > Local website, then browse to the folder that has your `index.html`. It gets its own address, like `http://192.168.1.42:8090`, and you can change the number. Edits to the files show on the next refresh. Everyone on your network can read what is in that folder (hidden files are left out), so keep only the website in it. It serves plain web files; PHP and databases do not run.
- **Start times:** Channel settings > Start times. When a video ends, viewers see an Up next screen, with a picture from the next video, until the next start time (every 5, 10, 15, 30 or 60 minutes). Short videos mean long gaps, so pick a spacing close to how long yours run.
- **Locks:** Channel settings > Who can watch, with a 4-digit PIN. The guide shows the name and nothing else until a device enters the PIN once. Ask every device again, or change the PIN, to lock everyone back out.
- **Commercials:** Server settings > Commercials, then pick a folder of short videos. Turn them on in a channel's settings. They play during the Up next screen, so they need Line up start times. In a long wait they play again, as often as you pick.
- **18+:** Channel settings > Who can watch > 18+, for channels for adults only. The guide shows 18+ beside the name. It is a label, so use a lock to keep children out.
- **Branding:** Server settings > General, for your own name and logo.
- **Public access:** Server settings > Away from home > Public access lets people with an account watch your public channels from outside. Forward the port it shows to this Mac on your router. Turn on Public channel for each channel to share.
- **Web browser:** Server settings > At home, and again under Away from home. In a browser people can watch, only request an account, or do nothing. Each side is on its own. With the last two, the server refuses a browser everything but that one page. The link to get the app goes under General, from TestFlight or the App Store.
- **Only the apps:** with Only request an account or Disabled, only the Rabbit Ears apps play anything. The apps prove what they are with a signature that a browser can't make. Update the apps on every device first.
- **Accounts:** a page of its own. Make an account for each person, approve requests, and pick which channels each one sees.
- **Signing in at home:** Server settings > At home > Ask people to sign in. The same accounts work, and each person sees only the channels you pick. Tick Every channel at home for yourself first. Passwords are scrambled on the way, but the rest of the traffic at home is not encrypted. The local website is not part of this.
- **Stations:** at the top right of the guide, other people's stations from the [public list](https://github.com/chess-1/rabbit-ears-stations). [Add yours](../README.md#add-your-server).
- **Watch:** the address in Server settings, on any device on your network. It opens to the guide.

If macOS asks to allow local network access, incoming connections or a folder, allow it.

## Good to know

- If you ran this when it was called Home Channel, it keeps using your `Home Channel` folders, so nothing is lost.
- A lock keeps family and guests out of a channel. It is not strong security: the PIN is four digits, and traffic on your home network is not encrypted.
- Viewers see the picture a few seconds late. The control room does not.
- Anyone on your home network can watch the channels you have not locked. From outside, people need an account, and see only public channels. The control room only opens on the Mac itself.
- The server finds the web address by itself and checks that it answers. You can type your own in Server settings. If your router gives the Mac a new address, the server shows the new one; reserve it in UniFi to keep it fixed.
- The check is made from the Mac. If it says working but a phone can't open it, look at the Mac's firewall and that both are on the same network.
- Settings and camera links are in `Library/Application Support/Rabbit Ears/settings.json`, readable only by your account.
- UniFi consoles use a self-signed certificate, so the connection is encrypted but the console's identity is not checked.
- The picture is 1080p on Macs with 8 cores or more, and 720p on others. Change it in Server settings > General.
- iPhone HDR videos may look a little flat, because the stream is standard range.
- Scores use ESPN's unofficial public feeds. If they stop, the ticker hides and the channel carries on.

## How many channels

Ten, plus Channel Previews. A channel makes pictures only while someone watches it, or while its camera is on air, so what counts is how many different channels are being watched at the same time. The rest keep their place in the schedule and start within a few seconds. The log (`Library/Logs/Rabbit Ears.log`) notes the load two minutes after starting and every 15 minutes, with how many channels were working and how many pictures were skipped.

## Updates

Server settings > Updates and reset > Check for updates. It looks at the `main` branch on GitHub, and if the version number in `server/package.json` is higher it downloads that version, checks that it loads, swaps it in and restarts. Your videos and settings are not touched. If the new version will not start, the old one comes back by itself. For a private project, add a fine-grained token with read-only Contents access to that one project.

An update is code that runs on your Mac, so keep two-factor sign-in on for the GitHub account.

## Check it

`npm test` plays sample clips, pictures and a stand-in camera, then checks the actual streams and the updater (a few minutes).

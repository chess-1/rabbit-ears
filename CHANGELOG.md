# Changes

## 0.43.5
- Watching from outside no longer plays for a second and then stops. Apple's player gave up as soon as one second of video came late. It now has time to wait for it
- A channel that was resting starts with seven seconds ready instead of two and a half

## 0.43.4
- After the console had been open, a video program could be left running each time someone watched the preview channel. They added up and slowed every channel down. That no longer happens
- The log says so when a viewer gives up before a channel is ready

## 0.43.3
- A new Mac download with current engines inside: FFmpeg 8.1.4, which plays your videos, and Node 24. Check for updates does not replace those, so download it once from the Releases page and drag it over the app you have. Your channels and settings stay
- Colors stay exactly as they are with the new video engine

## 0.43.2
- In the console's window, the pictures keep their shape and fill the space when you resize the window or move it to another monitor. Before, they came out stretched sideways

## 0.43.1
- An account that may only watch some channels gets the channel preview again, with clips from every public channel in it. To leave a channel out of the clips, or the preview out of an account, use the same switches as before

## 0.43.0
A security update, after a review of the whole app. Nothing to set up.
- The address for your home only answers devices in your home, and only to names that belong to it
- An account that may only watch some channels gets the channel preview only when it may watch every channel that has clips in it
- PIN tries are limited much more, and the PIN is encrypted on its way in a web browser at home too
- The control room, the console and the web pages can't be shown inside another website
- Starting over also clears what was being watched and files left from a backup
- Internet radio, updates, the folder with your settings and the check that proves an app is the real one are all stricter


## 0.42.2
- Free space on Home is the same number your Mac shows. Before, it left out the space macOS clears by itself when it is needed

## 0.42.1
- In the console, each preview shows Internal and External like the other channels, and says not available for the side it is not for
- The console's Full screen button is gone. Use the green button of its window

## 0.42.0
- The console shows both previews: what people see at home, and, with the external service on, what people see from outside. They play live there without making a stream
- On Channel Previews, Clips from is back on the page, right under the switch. The clip's name is no longer above the picture

## 0.41.0
- The console opens in a window of its own on your Mac, not in the web browser. Move it to any monitor, make it any size or full screen, and it comes back where you left it
- In the console: left and right sound meters, and Viewers, Internal and External, for each channel. A green dot shows where a channel is streaming. At the top: how many channels stream at home and outside
- Home shows if the external service is running, and your public IP address with the date and time it was last checked. With a DNS name, it also checks that the name still points to your address
- Hide names is always first in its row, on the left

## 0.40.0
- Channel Previews has Channel settings like the other channels: Basics, Clips, Sound, Between clips and Words on screen. Its own page keeps the switch to turn it on, the pictures, the live message and the sports ticker
- Under Web browser, Nothing is now called Disabled

## 0.39.0
- Console: a button on Home opens every channel at once in a window of its own. Each one has its live picture, a sound meter, who is watching at home and from outside, the time left and what is next. The time left turns yellow in the last minute. Full screen is at the top right
- The console makes no streams and is not counted as a viewer. A channel nobody is watching shows its video without your message and scores, because those are only drawn when someone watches. Close or hide the window and it all stops

## 0.38.0
- At home and Away from home have the same settings now, and each side is on its own. Changing one never changes the other
- In a web browser, people can watch, only request an account, or do nothing. Pick it for home and for outside. This takes the place of Watch in a web browser and Apps only, which covered both sides at once. What you had is carried over
- Letting people request an account is a switch for each side
- The link to get the app is under General. Signing in at home is only in Server settings, not in Accounts

## 0.37.0
- The web from outside can be only for requesting an account: Server settings > Away from home > Web browser. People see your logo, the request form, and where to get the app, with a link and a QR code. No channel, picture or sound is sent to a web browser, even for someone with an account. The apps work as before

## 0.36.0
- A new look for the control room, with see-through panels. Accounts and Server settings are at the top beside the logo, and the channels have a row of their own
- Server settings and Channel settings are pages now, with a menu on the left and one part at a time. Signing in at home is under Server settings > At home
- On Home, click a channel to watch it in a floating window. Move it, make it bigger, and have up to four open. Open channel closes the window and goes to the channel
- Metrics on Home: how many people watch at home and from outside, and which channels are watched the most, for the past 7, 30 or 90 days, 6 months or a year. The arrow hides them. Counting starts with this version, and the numbers stay on your Mac

## 0.35.0
- Ask people to sign in at home too, on the Accounts page. It uses the same accounts as outside, and each person sees only the channels you pick for them. Every channel at home is a tick of its own, for you and your family. Off until you turn it on
- People can request an account at home as well. Home shows who is watching, and on which device
- Update the apps on every device before you turn it on

## 0.34.0
- Turn off web viewing, in Server settings: only the Rabbit Ears apps work, at home and from outside. Web browsers see a page that says to use the app. This also helps protect your videos, because the newest apps go black when someone records or shares the screen. Update the apps on every device before you turn it on

## 0.33.0
- More than one commercial break in a long wait: pick how long Up next shows before the commercials play again, from 1 to 15 minutes, in the channel's settings. It starts at 5 minutes. Pick The rest for one break only, as before. The next video still starts on time

## 0.32.1
- Fixed: clicking a spatial channel on Home now shows it live there, like the others, instead of opening its page. The picture is flat and has no sound

## 0.32.0
- Steadier streams: when the Mac's video chip stops answering, because other programs are using it, the processor takes over for 10 minutes. Before, the channel went straight back to the busy chip and could freeze again and again
- The log says when a stream hung

## 0.31.1
- Stations is at the top right of the guide page, beside Log out

## 0.31.0
- Stations, on the guide: a list of other people's stations from the public list on GitHub, with their logo, what is on and 18+. Pick one to go to its own page and sign in or request access there. Add your station opens the form
- Your Mac reads the list, so the people watching never contact GitHub for it

## 0.30.0
- 18+: a switch in each channel's settings for channels that are for adults only. The guide shows 18+ beside the channel name, also while it is locked. Clips of it stay off Channel Previews, inside and outside, unless you tick it there. It is a label: use a PIN to keep children out

## 0.29.1
- Fixed: the server stopped after about a hundred changes to the scores ticker, which a day full of games gets to. Every drawing kept its memory until there was none left. Now it is given back
- If something can't be drawn, what was there stays. If the server ever does stop, it starts itself again with every channel where it was, and Home says when that was

## 0.29.0
- 1080p on Macs with 8 cores or more, now that the server does about a third of the work it did for it: less than 720p used to take. Your own choice under Picture in Server settings still counts
- The glass bars are drawn three times as fast and look the same. Pictures are read straight into place and used again, instead of a new one being made thirty times a second

## 0.28.0
- Commercials: pick one folder of short videos in Server settings, then turn them on in any channel's settings, for up to 1 to 5 minutes a break. They play only during the Up next screen, which shows before and after them, and the next video still starts on time
- They come in a random order. Every one gets a turn before any comes back, and then the ones that played longest ago go first

## 0.27.0
- The web page on a phone, held either way: your logo and Log out share one line, the picture goes from edge to edge, and each channel in the guide shows what is on, how long it lasts and what comes next. More on this channel opens the rest
- Your logo is centered on the sign-in page
- Home shows your public IP address, with a Copy button
- Home has graphs of the processor, memory and skipped pictures, for the last hour or 24 hours. They come from one small reading a minute, kept on this Mac for a day

## 0.26.2
- Smooth again: channels are made at 720p unless you choose 1080p. At 1080p, two channels at once were too much for the Mac and pictures were skipped

## 0.26.1
- Fixed: signing in on the web page sometimes did nothing until the page was refreshed

## 0.26.0
- Pick channels for one account: tick the ones that person may watch. With none ticked they get every public channel, as before. Channel Previews has its own tick for each account
- Request access, on the sign-in page: people fill in their name, a login name, a password and an email address, and show up in Accounts as Requested. Nothing opens until you approve. You can turn requests off
- Message at sign-in, in Accounts: everyone outside sees it once, on the web and in the app
- Sign out everyone, on Home. It asks first
- The web page has a Log out button at the top right, also while watching
- Sharper: channels are made at 1080p on Macs that are quick enough, so names and logos are crisp on big screens. Server settings has a Picture choice to go back to 720p. Pages get your logo at just the size they need

## 0.25.0
- Ready for the iPhone and iPad app to watch from outside: at home the app learns the outside address from this Mac and has it prove that it is the same one, then switches between home and outside by itself
- A Security code, in Server settings under Public access, to compare when the app is set up away from home. It stays the same when your home address changes
- Public access says when your address was last checked. It is looked up every 10 minutes and brought up to date by itself, as before

## 0.24.0
- A channel that locks up now comes back by itself. If the program reading a video hangs, the video is opened again at the same place, and if the one making the stream hangs, it is started again. A clip that freezes on Channel Previews gives way to the next one
- Fixed: a video whose sound ends before its picture could fill the Mac's memory
- Fixed: a spatial channel showed a still picture in the live view while waiting for its next video. It now shows Up next like the others
- Home counts who is watching at home and from outside separately, as Internal and External, and says which channels are public
- Your own logo is at the top left of the control room, with "Powered by Rabbit Ears" under it
- Coming up and Up next have a bigger logo, with "Powered by Rabbit Ears" under it and never wider than it. The logo and the pictures in the list are sharper, and the logo keeps its colors
- The logo on the preview clips is on dark glass
- New in Branding: always show the logo at the top left of every channel

## 0.23.0
- Public access, in Server settings: people with an account can watch your public channels from outside your home, in a web browser. It is off until you turn it on, and needs a port forwarded on your router
- Accounts, a new page: a name, username and password for each person, how long access lasts, and how many devices can be signed in at once, from 1 to 5. At the limit they pick a device to sign out. Disabling an account stops it at once
- Each channel has a Public channel switch, off to begin with. A channel with a camera asks you first
- An external preview, made only from public channels, beside the internal one
- Home shows how many people are signed in on each channel. Click to see who, on which device and what they are watching

## 0.22.0
- Branding, in Server settings: give the server a name and add your own logo. It shows at the top left while watching when the buttons are up, at the top left of the preview clips, at the top of the guide, and at the top right of Coming up and Up next with "Powered by Rabbit Ears" under it. Without a logo, everything stays as it was
- A dark logo gets a white card behind it, so it shows on any picture

## 0.21.2
- Darker glass, so the ticker, names, Coming up list and Up next are easy to read over bright videos
- The ticker and message now sit right at the bottom of the screen

## 0.21.1
- Fixed: Export stayed greyed out until the website had been used. It now finds what a website has saved by itself

## 0.21.0
- Export and Import for Local site storage, in Server settings: one file with everything your website has saved, to keep or to move to another Mac. A backup is checked before it is used, and you can go back to what was there before

## 0.20.1
- Fixed: videos not playing after an update until Rabbit Ears was reopened. A quicker way of moving pictures, sometimes picked while the Mac was busy, did not always work, so it is gone

## 0.20.0
- Lighter glass everywhere: a soft, light tint you can see the picture through. The name, ticker, message, Coming up list and Up next screen are all the same glass
- The ticker, message and LIVE sign are glass on every channel, not only Channel Previews
- Up next is now laid out like Coming up: the next video's picture on a sheet of glass, with its channel, name, start time and a countdown
- The glass bars sit closer to the edges of the screen, and the Coming up background is brighter

## 0.19.0
- Fixed: the pictures in the control room could freeze after an update until you reopened Rabbit Ears. They now recover by themselves
- Fixed: after an update, a channel with many videos could start on the wrong one and then sit on Up next until the next start time. Every channel now carries on where it was
- A new Up next screen on every channel: a card of clear glass over the next video's picture, with the channel name and a countdown. It moves up for the ticker and message
- Glass is the starting choice for the channel and video name in Channel Previews

## 0.18.0
- Channel Previews: a new Coming up list on a sheet of glass, over the colors of the clip that just played. It grows to fill the screen, and makes room when the ticker or a message is on
- Channel Previews: Glass, a new choice for the channel and video name. The name, ticker and message become rounded glass bars that float over a full-size picture
- The Coming up list shows a picture for photo and camera channels too

## 0.17.0
- Channel Previews: choose where the channel and video name go. Large is how it was; Top and Bottom are one thin line that covers much less of the picture

## 0.16.1
- The pictures in the control room move at full speed and are twice as sharp, on every channel
- Fixed: a spatial channel's picture in the control room changed only once every 10 seconds
- Spatial videos show how much data they need, in Mbps, in the running order

## 0.16.0
- Local site storage, under Local website in Server settings: lets your website save things on this Mac, using a rabbit-ears.js file next to its index.html. Off until you turn it on, and off again when you pick another folder

## 0.15.0
- Random order: pick Random above a channel's running order. Every video plays once before any repeats, then the list is mixed again. The order is worked out ahead of time, so the guide and start times stay right

## 0.14.2
- The Coming up list in Channel Previews has the Rabbit Ears logo

## 0.14.1
- Channel Previews: the picture moves up to make room for the ticker and message, so they no longer cover it

## 0.14.0
- A PIN for Apple TV, since everyone shares it. Turn on Require a PIN on Apple TV in Server settings, and choose whether each Apple TV asks once or every time the app opens. Phones, the headset and the web page are not asked
- Channel Previews can show clips from a spatial channel. Tick it in Channel Previews. The clips are flat, and carry an Only on Apple Vision Pro tag
- Fixed: a spatial channel that is off now shows its color bars or image, in the control room and on Apple Vision Pro

## 0.13.1
- Fixed: a spatial channel now shows its running order and the place to drop or choose videos. That side of the page was blank

## 0.13.0
- Spatial channels, for Apple Vision Pro only: pick Spatial videos under This channel plays, and add spatial, 180, 360 or Apple Immersive videos. The Rabbit Ears app on Vision Pro plays the originals with their depth. The web page and other apps don't show the channel
- Ready for the iPhone, iPad and Vision Pro apps

## 0.12.3
- Channels nobody was watching start two to three times faster, with no extra work for the Mac. A picture from the channel shows until it plays

## 0.12.2
- Sound: Channel Previews keeps its own on or off when you leave it and come back

## 0.12.1
- Sound: Channel Previews has its own, off every time you go to it. The other channels share one on or off, and everything starts off when the page opens. The live view on Home works the same way

## 0.12.0
- Much lighter on the Mac: a channel makes pictures only while someone is watching it. The others keep their place in the schedule and are back a few seconds after someone tunes in
- 60 picture a second phone videos take less work, and pictures move between programs the quickest way this Mac allows
- Home shows names only, no pictures. Click a channel if you want to see it live
- Sound on or off now carries over to every channel, Channel Previews too, and is remembered on that device
- The Coming up list keeps rolling the same way instead of going down and back up

## 0.11.0
- Home: click a channel to watch it live at the top, with sound. Click again, or press Escape, to stop
- Home: Hide names and pictures shows only what is playing or waiting, and for how long
- Removing a channel now removes its videos too. It asks first, and on a Mac they go to the Trash
- Reset, in Server settings, wipes every video, channel and setting and starts over. It asks you to type RESET
- Fixes a squashed warning on Home

## 0.10.0
- Home: a first tab with every channel, what's on now and next, and anything that needs a look. Start or stop them all from there
- Between videos: cut, dissolve, fade through black, slide or wipe, in Channel settings. For the preview, it's in its tab
- Channel Previews can play an internet radio station instead of the videos' sound. Pick a kind of music, a station, or paste a link
- Sports ticker: every game is tagged NFL, NHL, MLS or Lacrosse, and there's a scroll speed slider
- The Coming up list stays up for 1, 2, 3 or 5 minutes, and rolls down and back
- Screens off: turn the Mac's screens off now, after a while, or every night, while the channels keep playing

## 0.9.2
- Up to 10 channels. Large videos, like 4K from a phone, now use the Mac's video chip
- Channel Previews has its own live message and sports ticker, and a setting for how long the Coming up list stays up
- The Coming up list shows every channel, and rolls by itself when they don't all fit
- Clips say the day for videos that are further off, like "Plays tomorrow at 3:00 PM"
- With more channels than fit, the guide scrolls while the picture stays put
- Guide is the first button, next to the others. The progress line on preview clips is gone

## 0.9.0
- Channel Previews: a first channel of random clips from the others, with each video's name and when it plays next. Turn it on in its tab
- Drag the tabs to set the order of the guide
- The pencil beside a video now has a description too, shown in the guide
- Up to 8 channels, up from 4
- Channel up goes up the guide and Channel down goes down it. Guide is always at the bottom left
- New channels start a video every 30 minutes. Channels you already have stay as they were

## 0.8.6
- Shows fill the browser window instead of taking over the screen. Full screen is still there as a button
- Channel up and Channel down while watching, on screen or with the arrow keys

## 0.8.5
- Fixes "The server stopped" on Macs: text and pictures are now drawn without a library that macOS can block
- Emoji work in messages and titles on every computer
- If the server ever stops, the app says why in plain words

## 0.8.4
- Viewers can no longer pause a channel or move along its timeline

## 0.8.3
- Pausing shows viewers the "nothing is playing" picture, and carries on where it was
- Pick a show in the guide for its name, length, start and end. Pick it again to watch that channel. Arrow keys work too

## 0.8.2
- Watching fills the whole screen. Move the mouse or tap for Guide and Sound
- The LIVE tag shows only while a camera is on
- The guide fills the window too, and unlocking a channel opens it

## 0.8.1
- On a Mac, the control room is now inside the app instead of a browser

## 0.8.0
- Rabbit Ears is now a Mac app you can install from a DMG, with nothing else to set up

## 0.7.2
- Updates come from chess-1/rabbit-ears on GitHub

## 0.7.1
- The guide shows the wait before the next start time as its own amber Up next block
- Start times can be opened from the control room, above the running order

## 0.7.0
- Lock a channel with a 4-digit PIN. The guide hides what is on until a device enters it, then that device remembers
- Line up start times: an Up next screen fills the gap until the next quarter hour, or the spacing you pick

## 0.6.0
- The app is now called Rabbit Ears, with its own logo
- Settings and videos from before the new name are still used where they are

## 0.5.0
- Local website: share a website from a folder on this Mac, on its own port

## 0.4.1
- The web page opens to the guide, with what is on now and what is coming up
- Finds this Mac's address, checks that it works, and lets you change it
- If the usual port is busy, it takes the next free one instead of stopping
- Cameras say Select, Selected and Connected

## 0.4.0
- Up to four channels, each with its own tab, videos, text and camera
- A guide showing what is on now and next, in any web browser
- Channels can show pictures from your folders instead of videos
- Give any video a friendly name for the guide
- Server settings: one web address, cameras for every channel, and updates
- Several messages can scroll one after another

## 0.3.0
- Check for updates, with the old version kept in case a new one won't start
- After an update, the same video carries on where it was
- The camera box keeps its shape before a camera is added

## 0.2.0
- New fade layout: what viewers see on top, videos and camera side by side below
- Plays AVI, WMV, FLV, MPG and most other video formats
- Sound stays in step with the picture

## 0.1.0
- First version: video loop, UniFi camera, fades, messages, scores and web page

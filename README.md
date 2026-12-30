<img src="brand/icon.svg" width="96" alt="">

# Rabbit Ears

Your own live TV channels at home. A Mac plays your videos or pictures, fades to a UniFi camera when you want, adds messages and sports scores, and streams up to four channels, with a guide, to any browser on your network. iPhone, iPad and Apple TV apps come next.

| Folder | What it is | State |
|---|---|---|
| `server/` | The Mac server, control room and web page | Working |
| `brand/` | The logo and app icon | Ready |
| `design/` | Wireframes for the server, web page and apps. Start with `design/screens/` | The iPhone, iPad and Apple TV apps are designed, not built |

Setup is in [server/README.md](server/README.md).

## Publishing an update

1. Raise `version` in `server/package.json` (0.7.2 to 0.7.3, say).
2. Add a section with that number to `CHANGELOG.md`. Its lines show in the control room.
3. Push to `main`.

Servers see it within a day, or straight away with Check for updates.

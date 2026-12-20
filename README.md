# Bomb Bike Brawl

A phone-friendly cartoon arena brawler with one rider and three available special powers. Fight on bikes, punch rivals, throw bombs, and collect arena power-ups. Flame Dash, Shockwave, and Power Shield each have their own cooldown. Play against the computer or challenge a friend on the same Wi-Fi or phone hotspot.

## Run it

1. Install Node.js.
2. In this folder, run `npm install`.
3. Run `npm start`.
4. Open `http://localhost:3000` on a phone or computer. Choose **Fight the CPU** for solo play.

On a supported browser and secure HTTPS deployment, use **Add to Home Screen** to install it like an app. The service worker saves the game shell for offline solo play after the first visit. Browsers only allow service workers on HTTPS or localhost; when using a host computer's local IP for hotspot play, open the game in the browser at that local address.

## Host online

The included `render.yaml` configures a Render web service for the game server and WebSocket multiplayer.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/gowthamg172008-bit/bomb-bike-brawl)

1. Sign in to [Render](https://render.com/) and connect the GitHub account that owns this repository.
2. Click **Deploy to Render** above, or create a **Blueprint** in the Render dashboard and select `gowthamg172008-bit/bomb-bike-brawl`.
3. Review the `bomb-bike-brawl` web service and deploy it.
4. When the deployment is live, open the Render `onrender.com` address on your phone. Both phones need internet for hosted play; create a room and share its code with your friend.
5. In a supported mobile browser, use **Add to Home Screen** to install the game.

The Blueprint uses Render's free web service. It may sleep when idle, so the first visit after it sleeps can take a little while to start. Room codes and matches are temporary and are lost when the service restarts. Automatic deploys are off for safety; after future code updates, trigger a deploy from the Render dashboard.

## Play with a friend over a hotspot

1. Connect the host computer and both phones to the same Wi-Fi network or phone hotspot.
2. Start the server on the host computer with `npm start`.
3. Find the host computer's local IPv4 address (on Windows, run `ipconfig` and look for the active adapter's IPv4 address).
4. On both phones, open the host address in a browser, e.g. `http://192.168.1.25:3000`.
5. On one phone, choose **Create Room**; on the other, enter the four-character room code and choose **Join**.

If Windows Firewall asks, allow Node.js for private networks. The game server and both browsers must remain connected to the same local network; internet access is not needed.

## Controls

- W / A / S / D or arrow keys: move around the arena
- J: punch a nearby rider
- K or Space: throw a bomb in the direction you are facing
- Q: Flame Dash; E: Shockwave; R: Power Shield (each power has its own cooldown)
- Ride over glowing arena pickups to restore health, gain turbo speed, or get a bonus bomb
- On phones, use the directional pad, PUNCH and BOMB, plus the separate DASH, WAVE, and SHIELD buttons

## Powers

- There is one rider; no character type needs to be selected.
- **Flame Dash** rushes forward and can knock down a nearby rival.
- **Shockwave** blasts rivals standing close by.
- **Power Shield** blocks the next hit.

The arena also spawns health, turbo, and bonus-bomb pickups during a match.

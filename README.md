# Bomb Bike Brawl

A phone-friendly game with two separate modes: Bike Brawl and Men's Fight. Bike Brawl has bike combat, bombs, and arena pickups; Men's Fight is a hand-to-hand duel with two human fighters, punches, and kicks. Both modes share Flame Dash, Shockwave, and Power Shield and can be played against the CPU or a friend online.

## Run it

1. Install Node.js.
2. In this folder, run `npm install`.
3. Run `npm start`.
4. Open `http://localhost:3000` on a phone or computer, select **Bike Brawl** or **Men's Fight**, then choose solo or friend play.

On a supported browser and secure HTTPS deployment, use **Add to Home Screen** to install it like an app. The service worker saves the game shell for offline solo play after the first visit. Browsers only allow service workers on HTTPS or localhost; when using a host computer's local IP for hotspot play, open the game in the browser at that local address.

## Host online

The included `render.yaml` configures a Render web service for the game server and WebSocket multiplayer.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/gowthamg172008-bit/bomb-bike-brawl)

1. Sign in to [Render](https://render.com/) and connect the GitHub account that owns this repository.
2. Click **Deploy to Render** above, or create a **Blueprint** in the Render dashboard and select `gowthamg172008-bit/bomb-bike-brawl`.
3. Review the `bomb-bike-brawl` web service and deploy it.
4. When the deployment is live, open the Render `onrender.com` address on your phone. Both phones should select the same game mode, need internet for hosted play, and join with the shared room code.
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
- J: punch a nearby opponent
- K or Space: throw a bomb in Bike Brawl; kick in Men's Fight
- Q: Flame Dash; E: Shockwave; R: Power Shield (each power has its own cooldown)
- Ride over glowing arena pickups to restore health, gain turbo speed, or get a bonus bomb
- On phones, use the directional pad, PUNCH, and BOMB or KICK (depending on the selected game), plus the separate DASH, SHOCK, and SHIELD buttons

## Game modes and powers

- **Bike Brawl** — race around the arena on bikes, punch, throw bombs, and collect health, turbo, or bonus-bomb pickups.
- **Men's Fight** — two human fighters face off in a boxing ring with punches, kicks, health, and speed pickups. No bikes or bombs.
- Play either game mode against the CPU or create/join an online room. Both players must select the same game mode.
- **Flame Dash** rushes forward and can knock down a nearby rival.
- **Shockwave** blasts rivals standing close by.
- **Power Shield** blocks the next hit.

The arena also spawns health, turbo, and bonus-bomb pickups during a match.

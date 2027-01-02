# 🌊 Sea-lly Games

Offline party games for family game night at home, road trips and cruises. One Android phone hosts; other phones join in Safari/Chrome on the same Wi‑Fi (home Wi‑Fi, or the host's hotspot when you're away). No internet needed.

- 🧠 **Brain Splash Trivia** — Cruise & Caribbean, Pokémon facts, Columbus Ohio, Movies, Fun & Random, Countries of the World, Home Sweet Home, Road Trip
- ⚡ **Speed Splash** — Kahoot-style: everyone answers on their own phone, faster correct taps score more (1000 → 500 pts over 20 s, timed on each phone)
- 🤥 **Big Fat Fibs** — write a fake answer, find the real one
- 🐙 **Octo-Tap** — reaction test (timed on each phone, so Wi‑Fi lag doesn't matter)
- ♟️ Strategy games (8–10 min), with optional 🤖 robot crewmates to fill seats:
  - 🏴‍☠️ **Port Raiders**: secret coin bids for port treasure, set bonuses, 100 coins for 20 ports
  - 🏖️ **Lido Deck Rush**: pick a deck spot, crowds split points, 4 pirate cards raid crowded spots, 20 rounds
  - 🗺️ **Treasure Hunt**: bury treasures and dig with clue numbers. Easy 6×6 (3 each), Medium 8×8 (4 each), Hard 10×10 (5 each)
  - 🌙 **Midnight Mutiny**: secret-role deduction (mutineers, lookout, doctor, passengers); robots fill to 7 seats
- 🏆 Leaderboard saved on the host phone; **🧳 New trip / new season** moves the top 3 into a Hall of Fame and starts fresh
- 📱 Pass & play: add several players to one phone and it tells you who to pass to

## 🌐 Online play (any phone with internet)

Hosted on Vercel. The host opens `https://<your-site>/?host=1` on any phone (iPhone too) and gets a 5‑letter room code + QR; everyone else scans it or types the code at the site. Works over cellular, so family in other places can join. The leaderboard is kept per host phone (same room code every time) in Upstash Redis.

Setup once: import the repo in Vercel, then add **Upstash Redis** from Vercel Marketplace (Storage tab) to the project; it sets `KV_REST_API_URL` / `KV_REST_API_TOKEN`. No build step.

**Download:** [sea-lly-games.apk](../../releases/latest/download/sea-lly-games.apk)

Rules check: `node ci/sim.js` plays every strategy game 200× with robots and checks Speed Splash scoring.

Relay check: `KV_REST_API_URL=... KV_REST_API_TOKEN=... node ci/relay-test.mjs`

Dev: `node dev/server.js` then open `http://localhost:8080/?host=1` (host) and `http://localhost:8080/` (players).

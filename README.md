# 🌊 Sea-lly Games

Offline party games for a family cruise. One Android phone hosts; other phones join over its hotspot in Safari/Chrome. No internet needed.

- 🧠 **Brain Splash Trivia** — Cruise & Caribbean, Pokémon facts, Columbus Ohio, Movies, Fun & Random
- 🤥 **Big Fat Fibs** — write a fake answer, find the real one
- 🐙 **Octo-Tap** — reaction test (timed on each phone, so Wi‑Fi lag doesn't matter)
- ♟️ Strategy games (8–10 min), with optional 🤖 robot crewmates to fill seats:
  - 🏴‍☠️ **Port Raiders**: secret coin bids for port treasure, set bonuses, 50 coins for 10 ports
  - 🏖️ **Lido Deck Rush**: pick a deck spot, crowds split points, pirate cards raid crowded spots
  - 🗺️ **Treasure Hunt**: bury 3 treasures on a 6×6 island, dig with clue numbers
  - 🌙 **Midnight Mutiny**: secret-role deduction (mutineers, lookout, doctor, passengers); robots fill to 7 seats
- 🏆 Week-long leaderboard saved on the host phone
- 📱 Pass & play: add several players to one phone and it tells you who to pass to

**Download:** [sea-lly-games.apk](../../releases/latest/download/sea-lly-games.apk)

Rules check: `node ci/sim.js` plays every strategy game 200× with robots.

Dev: `node dev/server.js` then open `http://localhost:8080/?host=1` (host) and `http://localhost:8080/` (players).

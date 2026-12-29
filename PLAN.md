# Gursch scorekeeper — project plan

A small web app for the card game Gursch. At a real table it keeps score: it records the result of each round, works out winner, loser, money and the next deal size, and shows stats. It can also run the game itself online, with each player on their own device (phone or computer) (see "Online play"), and then keeps the score the same way.

Read `RULES.md` before working on anything. It is the source of truth for game rules, and the app's rules page renders it.

## Requirements

- Works well on mobile first, and on desktop.
- Fully usable without logging in. Data is kept in `localStorage`.
- Logging in only adds sync across devices, live session sharing and a history of the online games you played in. Playing online needs a connection. Hosting a game needs a Google account; joining one does not, as players are signed in anonymously.
- No backend server of our own. Firebase provides auth, database, static hosting, and one Cloud Function that deals online games.
- Score entry uses on-screen buttons only. The keyboard must never open during a round.
- Score entry takes as few taps as possible: one tap per player plus one to save.
- It is used on a phone at a pub table: a page's main action sits at the bottom of the screen, and the screen stays on during a game.
- The UI is available in English and Swedish. It follows the device language by default and can be changed. The house terms doffel/dofflar, troffel/trofflar, foffel/fofflar are used in both.

## Stack

| Concern | Choice |
|---|---|
| Build | Vite, TypeScript (strict) |
| UI | React, React Router, Tailwind CSS |
| State | Zustand store fed by a repository interface |
| Auth | Firebase Auth, Google sign-in |
| Database | Cloud Firestore with persistent local cache |
| Hosting | Firebase Hosting, SPA rewrite to `index.html` |
| Online dealer | Cloud Functions (2nd gen, Node 22) in `functions/`, bundled with esbuild from the same `src/domain/` code |
| Offline / install | `vite-plugin-pwa` |
| Charts | Hand-written SVG components in `src/ui/components/Charts.tsx`, no chart library |
| 3D table | three.js, loaded only when the 3D table is shown. Cards, cloth and chips are drawn in code; other materials and the furniture are CC0 files from Poly Haven in `public/table3d/` |
| Tests | Vitest for the domain layer |

Not used: Firebase Storage. Cloud Functions need the pay-as-you-go Blaze plan; the free monthly quota covers a game among friends many times over. Profile pictures are downscaled in the browser to a 96 px square, at most about 10 KB, and stored as a data URL on the player record.

## Architecture

```
src/
  domain/        pure TypeScript, no React or Firebase imports, fully unit tested
    types.ts
    scoring.ts     winner, loser, tie-break
    deal.ts        max deal, next deal size
    formula.ts     parser and evaluator for money formulas
    ledger.ts      per-round debts, balances, settle-up
    stats.ts       session and player statistics
    game/          the online game: cards.ts, trick.ts (trick rules), engine.ts (one round as a state machine),
                   lobby.ts (lobby documents and every operation on them), online.ts (shared with the server)
  data/
    repository.ts  interface: players, sessions, settings; subscribe + write
    localRepo.ts   localStorage implementation
    firestoreRepo.ts
    migrate.ts     copy local data into the account on first login
    backup.ts      export to and import from a JSON file
    online.ts      lobbies: watch the lobby and this player's hand, send requests to the server function
  i18n/          en.ts and sv.ts dictionaries, language choice, useT()
  ui/            pages and components
functions/       the server function: Firestore transactions around domain/game/lobby.ts
```

Rules for the code:

- Everything that can be derived is derived in `domain/` from the stored rounds. Only raw input is stored, plus `winnerId`, `loserId` and `amount` per round so old rounds stay stable if logic changes.
- All ids are client-generated UUIDs, so local data can be copied into Firestore unchanged.
- The UI talks only to the store. The store talks only to the active repository.

### Logged out versus logged in

- **Logged out:** `localRepo`. Everything works except sharing.
- **Logged in:** `firestoreRepo`. Firestore's persistent cache keeps the app usable offline.
- **First login with local data present:** ask once whether to copy the local data into the account. Records are merged by id. Local data is left in place and shown again after logout. As long as some of it is not in the account, Settings offers to copy it or to remove it from the device.

No two-way sync engine is built. One repository is active at a time.

## Data model

```ts
type Player = {
  id: string
  name: string            // max 24 characters (`MAX_NAME`); names need not be unique, players are identified by id
  avatar?: string         // data URL
  guest: boolean          // temporary player: kept for history and stats, hidden from the regular list
  createdAt: number
  uid?: string            // the account this player is, set on the user's own player
}

type DealRule = {
  mode: 'fixed' | 'loserScore' | 'difference'
  fixed?: number
  capBelowMax: number     // 0 = cap at max deal, 1 = one below max deal
}

type SessionConfig = {
  decks?: number          // decks mixed together, 1 to 5 (`MAX_DECKS`); missing means 1
  startCards: number      // default 6
  dealRule: DealRule      // default: difference, capBelowMax 1
  formula: string         // default "(max_score - min_score) * 2"
}

type Round = {
  id: string
  at: number
  seats: string[]                     // player ids in clockwise order for this round
  cardsDealt: number
  finish: number                      // cards each player finished on: single, doffel, troffel, foffel, 5-offel and up
  scores: Record<string, number>      // final score per player; the sum of the cards on a multi-card finish
  lastTrickLeaderId?: string          // only set when a tie had to be resolved
  winnerId: string
  loserId: string
  formula: string                     // formula in force for this round
  amount: number                      // loser owes winner
}

type Session = {
  id: string
  ownerUid?: string       // the account that keeps the score; the host of an online game
  participants?: string[] // accounts with the session in their history, always including the owner; cloud only
  name: string
  createdAt: number
  endedAt?: number
  shared: boolean
  config: SessionConfig
  players: Pick<Player, 'id' | 'name' | 'avatar'>[]   // snapshot, so viewers and old sessions render without the player list
  seats: string[]                     // current seating
  dealOverride?: number               // manual override of the suggested next deal
  lobby?: string                      // code of the online lobby; its score is kept by the server, so its rounds cannot be edited
  rounds: Round[]
}
```

A normal round has `finish: 1` and scores of 2–14. On a doffel, troffel or foffel finish only the sum per player is stored, not the individual cards. Valid scores are `2 * finish` to `14 * finish`.

Rounds are embedded in the session document. A round is a few hundred bytes, so a session stays far below Firestore's 1 MiB limit, and a shared session is a single document listener.

### Firestore layout

```
users/{uid}                    settings: default SessionConfig, display name, picture
users/{uid}/players/{playerId}
sessions/{sessionId}
lobbies/{code}                 online game: public table and members, see "Online play"
lobbies/{code}/hands/{uid}
lobbies/{code}/secret/game
lobbies/{code}/emotes/{uid}
```

Security rules:

- `users/{uid}/**`: read and write only when `request.auth.uid == uid`.
- `sessions/{id}`: `get` for the accounts in `participants`, or for anyone when `shared == true`. `list` only for sessions the user is a participant of. Devices create table games only, with themselves as the one participant. Only the owner can update or delete, and never change the owner or the participants. An online game (one with `lobby`) is written by the function; its owner can only change `name` and `shared`, or delete it.

### localStorage layout

One versioned key per collection: `gursch.v1.players`, `gursch.v1.sessions`, `gursch.v1.settings`. Include a schema version and a migration hook from the start.

## Domain logic

### Winner, loser and ties

- Lowest score wins, highest loses.
- If the lowest or the highest score is shared, the UI asks who led the last trick. Distance is counted in `seats` from that player, who is distance 0.
- Distance is clockwise only, never the shortest way around: `distance = (seatIndex - leaderIndex + n) % n`. The player to the leader's right has distance `n - 1`.
- Among tied lowest scores, the smallest distance wins. Among tied highest scores, the largest distance loses.
- If every player has the same score, the same rule still gives one winner and one loser.

### Next deal

- `maxDeal = floor(52 * decks / playerCount)`. Several decks (2026-12-27) are a setting next to the deal rule, for table games and online, and can be changed for the rounds to come. The limit of 5 decks is Erik's, only to keep the settings simple. There is no other limit on the deal (Erik), so two players with 5 decks can get 130 cards each. A hand too large to overlap readably scrolls sideways (`Fan`).
- With several decks a hand can hold more than four cards of a value. Sets larger than a foffel are called 5-offel, 6-offel and so on (Erik). The largest set, and the most cards a trick takes from each player, is four per deck (`maxSet`), so up to a 20-offel.
- A card is a number, counting on from one deck to the next, so two cards that look the same are still told apart (`cards.ts`).
- `loserScore` mode: previous loser's score. `difference` mode: loser's score minus winner's score.
- Clamp to `1 .. maxDeal - capBelowMax`.
- The result is a suggestion shown after each round. The user can change it with a stepper before the next round.
- Show a hint for small deals: 1 card means face down, no trade, and an extra face-up card each to pick the leader; 2 cards means no first trade.

### Money formula

- Write a small recursive-descent parser. Do not use `eval`, `Function` or a general expression library.
- Variables: `max_score` (loser's score), `min_score` (winner's score), `total` (sum of all scores in the round), `players` (number of players).
- Operators: `+ - * / ^`, parentheses, unary minus, decimal numbers.
- Functions: `abs`, `sqrt`, `round`, `floor`, `ceil`.
- The formula editor validates on each change and shows a live example result. Presets: `(max_score - min_score) * 2`, `max_score^2`, `(max_score * min_score) / 100`.
- Changing the formula mid-session affects only later rounds. Each round stores the formula it used.

### Ledger

- Each round adds one debt: loser owes winner `amount`.
- A player's balance is the sum won minus the sum lost.
- The session summary shows balances and a settle-up list with the fewest transfers.

## Screens

1. **Home** — resume the current session, start a new one, links to history (with stats), players, rules.
2. **New session** — pick players from saved ones or add new, arrange the seating order clockwise, adjust config. Defaults come from the last session.
3. **Round entry** — the main screen, described below.
4. **Session view** — score table per round, running balances, charts, edit or delete a round, change seating or players between rounds, change formula, share, end session. A game played online shows "Open the game table" while it is in progress, which goes back to its lobby, and leaves out the deal, money and player settings, which belong to the lobby.
5. **History** — two views, switched at the top and kept in the URL: the sessions (`/history`) and the stats (`/history?view=stats`). The sessions are a list of past sessions, opening the same session view read-only. A session still in progress has a pulsing green dot before its name and "in progress" in green, as on the live view.
   - A game hosted by someone else is there because the user played in it. It is read-only and says who hosted it. When there are such games, the history has a choice of All games or Hosted by me (`?games=own`), for both the sessions and the stats. Online games are marked "online".
6. **Stats** — per session, all-time, and per player. Part of the history page since 2026-12-01 (Erik), as the two belong together; it had its own tab before. `/stats` redirects there, keeping `?session=`.
7. **Players** — add, rename, set picture. Removing a player who has played turns them into a guest; one who never played is deleted. Guests can be added on the fly when starting a session and promoted to regular players later.
8. **Rules** — renders `RULES.md`.
9. **Shared view** — `/s/{sessionId}`, read-only live view, no login needed. Since 2026-11-30 (Erik) it is also meant for a TV or a screen on the wall that nobody touches, so it looks like the online table: the players round the felt in seating order with their balance, the cards they finished the last round on in front of them, a crown and a sad face for its winner and loser, and the next deal in the middle (`LiveTable`). Beside it are the standings (place, wins, losses, win rate, balance) and the money chart. On a landscape screen at least 64rem wide (the `wall` variant in `index.css`) the page uses the whole width, the table, standings and chart fill the window without scrolling, and the text grows with the width (`html.spectate`). The chart is left out when the standings leave too little room for it. The round-by-round scores and settle-up are below, reached by scrolling. The screen is kept on. On a phone the same parts stack.
11. **Online** (`/online`) — first a choice: host a game or join one, kept in the URL as `?as=host` or `?as=join` so that the back button returns to the choice. Hosting needs a Google sign-in, so a signed-out player is offered that straight away; signed in, they enter a name (never filled in from the account), pick an emoji avatar and create the lobby. Joining only asks for the code, as the lobby page asks for the name and avatar. The choice is topped by every game the player is in that is waiting or being played (`MyGames.tsx`, 2026-12-27; before that only the last one), so they can switch between several. They are the lobbies this device has been in, saved under `gursch.v1.onlineGames` until the game ends or the player is out of it, and for a signed-in player also the unended online games in their history, so that a game started on another device shows up. A lobby that has not started is only listed on the devices that have opened it. A player who is not the host can hide a game, as only the host can end it. Hidden games are in the user's settings (`hiddenGames`) and listed under "Hidden games", where they can be opened or shown again.
12. **Lobby** (`/lobby/{code}`) — joining: name and avatar. Before the game: invite link, seating that the host can reorder, changing your avatar, the host's deal and money settings, start. The host can close a lobby that will not be played. During the game: the table (see "The table" under "Online play"). Afterwards: final scores.
10. **Settings** (`/settings`) — at the bottom, in small print, the commits the app and the server function were built from (`Version.tsx`, `scripts/commit.mjs`) and a link to the source. They are deployed separately, so they can differ; a plus after a commit means it was built with uncommitted changes. Above that: sign in or out, language, light or dark appearance, keep the screen on, export and import data as JSON, delete the account or the data on the device. Called Settings rather than Account because most of it applies without an account. The default config is not edited here: a new session starts from the settings of the last one. Each section heading has an icon so the page can be skimmed, and the language choices show the British and Swedish flags, drawn as SVG in `Flag.tsx` because some systems show flag emoji as letters.

### Round entry

- Players are listed in seating order, with the first one active.
- A grid of thirteen large buttons shows `2 3 4 5 6 7 8 9 10 J Q K A` (`Kn D K E` in Swedish). Tapping one sets the active player's card and moves to the next player.
- Tapping a player's row makes that player active again to correct a value.
- A finish selector (single, doffel, troffel, foffel; single by default and visually quiet) handles the rare multi-card finish. It only offers sizes up to the number of cards dealt. With several decks a fifth option covers everything larger than a foffel, with a stepper for the number of cards. Each option shows that many small cards. Changing the finish keeps the scores that are still in range for it and asks again only for the others.
- On a multi-card finish the card grid is replaced by an on-screen number pad built from buttons, and the user enters each player's sum followed by "Next". The system keyboard still never opens. Sums outside the valid range are rejected.
- When all players have a value, a summary appears: winner, loser, amount owed, suggested next deal.
- If there is a tie for lowest or highest, the summary first shows "Who led the last trick?" with one button per player.
- "Save round" stores it and resets the screen for the next round. A normal round is one tap per player plus one.
- Undo is available for the last saved round: after saving, a line under the entry offers it until the next round is saved or the page is left.
- Below the entry are three buttons, each with an icon above its label: Change players, Share live and Settings and end session. Share live (added 2026-11-30 at Erik's request) opens the session's share panel in a dialog, so the spectate link can be made, copied or opened without leaving the game. It is left out when Firebase is not configured.
- The screen is kept on while this screen is open (Screen Wake Lock API, `src/ui/wakeLock.ts`). It can be turned off on the Settings page; the choice is saved per device under `gursch.v1.keepAwake`.

## Visual design

Erik wants the app not to look AI-generated. Specifically:

- No monospace fonts anywhere, including numbers, scores and the formula editor. Use one good proportional typeface with tabular figures for score columns.
- No tinted buttons with a stronger outline in the same colour. Buttons are either solid fills or plain neutral surfaces, with borders used sparingly.
- Also avoid the related defaults: purple or blue gradients, glowing shadows, emoji as icons, pill badges on everything, and cards nested inside cards.
- Icons: hand-drawn line icons in `src/ui/components/Icon.tsx` (24-unit grid, 2px stroke, `currentColor`), no icon library. Use them to tell choices apart at a glance and on main buttons, next to the label rather than instead of it.
- The header has the logo (`public/favicon.svg`, the two cards without the green background) next to the name, and an icon with each page's label. Between 640 and 768 px wide the header leaves the icons out, as they do not fit. The home page is called "Keep score" there, to tell it apart from "Online"; not "Offline", as table games are also saved to the account and can be shared live.
- A player's name can be 24 characters (12 before 2026-12-27; Erik wants room for funny names, such as "Quiztopher Columbus"). Names are not cut off at a table or in the scores: a long one goes over two lines. Text fields with a limit count down the last 5 characters and say when the limit is reached (`LengthHint.tsx`). The server checks the limit too, so raising it means deploying the function.
- Wording stays device-neutral: the app is used on computers as well as phones, so say "device" or "the app", not "phone".
- Keep it simple and plain: a mostly neutral palette with one accent colour, generous tap targets, and the score table as the visual centre. No theme or decoration beyond that.
- Support light and dark mode, following the system setting by default. Settings has a choice of Automatic, Light and Dark, saved per device under `gursch.v1.theme` and applied as `data-theme` on `<html>` (`src/ui/theme.ts`, with a small inline script in `index.html` so a chosen theme does not flash).

## Stats

Session and all-time:

- Rounds played, wins and losses per player, win and loss rate
- Average final score per player, and distribution of final cards
- Net money per player, cumulative money chart over rounds
- Biggest single win and loss, largest score difference, average difference
- Longest win streak and loss streak
- Most common winner and loser, and who loses most often to whom
- Finishes on an ace, finishes on a 2
- Dofflar, trofflar and fofflar: number of each kind of finish and each player's results in them
- Averages and card distributions use single-card rounds only, so multi-card sums do not skew them
- Tie-breaks won and lost
- Average cards dealt, most common deal size

Per player: all of the above for that player, plus results per session and head-to-head against each other player.

Only rounds a player took part in count towards their averages.

## Milestones

Each milestone should end with a working, deployable app.

Status: 1 to 7 are done and confirmed by Erik against the real Firebase project. 8 and 9 are built, checked in a headless browser at phone width in both languages, and deployed, but not yet confirmed by Erik. The Swedish wording in `src/i18n/sv.ts` and `RULES.sv.md` in particular needs a read by a native speaker who plays the game.

1. **Scaffold** — Vite, React, TypeScript, Tailwind, router, lint, Vitest, empty pages, Firebase Hosting config.
2. **Domain core** — everything in `domain/` with unit tests, including the tie-break cases and formula parser errors.
3. **Local app** — players, new session, round entry, session view, all on `localRepo`.
4. **History and stats** — history list, stats pages, charts.
5. **Rules page** — render `RULES.md`.
6. **Accounts** — Google sign-in, `firestoreRepo`, security rules, first-login import.
7. **Sharing** — share toggle, share link, live read-only view.
8. **Polish** — PWA install and offline, JSON export and import, empty states, accessibility pass.
9. **Swedish translation** — the whole app in Swedish as well as English. See below.

### Milestone 8: backup file and accessibility

- **Backup file:** `{ app: "gursch", version: 1, exportedAt, players, sessions, settings }`. Sessions are written without `ownerUid` and with `shared: false`, since sharing belongs to an account. Export takes the active data: the account when signed in, the device otherwise.
- **Import:** every record is validated and one bad record rejects the whole file. Records are merged by id and existing ones are never overwritten, the same as the first-login copy (`importLocal`). A game in progress in the file is resumed if none is running.
- **Accessibility:** rows that act as buttons (score table rounds, stats players) contain a real button so they work from the keyboard; one focus style everywhere; a skip link; the page name in the tab title; results and errors are announced (`role="status"` / `role="alert"`); tables have row and column headers; the card chart has a text alternative. Text colours meet WCAG AA contrast (4.5:1) on every background they are used on, in both themes.

### After the milestones (requested by Erik on 2026-11-12)

- **Delete account:** a red button on the Settings page, with a second step to confirm. The user signs in with Google once more (Firebase requires a fresh sign-in, and it confirms the choice), then all their documents are deleted (`users/{uid}`, its players, their sessions), then the Firebase user, and last the app's access is withdrawn at Google (best effort). A checkbox, on by default, first copies the account's players and sessions to this device, merged by id without overwriting. Erik tried it against the real project on 2026-11-12 and it worked.
- **Delete device data:** signed out, the Settings page has the same kind of red two-step button to delete the players, sessions and settings in `localStorage`. The language and screen choices stay.
- **Updates:** the installed app updates itself. `src/pwa.ts` registers the service worker, checks for a new version on launch, each time the app comes back into view or its window gets focus, and every 30 minutes while it is open, and reloads the page once the new version has taken over. It does not use `registerSW` from the plugin, which stops reloading for updates in a page that has been force-reloaded. Everything but `/assets/` is served with `no-cache`, so the browser always asks whether a page has changed. Scores entered but not yet saved are lost in that reload, which Erik accepted since updates are rare.
- **Bottom actions:** `BottomBar` pins the main action of Home, New session and Change players to the bottom of the screen. A bottom tab bar instead of the menu button was considered and left out; it would take height from the score entry. While there is page content underneath it, the bar gets the surface colour, a top border and a soft upward shadow, so it is plain that it covers content you can scroll to (requested 2026-11-30). On a page that fits, or scrolled to the end, it looks like the page.

### Milestone 9: Swedish translation

Requested by Erik on 2026-11-11: some people will prefer Swedish over English only.

- **Default:** follow the device language. Use Swedish when the first entry in `navigator.languages` starts with `sv`, otherwise English.
- **Changeable:** a language choice on the Settings page (Automatic, English, Svenska). The choice is saved on the device in `localStorage` under `gursch.v1.language` and is not synced, so each device can differ. It must work signed out.
- **Mechanism:** no i18n library. One typed dictionary per language in `src/i18n/` (`en.ts`, `sv.ts`), with `en.ts` defining the `Dictionary` type so a missing Swedish string is a type error. A small `useT()` hook returns the active dictionary, used as `t.home.newSession` or `t.common.rounds(3)`. Strings with numbers are functions and handle plurals in code.
- **Scope:** every user-visible string, including button labels, empty states, error messages, `aria-label`s, chart labels and tooltips, the deal hints in `src/domain/deal.ts` and the formula error messages in `src/domain/formula.ts`. The domain layer should return message keys or codes, not English sentences, so it stays free of UI concerns.
- **Rules page:** add `RULES.sv.md` as a full Swedish version of `RULES.md` and render the one matching the language. Keep the two in step when rules change.
- **Not translated:** the formula variable names (`max_score`, `min_score`, `total`, `players`), stored data, and the house terms. Stored scores are always the numbers 2–14.
- **Cards:** shown as J, Q, K, A in English and Kn, D, K, E in Swedish (`t.common.card`).
- **Formatting:** dates, numbers and percentages use the chosen language's locale instead of the browser default (`src/ui/format.ts`): `sv-SE` for Swedish, and the device's own English locale for English, falling back to `en-GB`. Session names are stored as text when a session is created and are not re-translated.
- **Document:** set `<html lang>` to the active language. The web app manifest stays in English.
- **Testing:** a unit test that both dictionaries have the same keys, and a browser walkthrough of the main flow in Swedish at phone width to catch labels that no longer fit, especially the score entry screen and the stats tiles.

## Online play

Requested on 2026-11-23: play the game itself together, each on their own phone, in lobbies that are shared with a link the way a session is shared.

### Who deals

Changed on 2026-11-30 at Erik's request: so that nobody can, even in theory, see other players' cards, **a Cloud Function deals**. Before that the host's device dealt and could have read every hand.

`functions/src/index.ts` has three callable functions. `claimGuest` is described under "Accounts and friends". `createLobby` makes a lobby with a new code; it refuses an anonymous sign-in, so only Google accounts host. `lobby` takes `{ code, op }` and runs one operation in a Firestore transaction: it reads the lobby and the secret game, applies the operation with `applyOp` from `src/domain/game/lobby.ts`, and writes the lobby, the secret and the hands that changed. It answers `{ ok: true }` or `{ ok: false, problem }`, so a refused move is known at once and there is no acknowledgement round trip. Simultaneous moves (everyone pressing "Ready") are serialised by the transactions.

The operations are `join` (also changes name and avatar), `leave` (yourself, or the host removing someone), `rename`, `seats` and `start` (host only, before the game), `config` (host only, also during the game: a round being played keeps its settings and the change applies from the next one), `act` (a move in the game), `next` (anyone seated; it carries the round number, so two presses deal once) and `end` (host only). `parseOp` checks every request from a device before it is used.

The function runs in `europe-west1` (`REGION` in `src/domain/game/online.ts`, shared by the app and the function). esbuild bundles the domain code into `functions/lib/index.js`; firebase.json runs the build before each deploy. CI does not deploy functions or rules: run `firebase deploy --only functions,firestore` after changing them.

### Firestore

| Document | Holds | Read | Write |
|---|---|---|---|
| `lobbies/{code}` | status, host, members (name, emoji avatar), seating, config, the session with the scores, the public game | anyone with the code | the function |
| `lobbies/{code}/hands/{uid}` | the player's cards, and which of them came in the latest trade | that player | the function |
| `lobbies/{code}/secret/game` | the full game state, including the deck | nobody | the function |
| `lobbies/{code}/emotes/{uid}` | the player's latest emote | anyone with the code | that player; also deleted by the function and by expiry |

- The code is six letters and digits that cannot be confused (no `i l o 0 1`). The link is `/lobby/{code}`.
- When a round ends the function adds it to the session as a normal `Round` (finish, scores, tie-break starter, winner, loser, amount from the formula). Players' ids in that session are their Firebase uids. The function also writes the session to `sessions/{id}`, see "Shared online history".
- Settings the host edits are sent once typing pauses, so a half-written formula is never refused mid-edit.

### Sign-in

Only players signed in with Google can create a lobby, so every online game has an owner. The function enforces it. Players without a Google account are signed in anonymously when they join a lobby (`playerUid()` in `firebase.ts`). An anonymous sign-in never becomes the app's account: the store keeps `user` null and stays on the device's data, and keeps the uid separately as `playerUid`.

### The engine

`src/domain/game/` is pure and fully tested, including a test that plays several hundred random rounds and checks that no card is lost or duplicated and nobody is ever stuck.

- A card is a number 0–51; only its value counts. Suits are shown so cards look like cards.
- `engine.ts` is one round as a state machine with the phases `firstTrade`, `firstDiscard`, `openTrade`, `openVote`, `openTake`, `play`, `over`. `apply(state, player, action, random)` returns the next state or throws a `GameError` with a problem code. `publicView` strips the hands, the new cards (`fresh`), the deck and the secret choices. `tricks` keeps every finished trick of the round, so players can look back at what was played. `lastOpen` keeps the open trade just made (the cards dealt face up and the ones each player took), which everyone saw, until the next open trade is suggested or play starts. `awaiting` lists the players the game is waiting for in any phase. `publicView` also gives the sizes of the deck and the discard pile; the discard pile is only shuffled into a new deck when the deck runs out. A game stored by an older version is filled in by `upgrade` before an action is applied.
- Trades are made as eagerly as possible (2026-12-01, Erik): in the first trade a player's cards go on the discard pile as soon as they pick them, and new cards are dealt in seat order from the starter to each player who has thrown once everyone before them has been dealt (`dealt` lists who has). In an open trade each player's trade is made as soon as they pick, and what they took (`open.taken`) is public at once.
- `trick.ts` holds the trick rules: `checkPlay` and `applyPlay`, and `legalPlays` and `selectable`, which the hand uses so only cards that can be part of an allowed play can be picked (it goes by value, as trying every combination would hang with a large hand).
- The next deal and the money use the same domain code as the scorekeeper (`currentDeal`, `resolveRound`, `roundAmount`).

### The table

`src/ui/online/PokerTable.tsx` draws the players round a card table, clockwise, with this player at the bottom (or the first seat for someone watching). Cards are white like real cards in both themes, with the value in the corner so they stay readable when they overlap.

- Each seat shows the emoji avatar, the name, cards in hand (the score once the round is over), the player's balance in the game so far (2026-12-01, so nobody has to scroll for the standings), and a "starts" tag: before play on the player who starts the round, during play on the starter of the current trick. ("Leader" was renamed to "starts" in the app on 2026-11-30.)
- An amber marker moves from seat to seat behind the name tags to show whose turn it is (in a trick, or the starter choosing the first trade), and bounces while it is your own. The bottom bar then shows "Your turn" on amber, and the play button says "Not your turn" otherwise.
- Cards got in a trade are marked "New" in the hand until the next step of the game: the first trade being chosen, an open trade being suggested, or play starting.
- The starter chooses the first trade by picking the cards to discard (`chooseTrade` carries the cards); the number picked is what everyone trades.
- At the end of a round the winner's seat gets a crown and the loser's a sad face. "Play another round" counts down 5 seconds first, so everyone sees how the round ended (2026-12-01, Erik). Only the app waits; the function does not enforce it.
- When a tie decided the winner or the loser, the tied seats are tagged "won tie", "lost tie" or "tied", and the player who started the last trick "started". `TieBreak.tsx` below the table says who won or lost on the tie-break and why; the score entry uses it too (2026-12-29, Erik).
- While an open trade is voted on, the seat of the player who suggested it has a badge such as "2 🂠 ?". A player who agrees or says no gets a thumb up or down by their seat for 2 seconds. These replaced a notice below the table saying who said no.
- A player who has vetoed open trades has a red no-entry mark on their seat through the first trick, so the others see why play started.
- The turn marker measures the seat it sits behind, so it fits however much the seat shows.
- Sounds (`src/ui/sound.ts`, made with the Web Audio API, no files): a whoosh when cards come into your hand, a snap when cards are played, two low falling notes when a suggested open trade is declined (heard by everyone, before any ping), a ping (and a short vibration) when the game starts waiting for you: your turn in a trick, the first trade to choose or discard for, an open trade to agree to or take from, or "Ready to play" to press (since 2026-12-01, Erik; before that only on your turn). The prompt in the bottom bar is amber whenever the game is waiting for you, with "Your turn" only for a turn of your own. A button at the top of the table turns them off, saved per device under `gursch.v1.sound`.
- The cards a player puts into a trick lie on the felt in front of them, lowest first whatever order they were picked in. The cards leading the trick are outlined. The outline is the only sign of who leads the trick; screen readers get it as text.
- Between tricks the finished trick stays on the table, with the cards that took it outlined, until the next card is played.
- No card is ever see-through (dropped on 2026-12-01 at Erik's request, as overlapping cards showed through each other): cards on the table are not faded, and cards in the hand that cannot be picked are shaded grey.
- Before the first trade (with two cards each, until an open trade or play) each player's face-up card of the deal lies on the felt in front of them. It used to be a small tag on the seat, which was easy to miss.
- During an open trade the cards dealt face up to each player lie in front of them. As soon as a player has chosen, the cards they took lie there instead under a "took 2" or "took none" tag, until the next open trade is suggested or play starts.
- In the steps everyone takes at once (discarding for the first trade, "Ready to play", agreeing to an open trade, taking from one) each seat has a tag below it: amber and pulsing while the player still has to act ("not ready", "choosing", "deciding"), grey while they wait for new cards, and a green tick once done. Asked for on 2026-12-01 because it was not clear who had not pressed "Ready".
- When the next trick is started the cards of the last one go on the discard pile, as shown (`discardPile` in `engine.ts`; 2026-12-29, Erik). They are not in `discardSize`, which counts what can still be drawn.
- The deck lies above the discard pile in the middle, face down, with the number of cards in each. The players' cards lie clear of both, always side by side (spreading them downwards at the sides was tried, and Erik did not like it). Cards make a snap sound as they land on the discard pile.
- On a landscape screen at least 64rem wide (the `wall` variant, `useWide`) the page itself does not scroll (2026-12-29, Erik): the table with the hand below it is on the left, the standings, chart and settle-up beside it, and from 100rem the scores in a third column. A column with more than fits scrolls by itself. The table is sized from the height of the window, not from the bar's current height, so it keeps its size through a round, and its cards are larger when it is. In a low window, or while picking from an open trade, the bar can still cover the bottom of the table. A page asks `Layout` for this width and height with `data-wide`.
- On other screens, below the table the players see the same as people watching a shared session: the standings and the money chart (`SessionStats.tsx`, shared with `SharedPage`), then the scores round by round and the settle-up.
- Tapping a seat or its cards opens a dialog with everything that player has played this round, trick by trick, and which tricks they took.
- With up to eight players everyone but this player and the one opposite sits along the two sides, placed by the outer edge of their seat, with their cards level with their name (Erik, 2026-12-27). With nine or ten there is no room for that, and they sit in an oval. The places are in `LAYOUTS` and `OVAL_CARDS`. Long names at the sides are written smaller on a phone.
- The cards on the table have their own place for each number of players. They are smaller with more than six players, with five or six on a phone or when someone has three cards or more on the table, and with four on a phone when someone has three or more. The hand is a row that overlaps when it does not fit.
- The layout does not jump while playing. The bottom bar keeps fixed room for the prompt, the hand and an error line until the round is over, when it shrinks to show more of the table, and within a phase its buttons stay in place and are disabled when there is nothing to do, instead of appearing and disappearing. Notices sit below the table so they never push it down.

- The settings button at the top of the table shows everyone the deal and money settings in use, and what changes from the next round (`Rules.tsx`). When the host changes them, the others get a notice with what changed, which stays until they dismiss it. The settings last seen are saved per device under `gursch.v1.seenRules`, so a change made while the app was closed is not missed. The notice lies on top of the page, as nothing may push the table down.

### The table in 3D

Built on 2026-12-29 at Erik's request. On a wide screen (`useWide`) a "3D table" button switches between the flat table and one in 3D, at the online table (playing or watching) and on the shared live view. It is off by default and saved per device under `gursch.v1.table3d`. Phones always get the flat table.

- `src/ui/table3d/` holds it. `scene.ts` is the three.js scene and knows nothing of the game or React: it is given what lies where (`Scene3D` in `types.ts`) and works out how each card moves there. `PokerTable3D` and `LiveTable3D` turn a game or a session into that, and lay the names over it.
- This player's hand is a fan at the bottom of the picture, in more rows when it is large, and the cards of an open trade are picked on the felt. The other hands are drawn from the back, with only the number of cards known.
- The names, tags, votes, emotes and celebrations are the same HTML as on the flat table, so both show the same. The scene sets CSS variables with the place of each seat (`seatAt`).
- Cards can be picked with the keyboard and a screen reader through hidden buttons.
- The number of cards in the piles is written by them only until play starts (Erik).
- Dragging the table turns the view and a double click turns it back. The turn is a pool of light on the felt.
- The cards on the felt have a very large value in the corner, unlike the ones in the hand, as the others' cards were hard to read (Erik). Pointing at a player's cards brings them closer.
- `room.ts` is the table and the room: a high stakes table on a stage with a rope round it, and a crowd on stands all the way round (Erik). The materials and the chairs are photographed or modelled from real ones (Poly Haven, CC0), 2 MB in `public/table3d/`. They are fetched after the table is shown, which has plain colours until then, and also if they cannot be fetched. The crowd is painted in code, already blurred, so nobody in it has features. Nothing lies on the table but cards and chips.
- Each player's balance lies beside them in chips (`chips.ts`): black for what they have won, red for what they owe, with the value printed on each (Erik).
- The names are on boards standing behind each player's cards, drawn in the picture, so the cards look like theirs (Erik). They have only the symbol and the name: green on the player's turn, grey when they are out of the trick. The board and the cards of a player are turned the same way and lie outside the edge of the table (`holding` in `scene.ts`), so that nothing cuts into anything else. The tags and what can be clicked are still HTML on top (`Seat` with `bare`).
- A card played takes 0.75 seconds instead of 0.3, so it can be followed (`PLAY_MS`). `usePlayback`, the sounds and the celebrations wait for it.
- `lens.ts` adds contact shadows, glow, a blurred background, white balance and grain. It is our own, as three.js only has contact shadows for WebGPU.
- It is always drawn with every effect and at least two pixels for each of the page's in both directions, also while things move. Dropped frames on a slow computer are preferred to a less sharp picture (Erik).
- `/test/table` in the dev server is a whole game against bots without a server, for working on the table. It is not in the build. `?players=`, `?cards=`, `?rounds=` (already played) and `?watch` set it up.
- It is drawn only while something moves. With "reduce motion" on, cards are simply where they should be.
- three.js is a chunk of its own (`Canvas3D`), left out of the offline cache. When it cannot be loaded, or there is no WebGL, the flat table is shown with a line saying so.

### Playing back the cards

Built on 2026-12-26, so it is easier to follow who is playing and whose turn it is. When players have no choice the engine plays for them, so the whole last trick can arrive in one update.

- `framesBetween` in `playback.ts` works out the plays between two updates, in order, from the public game alone. The function sends nothing extra. `usePlayback` shows them one at a time.
- A card slides from the player's seat to its spot in 0.3 seconds, and the player's own from their hand below the table. The turn marker moves once the card has landed.
- The table is a moment behind the game, and everything else on the page waits for it: the hand, the buttons, the prompt and the ping, and at the end of the round the crown, the scores and the amount owed. The player's buttons used to act at once, but then the cards that could be picked gave away the card still on its way (2026-12-29, Erik).
- Opening the page, or coming back to it, shows the game as it is. The same goes when updates have been missed.
- With "reduce motion" on, nothing slides, but the plays still come one at a time.
- A doffel, troffel or foffel that takes the lead is celebrated once its cards have landed (`SetEffects.tsx`), growing with how rare it is: a few stars round the cards for a doffel, more stars and the name across the table for a troffel, and stars over the whole table and a fanfare for a foffel or larger. The table does not shake (Erik did not like it). Equal cards that do not take the lead, such as two threes given away, are not celebrated. Nothing waits for it, except plays that follow by themselves. With "reduce motion" on only the name is shown.

### Emotes

Built on 2026-12-26. A player can send one of 16 emotes from a button in the corner of the table: eight emojis for banter, and eight of the game's own with **Gurka**, a cucumber, as that is another name of the game (added 2026-12-26). It shows in a bubble above their seat for 3 seconds, for everyone at the table, people watching the lobby, and the shared live view.

- They are written by the devices straight to `lobbies/{code}/emotes/{uid}`, not through the function, so they are quick. Firebase has no way to send something to other browsers without writing it, and a separate messaging service was not thought worth it (Erik, 2026-12-26).
- Nothing is kept on purpose. Each player has one document, which the next emote overwrites and the sender's app deletes after the 3 seconds. If the app is closed before that, the last emote is deleted when the player opens the table again, when the game ends, or by Firestore's own expiry, usually within a day (`firestore.indexes.json`), whichever comes first.
- An emote sent without a connection is dropped, never sent late.
- The rules check that the sender has a seat, that the game is on, that the emote is on the list, and that a second has passed. The list is in both `emotes.ts` and `firestore.rules`, and a test checks that they match.
- Gurka is drawn as SVG in `Gurka.tsx`, on a 64-unit square with thick outlines, as it is mostly seen small. To add one, put its name in `emotes.ts` and `firestore.rules`, draw it, name it in both dictionaries and deploy the rules.
- What was sent before the page was opened, or while it was offline, is not shown.
- No chat, and no ready-made phrases (Erik): the keyboard would cover the hand, and players are usually in the same room or on a call.

### How the app reads the rules

Where `RULES.md` leaves something open, the app does the following. These are listed for players in the "Playing online" section of `RULES.md`.

- A weak hand can be thrown only while the leader is choosing the first trade, so not in rounds of one or two cards. The new hand has no face-up card.
- The open trade phase lasts until everyone has pressed "Ready to play". Anyone can suggest open trades, one at a time. Each number of cards can be suggested once until an open trade is made (`suggested`), so the same trade is not asked for over and over (2026-12-01, Erik). A suggested trade can be at most the cards in a hand, and no more than the deck can give everyone.
- A refused open trade leaves everyone who was ready still ready. After an open trade is made everyone has to say again that they are ready.
- Once ready, a player can veto open trades (`veto`, 2026-12-01, Erik): no more can be suggested in that round (`vetoedBy`). We chose blocking suggestions over refusing each one automatically, as it ends the open trade phase at once and nobody waits on votes that cannot pass. Since 2026-12-29 (Erik) a veto also starts play at once, without waiting for the others to be ready, as there is nothing left to suggest. A trade already suggested is voted on as usual; a player who wants it gone says no.
- The deck is shuffled, and when it runs out the discard pile is shuffled to make the new deck, with the cryptographic generator of the function's runtime (`randomInt` from `node:crypto`) driving a Fisher–Yates shuffle. Nothing is shuffled on a device.
- The face-up card of the deal is shown on the table in front of the player until the first trade is chosen, or with two cards each until an open trade is made or play starts. After that players have to remember it. The cards each player took in an open trade are shown until the next open trade is suggested or play starts.
- Playing more cards than the trick requires is only allowed as a set that matches or beats the bar. Since 2026-11-30 (Erik) this includes a top-up by a player still in the trick: the set raises the bar and the trick to the cards that player has then put in. A player who is out cannot raise. A trick takes at most four cards per deck from each player (`maxSet`), as that is the largest finish.
- Mixed cards that all match or beat the bar keep the player in the trick but neither take the lead nor raise the bar (changed 2026-11-30 after Erik's game: an 8 and a 10 on two 7s left the doffel leading).
- A top-up that matches or beats the bar takes the lead and its value becomes the bar. A player who is out still follows the rule when topping up but cannot take the lead.
- If the deck and discard pile run out while tied players draw for the leader, the first of them in seat order leads.
- With one card each there is no trade, but everyone looks at their card and presses "Ready to play". Then all the cards are played, and shown one player at a time (since 2026-12-26; see "Playing back the cards").
- When the cards a player must play are their whole hand, such as their last card, the app plays them without asking (`playForced` in `engine.ts`).

### Shared online history

Built on 2026-12-26. An online game is one session document that everyone who was seated has in their history. No friendship is needed: each player joined the lobby themselves, and the server dealt the cards and recorded the scores.

- The function creates `sessions/{id}` when the game starts, with the host as `ownerUid` and the uid of everyone seated in `participants`, and updates its rounds, settings and end in the same transaction as the lobby (`historyRecord` and `historyUpdate` in `lobby.ts`). It never touches `shared` after that.
- The app shows the sessions where `participants` contains the user.
- Guests' anonymous uids are in `participants` too, so that their games can follow them once a guest can be upgraded to an account.
- Nobody can edit the rounds of an online game, not even the host. The host can delete it, also while it is being played, and it is then gone for everyone. The game itself goes on.
- Deleting an account deletes the games it hosted for everyone. Games hosted by others stay with them.
- A backup, and the copy kept when deleting an account, holds only the user's own games. An online game in it becomes an ordinary session, since only the server can vouch for its scores.

### Not built yet

- Changing the seating or overriding the next deal between rounds, and players joining or leaving once the game has started. The host can end the game and start a new lobby.
- Removing old lobbies. They hold names and scores only.

## Game names

Built on 2026-12-26. A game can have a name, such as "Weekend in Berlin". It is optional: `name` is empty otherwise, and the game goes by its date (`titleOf` in `format.ts`).

- It is entered when starting a table game or creating a lobby. The host can change it in the lobby until the game starts (`rename`).
- After that the owner can rename the game on its session page at any time, also an online one. For those the rules let the owner change `name` and `shared` and nothing else, and the function leaves both alone.
- The history has a search over names, players and dates. Every word has to match. It applies to the stats too, so several games can be looked at together. It is kept in the URL as `?q=`.

## Accounts and friends

Planned with Erik on 2026-12-26. Signing in stays optional: keeping score works without it, and guests can join lobbies. Google is the only way to sign in for now. The database can be wiped, so no migrations are needed.

1. **Shared online history** — built, see "Shared online history" above.
2. **Accounts** — built on 2026-12-26:
   - *Guest upgrade.* Signing in on a device where the user has played as a guest links the anonymous user to Google (`signIn` in `firebase.ts`). The uid stays the same, so past online games and a seat in a running game follow. When that Google account has been used in the app before, the function `claimGuest` moves the guest's games to it instead: it replaces the guest's uid in every lobby, hand and session (`claim.ts`), also in the middle of a game. The guest makes the request with a token of the account, so whoever asks holds both sign-ins, and the app switches account only once the move is done. A table where the account already has a seat is left alone.
   - The lobby suggests signing in before joining, and again when the game is over.
   - *Google is only for signing in.* The app never reads the name, email or picture of the Google account: `User` in `firebase.ts` is a uid and whether it is a guest, nothing more. So nothing can leak, and another way of signing in can be added without touching the rest.
   - *Display name and picture*, entered in Settings and stored as `displayName` and `avatar` in the user's settings. Both start empty. The display name is never filled in as a lobby name.
   - *Add myself to a table game.* "Add me" in the seating makes a saved player with the display name and picture and links it to the account (`uid` on `Player`). Without a display name it asks for one first. Changing the name or picture in Settings also changes that player, unless it has its own.
   - *One person in stats.* `asSavedPlayers` puts online games under the saved player's id when stats are computed. Nothing stored changes. Stats for one online game still show the lobby names.
3. **Friends** — a possible future improvement, not being worked on (Erik, 2026-12-26). The idea so far:
   - It would do two things: put table games in each other's history, and show your own nickname for a friend in online games and stats.
   - Friends are added only in a lobby, both signed in with Google. One request per person per lobby, and it can be repeated in the next one.
   - A table game shows up for a player only if they are friends with whoever keeps the score. The player's own account decides, so nobody can put a game in a stranger's history. A switch per friend turns it off, and a single game can be hidden.

Names, which must stay separate:

| Name | Set by | Seen by |
|---|---|---|
| Lobby name | the player, anew for each game | everyone who can see that game; saved with it for good |
| Nickname and picture | each user, for their own saved players | only that user; never replaced by, or revealed to, the friend |
| Display name | the player, once | friends, where they have no nickname for them |

Picking a new silly lobby name every time is part of the fun, so nothing may fill it in from an account or replace it. Table games have no name per game: they use the saved players.

## Firebase setup

The app is local-only until a Firebase project is configured. All SDK code is in `src/data/firebase.ts`, loaded with a dynamic import.

1. Create a Firebase project and add a web app.
2. Authentication: enable the Google provider, and the Anonymous provider for online play.
3. Firestore: create the database in production mode.
4. Copy `.env.example` to `.env` and fill in the web app's `firebaseConfig` values. Restart the dev server.
5. Install the CLI (`npm i -g firebase-tools`), run `firebase login` and `firebase use --add`.
6. Upgrade the project to the Blaze plan (needed for Cloud Functions), run `npm ci --prefix functions`, and deploy the rules and the dealer with `firebase deploy --only firestore,functions`.
7. Deploy the site with `npm run build` and `firebase deploy --only hosting`.

The live site is https://gursch.io. GitHub Actions deploys it on every push to `main` and deploys a preview for every pull request (`.github/workflows/`). The Firebase web config is committed in `.env` so CI can build; it is public by design. Firestore rules and the function are not deployed by CI: run `firebase deploy --only firestore,functions` after changing them. `.github/workflows/test.yml` type-checks, tests and builds every push to `main` and every pull request, including ones from forks.

When hosting on a domain other than the Firebase ones, add it under Authentication > Settings > Authorized domains.

### Local development with emulators

The Firebase Emulator Suite runs Auth and Firestore on the device, so signed-in features can be developed without the real project. It needs Java 21 or newer.

0. With Nix, `nix develop` gives a shell with Node 22 and Java 21 (`flake.nix`); the Firebase CLI is the project's own from `node_modules/.bin`. Run `npm ci` and `npm ci --prefix functions` once. `npm run typecheck` also checks `functions/`.
1. `npm run emulators` builds the function and starts Auth (9099), Firestore (8180), Functions (5001) and the emulator UI at http://localhost:4000. It uses the project id `demo-gursch`. Ids starting with `demo-` never reach a real project, and no `firebase login` is needed. Data is saved to `.emulator-data/` (gitignored) on exit and loaded on the next start.
2. `npm run functions:watch` in another terminal rebuilds the function on every change, and the emulator reloads it.
3. `npm run dev:emulator` starts Vite in the `emulator` mode. `.env.emulator` overrides `.env` with the demo project and sets `VITE_USE_EMULATORS=true`, which makes `src/data/firebase.ts` and `src/data/online.ts` connect to the emulators.

`npm run dev` still uses the real project. The Firestore emulator loads `firestore.rules` and reloads it on save, and the emulator UI's Requests tab shows which rule allowed or denied each request. Google sign-in opens the emulator's fake account picker. Use two browser windows with different accounts to test sharing. Revoking the Google token on account deletion goes to the real Google and fails without harm.

## Decisions

These are assumptions made while planning. Change the plan and `RULES.md` if any is wrong.

All of these are confirmed by Erik. Do not reopen them without asking.

1. Money goes from the round's loser to the round's winner only.
2. In a tie, the leader of the last trick is closest, distance is counted clockwise only, and the furthest tied high score loses.
3. Shared links can be opened without logging in. Only the owner needs an account.
4. A doffel, troffel or foffel finish is entered as one sum per player, not card by card.
5. Dofflar, trofflar and fofflar played during a round are not recorded, only the kind of finish.
6. Sessions have no score target and end manually.
7. The app is offered in English and Swedish, defaulting to the device language and changeable by the user. This replaces the earlier English-only decision.
8. Online play (2026-11-23): players without an account sign in anonymously, and all the rules are played. See "Online play". Since 2026-11-30 a Cloud Function deals instead of the host's device.
9. Online history (2026-12-26): everyone signed in who played has the game in their history. Its rounds cannot be edited, and deleting it deletes it for everyone. See "Accounts and friends" for what comes next.

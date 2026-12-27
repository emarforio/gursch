# Gursch

A scorekeeper for the card game Gursch, which can also run the game online with each player on their own device. Live at [gursch.io](https://gursch.io). See `RULES.md` for the rules and `PLAN.md` for how it is built.

## Run locally

```sh
npm ci
npm ci --prefix functions
npm run dev        # against the real Firebase project
npm test
```

To work offline from the real project, use the Firebase emulators (needs Java 21; `nix develop` provides it):

```sh
npm run emulators       # terminal 1
npm run dev:emulator    # terminal 2
```

## Deploy

The site deploys itself: every push to `main` goes live, and every pull request gets a preview. Firestore rules and the Cloud Function do not, so after changing them run:

```sh
npx firebase deploy --only firestore:rules,functions
```

# Bisca

The Portuguese card game Bisca (3-card hand), played in the browser against
computer players: the plain game for 2 players, and for 4, in teams, its Brazilian
variant Bisca Mineira, described at [jogarbisca.com.br](https://jogarbisca.com.br): a match
to 4 game points, with knocking for hearts, the 2 of trumps exchange, bonuses
and partners showing each other their hands.

**Play:** https://wigny.github.io/bisca/

A static page with no build step: plain JavaScript modules, with
[Preact](https://preactjs.com) and [htm](https://github.com/developit/htm)
loaded from a CDN. Online play between friends, peer to peer, is planned.

The interface is in English, Portuguese or Spanish, following the browser; its text
is in `src/i18n.js`.

The rules as played here: [English](src/rules/en.md), [português](src/rules/pt.md),
[español](src/rules/es.md). The game shows these same files.

## Develop

```sh
mise install   # Node
npm install    # type definitions and a local server
npm start      # http://localhost:8000
npm test
```

The rules live in `src/rules.js` and `src/mineira.js`, apart from the UI, and
are tested with simulated games. When they change, update their text in
`src/rules/`, in every language.

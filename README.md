# Bisca

The Portuguese card game Bisca (3-card hand), played in the browser against computer players or online with friends: the plain game for 2 players, and for 4, in teams, its Brazilian variant Bisca Mineira, described at [jogarbisca.com.br](https://jogarbisca.com.br): a match to 4 game points, with knocking for hearts, bonuses and partners showing each other their hands. With 2 players, the table counts the games each has won, for as long as both stay. In both, the 2 of trumps can be exchanged for the trump card.

**Play:** https://wigny.github.io/bisca/

A static page, in JavaScript with [Preact](https://preactjs.com), built with [Vite](https://vite.dev). [TypeScript](https://www.typescriptlang.org) checks the types, written in JSDoc comments.

## Online play

After giving your name, which your browser remembers, you are in a lobby of your own. There you can change it, and send a link to friends for them to join you. How many are there when you start decides the game: one plays Bisca for 2 against the computer; two, against each other; three or four play Bisca Mineira, where you choose your partner, with the computer as the fourth if needed. Whoever comes later waits, and can play once you go back to the lobby after a game.

Nobody's browser has the cards of the others, not even the host's. All players shuffle the deck together, each locking the cards with keys of their own, so that a card can only be seen by who drew it, once the others hand over their keys to it. Each browser also checks every move, and the deal stops if one is not allowed. At the end, all reveal every card, to check that the deck was right, and compare all that was played: the deal only counts once all did, and agree. The library [secret-deck](https://github.com/Wigny/secret-deck) does all of it; [`src/online/deal.js`](src/online/deal.js) only tells it who may see each card, from the rules.

When the computer plays, its cards are in the browser of its partner, who could look at them with the developer tools. No opponent can, not even the host.

It cannot keep friends from telling each other their cards, nor tell who somebody really is. If someone leaves during a deal, nobody else can play their cards. And nobody has audited it: do not play for money.

The host's browser only tells who is at the table, where they sit and when a deal starts. The others refuse a score that does not follow from the deal before. A deal that cannot go on, or does not count, is dealt again. So a bad loser can void a deal, or hold it back by not checking its cards, until all agree on how it ended, but not win it: the host can then go back to the lobby.

If someone disconnects, the game waits for them to open the link again, in the same browser, which keeps their cards. That goes for the host too. Nobody has to wait for ever: the host can cancel the game and go back to the lobby. Without the host the game cannot go on, but anyone can open a new table in the same room.

Before a game, nobody has to wait for the host either: whoever opens the link and does not find one can wait, or open a new table in the same room. Everyone else waiting joins it, and the same link then leads there.

While in another tab or app, the host is notified of who joins, and guests of when the game starts or, if they came during one, ends, if they allow it: the browser asks the host when they invite friends, and guests with a button where they wait. The page itself notifies them, as there is no server to: it must stay open, and phones may put it to sleep after a while in the background. On an iPhone, it must first be added to the home screen.

Turn on your microphone with the button in the corner to talk to everyone there, opponents included. Voices go from browser to browser in the same way as the game.

Or write to them: the chat button is next to it. A new message shows under it for a moment, and it counts those not read yet. Everyone in the room reads them, opponents and those who wait included, and nobody keeps them: whoever comes later, or reloads the page, does not have the earlier ones.

[Trystero](https://github.com/dmotz/trystero) connects the browsers. Where a network does not let them connect directly, such as one with a strict firewall, what they send goes through a relay (TURN) server of [Metered](https://www.metered.ca/stun-turn), encrypted, so that it cannot see cards, read messages or hear voices. Its free plan has a monthly limit: past it, those networks may not connect. All who play must reach each other, not just the host: the game waits, and tells who, while two of them cannot.

## Without internet

Once opened, the page also opens without internet, for playing against the computer: `src/sw.js` keeps a copy of it in the browser. Playing with friends still needs internet.

The interface is in English, Portuguese or Spanish, following the browser; its text is in `src/ui/i18n.js`.

The rules as played here: [English](src/rules/en.md), [português](src/rules/pt.md), [español](src/rules/es.md). The game shows these same files.

For who has never played, "Learn to play", in the lobby while on your own, is a real game for 2 against the computer (`src/ui/lesson.jsx`), with a coach (`src/game/coach.js`) who explains each thing the first time it happens. Each card also shows what it would do.

## Develop

```sh
mise install   # Node
npm install
npm start      # http://localhost:8000
npm test       # checks types, builds the site into dist/, and tests it
```

The rules live in `src/game/rules.js` and `src/game/mineira.js`, apart from the UI, and are tested with simulated games. When they change, update their text in `src/rules/`, in every language, and check what the coach says, in `src/ui/i18n.js`.

Every game, local or online, is a `Session` (`src/online/session.js`): the people and bots at a table, in the host's browser, without UI or network. `Hosting` (`src/online/host.js`) connects it to the room: it tells each guest the table and passes the deal on. A guest has a `GuestSession` (`src/online/guest.js`), with their own copy of the deal. None of them knows of the UI, and of the network only that they send text to an id, so they are tested together in Node (`test/guest.test.js`). `src/online/net.js` is the only module that knows how browsers connect, so another provider can replace Trystero there.

The username and password of the TURN server come from the variables `TURN_USERNAME` and `TURN_CREDENTIAL` of the repository, in GitHub Actions, when the site is deployed. Anyone can read them in the page, so use a free plan without a payment card. Without them, as in development, there is no TURN server. To try one there, set `VITE_TURN_USERNAME` and `VITE_TURN_CREDENTIAL`.

To play online against yourself, open the link in a private window: two tabs of the same browser are the same person, so only one of them can be at a table.

The table is drawn in perspective with CSS alone. `style.css` lays it out in card widths from the middle of the table, and `poseOf()` in `src/ui/flight.js` works out how a card lies there, for it to fly from one place to another.

`npm test` includes the built page itself, clicked through in Chrome. Games between several people run in it too, over the real network code (`test/online.test.js`). To use another Chromium, give its path in `CHROMIUM_PATH`.

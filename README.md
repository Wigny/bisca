# Bisca

The Portuguese card game Bisca (3-card hand), played in the browser against computer players or online with friends: the plain game for 2 players, and for 4, in teams, its Brazilian variant Bisca Mineira, described at [jogarbisca.com.br](https://jogarbisca.com.br): a match to 4 game points, with knocking for hearts, bonuses and partners showing each other their hands. With 2 players, the table counts the games each has won, for as long as both stay. In both, the 2 of trumps can be exchanged for the trump card.

**Play:** https://wigny.github.io/bisca/

A static page, in JavaScript with [Preact](https://preactjs.com), built with [Vite](https://vite.dev). [TypeScript](https://www.typescriptlang.org) checks the types, written in JSDoc comments.

## Online play

"Play with friends" asks for a name, if there is none yet, and lists the open tables, to join one or open another. Each has a link of its own, which "Invite friends" shares.

Up to 4 people sit at a table, and what they play depends on how many they are: 2 play Bisca, and 4 play Bisca Mineira, in pairs. With 3, the computer is the fourth. The screen shows who sits where: partners face each other, and anyone can tap an opponent to have them as their partner instead, until someone is ready. Once all say that they are ready, the game starts, 3 seconds later. Nobody else can join until it is over.

Nobody's browser has the cards of the others, not even the host's. All players shuffle the deck together, each locking the cards with keys of their own, so that a card can only be seen by who drew it, once the others hand over their keys to it. Each browser also checks every move, and the deal stops if one is not allowed. At the end, all reveal every card, to check that the deck was right, and compare all that was played: the deal only counts once all did, and agree. The library [secret-deck](https://github.com/Wigny/secret-deck) does all of it; [`src/online/deal.js`](src/online/deal.js) only tells it who may see each card, from the rules.

When the computer plays, its cards are in the browser of its partner, who could look at them with the developer tools. No opponent can, not even the host.

It cannot keep friends from telling each other their cards, nor tell who somebody really is. And nobody has audited it: do not play for money.

One of the browsers, the host's, tells who is at the table, who plays with whom and when a deal starts. It is that of whoever opened the table, which closes when they leave, after asking them if someone else is there. The others refuse a score that does not follow from the deal before. A deal that cannot go on, or does not count, is dealt again. So a bad loser can void a deal, or hold it back by not checking its cards, until all agree on how it ended, but not win it: anyone can then go back to the table.

If someone disconnects, or reloads the page, the game waits a minute for them to come back, in the same browser, which keeps their cards. After that, or at once if they quit, it ends: nobody else can play their cards.

Anyone can see the open tables, and join one with a free place. What is written or said at a table is only sent to those at it. Browsers connect directly, from the moment one goes to play with friends, so they know each other's IP address.

Whoever is in another tab or app is notified of who comes to their table, and of its game starting, if they allow it: the browser asks as they invite friends, and a button offers it while they wait for the others to be ready. The page itself notifies them, as there is no server to: it must stay open, and phones may put it to sleep after a while in the background. On an iPhone, it must first be added to the home screen.

Turn on your microphone with the button in the corner to talk to everyone there, opponents included. Voices go from browser to browser in the same way as the game.

Or write to them: the chat button is next to it. A new message shows under it for a moment, and it counts those not read yet. Everyone at the table reads them, opponents included, and nobody keeps them: whoever comes later, or reloads the page, does not have the earlier ones.

[Trystero](https://github.com/dmotz/trystero) connects the browsers. Where a network does not let them connect directly, such as one with a strict firewall, what they send goes through a relay (TURN) server of [Metered](https://www.metered.ca/stun-turn), encrypted, so that it cannot see cards, read messages or hear voices. Its free plan has a monthly limit: past it, those networks may not connect. All who play must reach each other, not just the host: the game waits, and tells who, while two of them cannot.

## Without internet

Once opened, the page also opens without internet, for playing against the computer: `src/sw.js` keeps a copy of it in the browser. Playing with friends still needs internet.

The interface is in English, Portuguese or Spanish, following the browser; its text is in `src/ui/i18n.js`.

The rules as played here: [English](src/rules/en.md), [português](src/rules/pt.md), [español](src/rules/es.md). The game shows these same files.

For who has never played, "Learn how to play", where the page opens, is a real game for 2 against the computer (`src/ui/lesson.jsx`), with a coach (`src/game/coach.js`) who explains each thing the first time it happens. Each card also shows what it would do.

## Develop

```sh
mise install   # Node
npm install
npm start      # http://localhost:8000
npm test       # checks types, builds the site into dist/, and tests it
```

The rules live in `src/game/rules.js` and `src/game/mineira.js`, apart from the UI, and are tested with simulated games. When they change, update their text in `src/rules/`, in every language, and check what the coach says, in `src/ui/i18n.js`.

Every game, local or online, is a `Session` (`src/online/session.js`): the people and bots at a table, in the host's browser, without UI or network. What happens by itself after a while is there too, with how long it takes (`CLOCK_MS`). `Hosting` (`src/online/host.js`) connects it to the room: it tells each guest the table and passes the deal on. A guest has a `GuestSession` (`src/online/guest.js`), with their own copy of the deal. A `Member` (`src/online/member.js`) is either, and turns from one into the other. None of them knows of the UI, and of the network only that they send text to an id, so they are tested together in Node (`test/guest.test.js`, `test/member.test.js`). `src/online/net.js` is the only module that knows how browsers connect, so another provider can replace Trystero there.

The username and password of the TURN server come from the variables `TURN_USERNAME` and `TURN_CREDENTIAL` of the repository, in GitHub Actions, when the site is deployed. Anyone can read them in the page, so use a free plan without a payment card. Without them, as in development, there is no TURN server. To try one there, set `VITE_TURN_USERNAME` and `VITE_TURN_CREDENTIAL`.

To play online against yourself, open the link in a private window: two tabs of the same browser are the same person, so only one of them can be at a table.

The table is drawn in perspective with CSS alone. `style.css` lays it out in card widths from the middle of the table, and `poseOf()` in `src/ui/flight.js` works out how a card lies there, for it to fly from one place to another.

`npm test` includes the built page itself, clicked through in Chrome. Games between several people run in it too, over the real network code (`test/online.test.js`). To use another Chromium, give its path in `CHROMIUM_PATH`.

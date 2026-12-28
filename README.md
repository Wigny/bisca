# Bisca

The Portuguese card game Bisca (3-card hand), played in the browser against
computer players or online with friends: the plain game for 2 players, and for 4, in teams, its Brazilian
variant Bisca Mineira, described at [jogarbisca.com.br](https://jogarbisca.com.br): a match
to 4 game points, with knocking for hearts, bonuses and partners showing each other
their hands. In both, the 2 of trumps can be exchanged for the trump card.

**Play:** https://wigny.github.io/bisca/

A static page, in JavaScript with [Preact](https://preactjs.com), built with
[Vite](https://vite.dev). [TypeScript](https://www.typescriptlang.org) checks the
types, written in JSDoc comments.

## Online play

After giving your name, you are in a lobby of your own, and can send a link to
friends for them to join you. How many are there when you start decides the game:
one plays Bisca for 2 against the computer; two, against each other; three or
four play Bisca Mineira, where you choose your partner, with the computer as the
fourth if needed. Whoever comes later waits, and can play once you go back to the
lobby after a game.

Nobody's browser has the cards of the others, not even the host's. All players shuffle
the deck together, each locking the cards with keys of their own, so that a card can
only be seen by who drew it, once the others hand over their keys to it. Each browser
also checks every move, and the deal stops if one is not allowed. At the end, all reveal
every card, to check that the deck was right, and compare all that was played: the deal
only counts once all did, and agree. The library
[secret-deck](https://github.com/Wigny/secret-deck) does all of it;
[`src/deal.js`](src/deal.js) only tells it who may see each card, from the rules.

When the computer plays, its cards are in the browser of its partner, who could look at
them with the developer tools. No opponent can, not even the host.

It cannot keep friends from telling each other their cards, nor tell who somebody
really is. If someone leaves during a deal, nobody else can play their cards. And nobody
has audited it: do not play for money.

The host's browser only tells who is at the table, where they sit and when a deal starts.
The others refuse a score that does not follow from the deal before. A deal that cannot go
on, or does not count, is dealt again. So a bad loser can void a deal, or hold it back by
not checking its cards, until all agree on how it ended, but not win it: the host can
then go back to the lobby.

If someone disconnects, the game waits for them to open the link again, in the
same browser, which keeps their cards. That goes for the host too. Nobody has
to wait for ever: the host can cancel the game and go back to the lobby. Without the
host the game cannot go on, but anyone can open a new table in the same room.

Before a game, nobody has to wait for the host: whoever opens the link and does not
find one takes over the room, and the same link then leads to them.

Turn on your microphone with the button in the corner to talk to everyone there,
opponents included. Voices also go directly from browser to browser.

[Trystero](https://github.com/dmotz/trystero) connects the browsers. There is no
relay (TURN) server, so some networks, such as those with strict firewalls, may
not connect. All who play must reach each other, not just the host: the game waits, and
tells who, while two of them cannot.

## With an AI

An AI assistant can play too, at the same tables, through an
[MCP](https://modelcontextprotocol.io) server that runs on your computer. It needs
Node 22 or later. Add it to your MCP client, such as Claude Code:

```sh
claude mcp add bisca -- npx -y --allow-git=all github:wigny/bisca
```

or, in the settings of most others:

```json
{ "mcpServers": { "bisca": { "command": "npx", "args": ["-y", "--allow-git=all", "github:wigny/bisca"] } } }
```

`--allow-git=all` is for npm 12, which otherwise refuses the library that shuffles the
cards, as it comes from GitHub too.

Then send the assistant the link to your table, or ask it to open one and give you
the link. It plays as a browser does: it connects directly to the others, shuffles and
checks the cards with them, and has nobody else's. When it is the host, the game waits
whenever the server on your computer is not running. After a restart, it can go back to its
last table, with its cards. If it has the computer for a partner, it is not shown its
cards. It does not use voice.

It keeps who it is, and that table with the keys to its cards, in a folder for `bisca`
where your system has the data of applications, or in the one that `BISCA_DATA` names.
`BISCA_RELAYS` can name other Nostr relays, separated by commas; they must have some in
common with those the page uses. `BISCA_SITE` is the page that the links of its own tables
lead to, if not the usual one.

## Without internet

Once opened, the page also opens without internet, for playing against the computer:
`src/sw.js` keeps a copy of it in the browser. Playing with friends still needs
internet.

The interface is in English, Portuguese or Spanish, following the browser; its text
is in `src/i18n.js`.

The rules as played here: [English](src/rules/en.md), [português](src/rules/pt.md),
[español](src/rules/es.md). The game shows these same files.

For who has never played, "Learn to play", in the lobby while on your own, is a real game for 2
against the computer (`src/lesson.jsx`), with a coach (`src/coach.js`) who explains
each thing the first time it happens. Each card also shows what it would do.

## Develop

```sh
mise install   # Node
npm install
npm start      # http://localhost:8000
npm test       # checks types, builds the site into dist/, and tests it
```

The rules live in `src/rules.js` and `src/mineira.js`, apart from the UI, and
are tested with simulated games. When they change, update their text in
`src/rules/`, in every language, and check what the coach says, in `src/i18n.js`.

Every game, local or online, is a `Session` (`src/session.js`): the people and
bots at a table, without UI or network. `src/net.js` is the only module that
knows how browsers connect, so another provider can replace Trystero there.
`src/deals.js` runs a deal in the browser of anyone who plays in it, host or guest.

The MCP server (`src/mcp/`) shares all of these with the page. `src/mcp/table.js` does
what `src/host.jsx` and `src/guest.jsx` do, without a page, and `src/mcp/deals.js` what
`src/deals.js` does: when the way people talk changes in one, change it in the other.
To try it, have an MCP client run `node src/mcp/main.js`.

To play online against yourself, open the link in a private window: two tabs of
the same browser are the same person, so only one of them can be at a table.

The table is drawn in perspective with CSS alone. `style.css` lays it out in card
widths from the middle of the table, and `poseOf()` in `src/ui.jsx` works out how a
card lies there, for it to fly from one place to another.

`npm test` includes the built page itself, clicked through in Chrome.
Games between several people run in it too, over the real network code (`test/online.test.js`), and with the MCP server (`test/mcp.test.js`). To use another
Chromium, give its path in `CHROMIUM_PATH`.

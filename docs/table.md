# A table without a dealer

Design of a library for card games between browsers, with no server and no host:
no player holds the deck, and each one checks all the others. Not built yet; a
prototype has played whole deals of Bisca and Bisca Mineira with it.

## The idea

The game never deals with keys, messages or turns to shuffle. It answers one
question: **who may see which card now?** The library compares the answer with what
each player can already open, and sends the missing keys.

So drawing a card is moving it to a hand, turning up the trump card is letting
everyone see it, and partners showing their hands is letting each see the other's.

## What a game provides

```js
const bisca = {
  faces,                        // Every card, by name: 'A♥', '7♥'…
  setup(deck),                  // The state, from the shuffled cards, all face down.
  turn(state),                  // The seat to play, { shuffle: cards }, or null once over.
  sees(state, seat),            // The cards that this seat may see now.
  play(state, seat, move),      // Changes the state, or throws if it is not allowed.
  shuffled(state),              // Optional: after a shuffle that turn() asked for.
};
```

Every browser runs this on its own copy, so it must be deterministic: no
`Math.random()`, clock or network.

A card is an object that stays the same while face down. Reading the `face` of one
not open to us throws `Hidden`, so a game cannot use what a player does not know by
mistake. The card of a `move` is always open by the time `play()` gets it.

## What the library provides

```js
const table = new Table({ game, seats, network, storage, onChange });

table.state        // As this browser knows it: other hands are face down.
table.turn         // The seat to play, or null while cards are shuffled or opened.
table.move(seat, { card })
table.missing      // Who the table waits for.
table.cheat        // { id, why }, if someone was caught.
```

- `network` is the contract of `src/net.js`: `send`, `onMessage`, `onJoin`, `onLeave`.
  The library does not connect anyone.
- `storage` keeps one record per table, to resume after a refresh.
- `seats` gives the person who plays each seat. Whoever keeps a bot has two, and sees
  its hand.

## How it works

1. **Secrets.** Each player picks a random seed, and publishes its hash and a key to
   check their signatures. All their other keys, and how they shuffle, follow from the seed.
2. **Shuffle.** In turn, each player locks every card with one key and shuffles. Then,
   in turn, each replaces that key with a different one for each card. Shuffling again
   in the middle of a game first puts one key on every card, in place of those.
3. **Opening.** A card opens with the keys of every player. Each sends theirs only to
   whoever `sees()` it.
4. **Moves.** A move has the keys of its card, which prove what it is. It is signed, and
   has the hash of what came before, so nobody can be told a different story.
5. **Check.** Once the deal is over, everyone reveals their seed. Each browser repeats
   every shuffle and plays the deal again with all the cards open.

As everything secret follows from the seed, a player who refreshes makes the same
shuffle and the same keys again: refreshing cannot give a better hand.

Cards are points of the ristretto255 group, and locking one is multiplying it, by
[`@noble/curves`](https://github.com/paulmillr/noble-curves).

## Rules about hidden cards

A few rules depend on cards that others cannot see: in Bisca Mineira, the 7 of trumps
may be played last only by who holds the Ace. The other browsers cannot tell at the
time, so the game lets the move pass when reading a card throws `Hidden`. The check at
the end, with every card open, does not.

## What it does not solve

- Players who tell each other their cards, or ask a bot for advice.
- Someone who leaves: their keys are needed, so the deal waits. The game decides
  after how long they forfeit.
- Telling a player who quit from one whose connection failed.
- Every hand of a deal is known to all after it, as the check needs it.
- Cheating in a shuffle or with a hidden card is found out, not prevented.

## Left to build

The prototype ran in one process, with a simulated network. Still missing:

- Exchanging the seeds' hashes and keys when people sit down, tied to their network id.
- Telling the others about a cheat: now, whoever finds out stops, and the rest wait.
- Forfeits, and refusing to play between different versions of the page.
- Trying it on phones, and between real browsers.

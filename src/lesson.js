// @ts-check
/**
 * @file The exercises of the guide for new players: a card led, and a hand to answer
 * it from. The engine of the game decides who wins, so the guide teaches its rules.
 */
import { Card, points, trickWinner } from './rules.js';

/** @typedef {import('./rules.js').Suit} Suit */

/**
 * @typedef {object} Exercise
 * @property {'win' | 'save'} goal To win the trick or, when no card can, to give away no points.
 * @property {Suit} trump
 * @property {Card} led The opponent's card.
 * @property {readonly Card[]} hand
 */

/** @type {{ follow: Exercise, trump: Exercise, discard: Exercise }} */
export const EXERCISES = {
  // Before trumps are explained, so there are none in it.
  follow: {
    goal: 'win',
    trump: '♥',
    led: new Card('K', '♣'),
    hand: [new Card('J', '♣'), new Card('7', '♣'), new Card('A', '♦')],
  },
  trump: {
    goal: 'win',
    trump: '♥',
    led: new Card('A', '♠'),
    hand: [new Card('K', '♠'), new Card('7', '♦'), new Card('3', '♥')],
  },
  discard: {
    goal: 'save',
    trump: '♥',
    led: new Card('K', '♣'),
    hand: [new Card('J', '♣'), new Card('4', '♠'), new Card('7', '♦')],
  },
};

/**
 * @param {Exercise} exercise
 * @param {Card} card One in the hand.
 * @returns {{ right: boolean, wins: boolean, points: number }} points: what the trick is worth to its winner.
 */
export function answer({ goal, trump, led, hand }, card) {
  const wins = trickWinner([{ seat: 1, card: led }, { seat: 0, card }], trump).seat === 0;
  const least = Math.min(...hand.map((c) => c.points()));
  return { right: goal === 'win' ? wins : card.points() === least, wins, points: points([led, card]) };
}

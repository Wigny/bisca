// @ts-check
/**
 * @file Cards that fly over the table in perspective, from one place to another, and
 * when the table is still. Places are worked out from the layout, as `poseOf()` tells.
 */

/** Timings shared by the animations, in milliseconds. */
export const FLIGHT_MS = 550;
/** How long a card that another played lies on the table before the viewer may play. */
export const SEE_MS = 200;
/** How long a finished trick stays in the middle before it is collected. */
export const COLLECT_DELAY_MS = 900;
/** When a collected trick reaches its pile, and players then start drawing. */
export const COLLECTED_MS = COLLECT_DELAY_MS + FLIGHT_MS;
/** Time between cards when dealing. */
export const DEAL_STEP_MS = 120;
/** Slow at both ends: a card that turns over does so in the middle of its flight, where it can be followed. */
export const EASING = 'cubic-bezier(0.45, 0.05, 0.3, 1)';
/** How high the arc of a flight goes, in card widths: more than half of a card, to turn over clear of the table. */
const LIFT = 0.8;

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The animations of the table, but not its CSS transitions, which only mark whose turn it is. */
const moving = () => document.getAnimations().filter((a) => !(a instanceof CSSTransition));

/** Whether nothing moves on the table now. */
export const isStill = () => moving().every((a) => a.playState === 'finished');

/**
 * Resolves once the table is still: every animation started so far (dealing,
 * a card landing, a trick being collected) has finished or been cancelled.
 * Call it after a render, once the animations for the new view have started.
 * @returns {Promise<unknown>}
 */
export function settled() {
  return Promise.allSettled(moving().map((a) => a.finished));
}

/**
 * Has the shuffle end with the round of the cards it is in, and resolves once they are all back in the pile.
 * @returns {Promise<unknown>}
 */
export function shuffled() {
  const cards = [...document.querySelectorAll('.pile.shuffling .card')].flatMap((card) => card.getAnimations());
  // The first card to go out may be a round ahead of the last.
  const rounds = 1 + Math.max(0, ...cards.map((card) => card.effect?.getComputedTiming().currentIteration ?? 0));
  for (const card of cards) card.effect?.updateTiming({ iterations: rounds });
  return Promise.allSettled(cards.map((card) => card.finished));
}

/**
 * How an element lies in the scene: a matrix from its own coordinates, with the
 * origin at its centre, to those of the table top. It is worked out from the layout,
 * as the browser only tells where things end up on the screen, after the perspective.
 * Every element from it up to the surface must be positioned, to be found by
 * offsetParent, and use only `transform` and `translate`.
 * @param {string | Element | null | undefined} target An element, or a selector for it.
 * @returns {DOMMatrix | undefined}
 */
export function poseOf(target) {
  const element = typeof target === 'string' ? document.querySelector(target) : target;
  if (!(element instanceof HTMLElement)) return;
  let pose = new DOMMatrix().translate(element.offsetWidth / 2, element.offsetHeight / 2);
  for (
    let node = /** @type {Element | null} */ (element);
    node instanceof HTMLElement && !node.matches('.surface');
    node = node.offsetParent
  ) {
    const { transform, transformOrigin, translate } = getComputedStyle(node);
    const [ox, oy] = transformOrigin.split(' ').map(parseFloat);
    const [x, y = 0, z = 0] = translate === 'none' ? [0] : translate.split(' ').map(parseFloat);
    pose = new DOMMatrix()
      .translate(node.offsetLeft + ox + x, node.offsetTop + oy + y, z)
      .multiply(new DOMMatrix(transform))
      .translate(-ox, -oy)
      .multiply(pose);
  }
  return pose;
}

/**
 * The same place with the other side up: where a card showing its face lies face down.
 * @template {DOMMatrix | undefined} T
 * @param {T} pose
 * @returns {T}
 */
export function turnedOver(pose) {
  return /** @type {T} */ (pose?.rotate(0, 180, 0));
}

/**
 * Where a trick lands on a team's captured cards: on top, counting its own, which
 * are there already but do not show yet. Turned over, its cards hang below it, so
 * it stops a little higher.
 * @param {'mine' | 'theirs'} side
 */
export function topOfPile(side) {
  const top = document.querySelector(`.won.${side} .card:last-child`);
  return top instanceof HTMLElement ? poseOf(top)?.translate(0, 0, top.offsetWidth * 0.1) : undefined;
}

/** Where elements in flight will rest. @type {WeakMap<Element, DOMMatrix>} */
const rests = new WeakMap();

/**
 * As poseOf, but for an element flying in, how it will lie in the end.
 * @param {string} selector
 */
export function restOf(selector) {
  const element = document.querySelector(selector);
  return (element && rests.get(element)) ?? poseOf(element);
}

/**
 * Keyframes for `translate`, up and down again along a sine, as the edge of
 * something turning over goes: a straight rise would lag behind it.
 * @param {(height: number) => string} translate
 * @param {number} highest
 */
export const arc = (translate, highest) =>
  Array.from({ length: 13 }, (_, i) => ({ translate: translate(highest * Math.sin((Math.PI * i) / 12)) }));

/**
 * @typedef {object} Route How an element flies.
 * @property {number} [delay]
 * @property {number} [lift] How high the arc goes, in card widths.
 * @property {DOMMatrix} [via] Where it passes on its way.
 * @property {number} [at] When it does, as a share of the flight: by default, early on.
 * @property {[number, number]} [arcs] The part of the flight that is an arc; in the rest, it slides.
 */

/**
 * Flies an element from one pose to another, in an arc over the table, so that it
 * has room to turn over. Both movements are added to how the element rests
 * (`composite: 'add'`), so they never override its own placement: a trick card's
 * nudge and tilt, its place in the fan of a hand, or the flight of the trick it lies in.
 * @param {HTMLElement} element
 * @param {DOMMatrix} from Relative to how it rests, as are `to` and `via`.
 * @param {DOMMatrix} to
 * @param {FillMode} fill
 * @param {Route} route
 * @returns {Animation}
 */
function fly(element, from, to, fill, { delay = 0, lift = LIFT, via, at = 0.15, arcs: [start, end] = [0, 1] }) {
  /** @type {KeyframeAnimationOptions} */
  const timing = { duration: FLIGHT_MS, delay, easing: EASING, fill, composite: 'add' };
  const raised = arc((height) => `0px 0px ${height}px`, element.offsetWidth * lift).map((frame, i, { length }) => ({
    ...frame,
    offset: start + ((end - start) * i) / (length - 1),
  }));
  const flat = { translate: '0px 0px 0px' };
  element.animate([{ ...flat, offset: 0 }, ...raised, { ...flat, offset: 1 }], timing);
  const between = via ? [{ transform: via.toString(), offset: at }] : [];
  return element.animate([{ transform: from.toString() }, ...between, { transform: to.toString() }], timing);
}

/**
 * Flies an element in from `from` to where it rests. Call it when the element is
 * first placed, before anything animates it, so its measured pose is its resting one.
 * @param {HTMLElement} element
 * @param {DOMMatrix | undefined} from
 * @param {Route} [route]
 */
export function flyIn(element, from, { via, ...route } = {}) {
  const rest = poseOf(element);
  if (!from || !rest || reducedMotion()) return;
  rests.set(element, rest);
  // Passing under a still pointer, it would stay as if pointed at.
  holdFor(element, { pointerEvents: 'none' }, (route.delay ?? 0) + FLIGHT_MS);
  const relative = rest.inverse();
  fly(element, relative.multiply(from), new DOMMatrix(), 'backwards', {
    ...route,
    via: via && relative.multiply(via),
  }).finished.then(
    () => rests.delete(element),
    () => rests.delete(element),
  );
}

/**
 * Flies an element from where it rests to `to`, where it stays.
 * @param {HTMLElement} element
 * @param {DOMMatrix | undefined} to
 * @param {number} [delay]
 * @returns {Animation | undefined}
 */
export function flyOut(element, to, delay = 0) {
  const rest = poseOf(element);
  if (!to || !rest || reducedMotion()) return;
  return fly(element, new DOMMatrix(), rest.inverse().multiply(to), 'forwards', { delay, lift: 1.2 });
}

/**
 * Gathers the cards of a trick into a neat pile while it flies, each keeping its height in it.
 * @param {HTMLElement} trick
 * @param {number} delay
 */
export function squareUp(trick, delay) {
  // As in the style sheet, without the nudge and the tilt.
  const transform = 'translate3d(0, 0, calc(var(--card-w) * 0.02 * var(--z))) rotateZ(var(--facing))';
  for (const play of trick.children) {
    play.animate({ transform }, { duration: FLIGHT_MS, delay, easing: EASING, fill: 'forwards' });
  }
}

/**
 * Holds a style on an element for a while, then lets its own style return: such
 * as keeping a card hidden until it is dealt.
 * @param {Element} element
 * @param {Keyframe} style
 * @param {number} duration
 * @param {string} [pseudoElement] To hold it on, rather than on the element itself.
 */
export function holdFor(element, style, duration, pseudoElement) {
  if (duration > 0 && !reducedMotion()) element.animate([style, style], { duration, pseudoElement });
}

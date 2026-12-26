// @ts-check
// The text of the interface, in the browser's language if we have it, or English.

export const dictionaries = {
  en: {
    players2: '2 players',
    players4: '4 players (teams)',
    capixaba: 'Bisca Capixaba (4 players, match to {target})',
    cutOrKnock: 'Cut or knock?',
    cutExplained:
      'Cut, and the dealer turns up the trump card; knock, and hearts are trumps, scoring more game points.',
    cut: 'Cut',
    knock: 'Knock (hearts)',
    newGame: 'New game',
    nextDeal: 'Next deal',
    newMatch: 'New match',
    partner: 'Partner',
    opponent: 'Opponent',
    turnYou: 'Your turn',
    turnPartner: "Partner's turn",
    turnOpponent: "Opponent's turn",
    trump: 'Trump {suit}',
    exchange: 'Exchange your 2 of trumps for this card',
    draw: 'Draw, {mine} to {theirs}',
    youWon: 'You won, {mine} to {theirs}',
    opponentWon: 'Opponent won, {mine} to {theirs}',
    yourTeamWon: 'Your team won, {mine} to {theirs}',
    theirTeamWon: 'Their team won, {mine} to {theirs}',
    match: 'Match {mine} to {theirs}',
    deal: 'Deal {mine} to {theirs}',
    matchWon: 'Your team won the match, {mine} to {theirs}',
    matchLost: 'Their team won the match, {mine} to {theirs}',
    awardMine: '{award}: your team +{points}',
    awardTheirs: '{award}: their team +{points}',
    aceBlocked: 'The Ace of trumps must wait for the 7',
    sevenBlocked: 'Playing last, you cannot play the 7 of trumps',
    game: 'Game',
    capote: 'Capote',
    all: 'All the points',
    heley: 'Heley',
    heleyDeRoda: 'Heley de Roda',
    heleyDeParceiros: 'Heley de Parceiros',
    rodarO7: 'Rodar o 7',
  },
  pt: {
    players2: '2 jogadores',
    players4: '4 jogadores (duplas)',
    capixaba: 'Bisca Capixaba (4 jogadores, partida até {target})',
    cutOrKnock: 'Cortar ou bater?',
    cutExplained:
      'Se cortar, quem dá as cartas vira o trunfo; se bater, o trunfo é copas, que vale mais pontos na partida.',
    cut: 'Cortar',
    knock: 'Bater (copas)',
    newGame: 'Novo jogo',
    nextDeal: 'Próxima mão',
    newMatch: 'Nova partida',
    partner: 'Parceiro',
    opponent: 'Oponente',
    turnYou: 'Sua vez',
    turnPartner: 'Vez do parceiro',
    turnOpponent: 'Vez do oponente',
    trump: 'Trunfo {suit}',
    exchange: 'Trocar o seu 2 de trunfo por esta carta',
    draw: 'Empate, {mine} a {theirs}',
    youWon: 'Você ganhou, {mine} a {theirs}',
    opponentWon: 'O oponente ganhou, {mine} a {theirs}',
    yourTeamWon: 'Sua dupla ganhou, {mine} a {theirs}',
    theirTeamWon: 'A outra dupla ganhou, {mine} a {theirs}',
    match: 'Partida {mine} a {theirs}',
    deal: 'Mão {mine} a {theirs}',
    matchWon: 'Sua dupla ganhou a partida, {mine} a {theirs}',
    matchLost: 'A outra dupla ganhou a partida, {mine} a {theirs}',
    awardMine: '{award}: sua dupla +{points}',
    awardTheirs: '{award}: outra dupla +{points}',
    aceBlocked: 'O Ás de trunfo só sai depois do 7',
    sevenBlocked: 'No fundo, você não pode jogar o 7 de trunfo',
    game: 'Vitória',
    capote: 'Capote',
    all: 'Todos os pontos',
    heley: 'Heley',
    heleyDeRoda: 'Heley de roda',
    heleyDeParceiros: 'Heley de parceiros',
    rodarO7: 'Rodar o 7',
  },
  es: {
    players2: '2 jugadores',
    players4: '4 jugadores (parejas)',
    capixaba: 'Bisca Capixaba (4 jugadores, partida a {target})',
    cutOrKnock: '¿Cortar o golpear?',
    cutExplained:
      'Si cortas, quien reparte descubre el triunfo; si golpeas, el triunfo es corazones, que vale más puntos en la partida.',
    cut: 'Cortar',
    knock: 'Golpear (corazones)',
    newGame: 'Nuevo juego',
    nextDeal: 'Siguiente mano',
    newMatch: 'Nueva partida',
    partner: 'Pareja',
    opponent: 'Rival',
    turnYou: 'Tu turno',
    turnPartner: 'Turno de tu pareja',
    turnOpponent: 'Turno del rival',
    trump: 'Triunfo {suit}',
    exchange: 'Cambiar tu 2 de triunfo por esta carta',
    draw: 'Empate, {mine} a {theirs}',
    youWon: 'Ganaste, {mine} a {theirs}',
    opponentWon: 'Ganó el rival, {mine} a {theirs}',
    yourTeamWon: 'Ganó tu pareja, {mine} a {theirs}',
    theirTeamWon: 'Ganó la otra pareja, {mine} a {theirs}',
    match: 'Partida {mine} a {theirs}',
    deal: 'Mano {mine} a {theirs}',
    matchWon: 'Tu pareja ganó la partida, {mine} a {theirs}',
    matchLost: 'La otra pareja ganó la partida, {mine} a {theirs}',
    awardMine: '{award}: tu pareja +{points}',
    awardTheirs: '{award}: la otra pareja +{points}',
    aceBlocked: 'El As de triunfo solo sale después del 7',
    sevenBlocked: 'Si juegas último, no puedes jugar el 7 de triunfo',
    game: 'Victoria',
    capote: 'Capote',
    all: 'Todos los puntos',
    heley: 'Heley',
    heleyDeRoda: 'Heley de Roda',
    heleyDeParceiros: 'Heley de Parceiros',
    rodarO7: 'Rodar o 7',
  },
};

/** @typedef {keyof typeof dictionaries} Locale */
/** @typedef {keyof typeof dictionaries.en} Key */

// The browser's language, without its region: "pt-BR" -> "pt".
const browserLang = (navigator.language || 'en').split('-')[0].toLowerCase();
const activeLocale = /** @type {Locale} */ (Object.hasOwn(dictionaries, browserLang) ? browserLang : 'en');

// Tells screen readers and search engines which language the page is in.
document.documentElement.lang = activeLocale;

/**
 * @param {Key} key
 * @param {Record<string, string | number>} [params] Values for the {placeholders} in the text.
 * @returns {string}
 */
export function t(key, params = {}) {
  return dictionaries[activeLocale][key].replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? `{${k}}`));
}

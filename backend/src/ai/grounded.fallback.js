import {
  buildCommentaryOptions,
} from './commentary.service.js';

import {
  buildInningsHighlights,
} from './innings.summary.service.js';

export function fallbackCommentary(ball) {
  const options = buildCommentaryOptions(ball);

  return options[
    ball.seq % options.length
  ];
}

export function fallbackCommentaryBatch(balls) {
  return balls.map((ball) => ({
    ballId: ball.id,

    seq: ball.seq,

    commentary: fallbackCommentary(ball),
  }));
}

export function fallbackInningsSummary(facts) {
  const candidates = new Map(
    buildInningsHighlights(facts)
      .map((candidate) => [
        candidate.key,
        candidate,
      ])
  );

  const priorities = [
    'score',
    'top_scorer',
    'best_over',
    'target',
    'batting_deliveries',
    'extras',
  ];

  const highlights = priorities
    .map((key) => candidates.get(key))
    .filter(Boolean)
    .slice(0, 3);

  return {
    inningsId: facts.inningsId,

    matchId: facts.matchId,

    cycle: facts.cycle,

    innings: facts.innings,

    battingTeam: facts.battingTeam,

    asOfSeq: facts.asOfSeq,

    highlights,
  };
}

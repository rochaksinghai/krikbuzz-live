export function getCompletedOvers(balls, inningsId) {
  if (!inningsId) return [];

  const ends = new Map();

  for (const ball of balls) {
    const score = ball.scoreboard;

    if (
      ball.inningsId !== inningsId ||
      ball.isLegal !== true ||
      !Number.isSafeInteger(score?.legalBalls) ||
      score.legalBalls <= 0 ||
      score.legalBalls % 6 !== 0 ||
      !Number.isSafeInteger(score.runs) ||
      score.runs < 0 ||
      !Number.isSafeInteger(score.wickets) ||
      score.wickets < 0
    ) continue;

    const over = score.legalBalls / 6;

    if (ball.overNumber !== over - 1) continue;

    ends.set(over, score);
  }

  const result = [];

  for (const over of [...ends.keys()].sort((a, b) => a - b)) {
    const end = ends.get(over);

    const start = over === 1
      ? { runs: 0, wickets: 0 }
      : ends.get(over - 1);

    if (!start) continue;

    const runs = end.runs - start.runs;
    const wickets = end.wickets - start.wickets;

    if (runs >= 0 && wickets >= 0) {
      result.push({ over, runs, wickets });
    }
  }

  return result.slice(-6);
}

export function deliveryKind(ball) {
  if (ball.isWicket) return 'wicket';

  if (ball.batterRuns === 4 || ball.batterRuns === 6) {
    return 'boundary';
  }

  if (ball.extraRuns > 0) return 'extra';

  return 'normal';
}

export function filterDeliveries(balls, filter = 'all') {
  return filter === 'all'
    ? balls
    : balls.filter(ball => deliveryKind(ball) === filter);
}

export function getRecentDeliveries(balls, inningsId) {
  if (!inningsId) return [];

  return balls
    .filter(ball => ball.inningsId === inningsId)
    .slice(-12);
}

export function deliveryStatistics(balls) {
  return {
    runs: balls.reduce(
      (total, ball) => total + ball.totalRuns,
      0
    ),
    wickets: balls.filter(ball => ball.isWicket).length,
    boundaries: balls.filter(
      ball => ball.batterRuns === 4 || ball.batterRuns === 6
    ).length,
  };
}

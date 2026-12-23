export const SNAPSHOT_KEY =
  'krikbuzz-offline-scorecard-v1';

export function createOfflineSnapshot(
  match,
  balls = [],
  now = Date.now()
) {
  const innings = match?.activeInnings;

  if (
    !innings ||
    !Array.isArray(match.teams) ||
    !Number.isSafeInteger(match.lastSeq) ||
    !Number.isInteger(match.oversLimit) ||
    !Number.isFinite(now)
  ) {
    return null;
  }

  const batting = match.teams.find(
    (team) =>
      team.id === innings.battingTeamId
  );

  const bowling = match.teams.find(
    (team) =>
      team.id === innings.bowlingTeamId
  );

  const latest = balls.at(-1);

  const useLatest =
    latest &&
    latest.inningsId === innings.id &&
    Number.isSafeInteger(latest.seq) &&
    latest.seq > match.lastSeq;

  const score = useLatest
    ? latest.scoreboard
    : innings.scoreboard;

  if (
    !batting ||
    !bowling ||
    !score ||
    !Number.isInteger(score.runs) ||
    score.runs < 0 ||
    !Number.isInteger(score.wickets) ||
    score.wickets < 0 ||
    score.wickets > 10 ||
    !Number.isInteger(score.legalBalls) ||
    score.legalBalls < 0 ||
    !Number.isFinite(score.runRate)
  ) {
    return null;
  }

  const overs =
    Math.floor(score.legalBalls / 6) +
    '.' +
    score.legalBalls % 6;

  return {
    version: 1,

    matchId: match.id,

    title: match.title,

    cycle: match.currentCycle,

    innings: match.currentInnings,

    battingTeam: batting.name,

    bowlingTeam: bowling.name,

    runs: score.runs,

    wickets: score.wickets,

    overs,

    oversLimit: match.oversLimit,

    runRate: score.runRate,

    targetRuns: innings.targetRuns ?? null,

    remainingRuns:
      innings.targetRuns == null
        ? null
        : Math.max(
            0,
            innings.targetRuns - score.runs
          ),

    remainingBalls: Math.max(
      0,
      match.oversLimit * 6 - score.legalBalls
    ),

    asOfSeq: useLatest
      ? latest.seq
      : match.lastSeq,

    savedAt: new Date(now).toISOString(),
  };
}

export function saveOfflineSnapshot(
  match,
  balls,
  storage
) {
  try {
    const target =
      storage ?? window.localStorage;

    const snapshot = createOfflineSnapshot(
      match,
      balls
    );

    if (!snapshot) {
      return false;
    }

    let previous = null;

    try {
      previous = JSON.parse(
        target.getItem(SNAPSHOT_KEY) || 'null'
      );
    } catch {
      // Recover corrupt cached data.
    }

    if (
      previous?.version === 1 &&
      previous.matchId === snapshot.matchId &&
      previous.asOfSeq > snapshot.asOfSeq
    ) {
      return false;
    }

    if (
      previous?.version === 1 &&
      previous.matchId === snapshot.matchId &&
      previous.asOfSeq === snapshot.asOfSeq &&
      previous.cycle === snapshot.cycle &&
      previous.innings === snapshot.innings
    ) {
      return false;
    }

    target.setItem(
      SNAPSHOT_KEY,
      JSON.stringify(snapshot)
    );

    return true;
  } catch {
    // Storage restrictions must not
    // interrupt the live match.
    return false;
  }
}

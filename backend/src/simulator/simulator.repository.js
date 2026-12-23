export async function lockMatch(
  client,
  matchId
) {
  const result = await client.query(
    `
      SELECT
        *,
        next_ball_at <= clock_timestamp() AS is_due
      FROM matches
      WHERE id = $1
      FOR UPDATE
    `,
    [matchId]
  );

  return result.rows[0] ?? null;
}

export async function getActiveInnings(
  client,
  matchId
) {
  const result = await client.query(
    `
      SELECT
        i.*,
        s.batting_order,
        s.bowling_order,
        s.striker_id,
        s.non_striker_id,
        s.next_batter_index,
        s.bowler_index,
        s.free_hit
      FROM innings i
      JOIN innings_simulation_state s
        ON s.innings_id = i.id
      WHERE i.match_id = $1
        AND i.status = 'active'
      FOR UPDATE OF i, s
    `,
    [matchId]
  );

  return result.rows[0] ?? null;
}

export async function insertBall(
  client,
  {
    matchId,
    inningsId,
    seq,
    ball,
  }
) {
  const result = await client.query(
    `
      INSERT INTO balls (
        match_id,
        innings_id,
        seq,
        over_number,
        ball_number,
        batter_id,
        bowler_id,
        batter_runs,
        extra_runs,
        extra_type,
        is_legal,
        is_wicket,
        wicket_type,
        dismissed_player_id,
        score_runs,
        score_wickets,
        score_legal_balls
      )
      VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9, $10,
        $11, $12, $13, $14,
        $15, $16, $17
      )
      RETURNING *
    `,
    [
      matchId,
      inningsId,
      seq,
      ball.overNumber,
      ball.ballNumber,
      ball.batterId,
      ball.bowlerId,
      ball.batterRuns,
      ball.extraRuns,
      ball.extraType,
      ball.isLegal,
      ball.isWicket,
      ball.wicketType,
      ball.dismissedPlayerId,
      ball.scoreRuns,
      ball.scoreWickets,
      ball.scoreLegalBalls,
    ]
  );

  return result.rows[0];
}

export async function updateInningsScore(
  client,
  inningsId,
  innings
) {
  await client.query(
    `
      UPDATE innings
      SET
        runs = $2,
        wickets = $3,
        legal_balls = $4
      WHERE id = $1
    `,
    [
      inningsId,
      innings.runs,
      innings.wickets,
      innings.legalBalls,
    ]
  );
}

export async function updateSimulationState(
  client,
  inningsId,
  state,
  freeHit
) {
  await client.query(
    `
      UPDATE innings_simulation_state
      SET
        striker_id = $2,
        non_striker_id = $3,
        next_batter_index = $4,
        bowler_index = $5,
        free_hit = $6,
        updated_at = NOW()
      WHERE innings_id = $1
    `,
    [
      inningsId,
      state.strikerId,
      state.nonStrikerId,
      state.nextBatterIndex,
      state.bowlerIndex,
      freeHit,
    ]
  );
}

export async function updateMatchProgress(
  client,
  {
    matchId,
    seq,
    cycle,
    inningsNumber,
    intervalMs,
  }
) {
  await client.query(
    `
      UPDATE matches
      SET
        last_seq = $2,
        current_cycle = $3,
        current_innings = $4,
        next_ball_at =
          clock_timestamp()
          + ($5::integer * INTERVAL '1 millisecond'),
        updated_at = NOW()
      WHERE id = $1
    `,
    [
      matchId,
      seq,
      cycle,
      inningsNumber,
      intervalMs,
    ]
  );
}

export async function completeInnings(
  client,
  inningsId
) {
  await client.query(
    `
      UPDATE innings
      SET
        status = 'completed',
        completed_at = NOW()
      WHERE id = $1
    `,
    [inningsId]
  );
}

export async function getTeamPlayerIds(
  client,
  teamId
) {
  const result = await client.query(
    `
      SELECT id
      FROM players
      WHERE team_id = $1
      ORDER BY name, id
    `,
    [teamId]
  );

  return result.rows.map(
    (player) => player.id
  );
}

export async function createInnings(
  client,
  {
    matchId,
    cycle,
    inningsNumber,
    battingTeamId,
    bowlingTeamId,
    targetRuns = null,
  }
) {
  const result = await client.query(
    `
      INSERT INTO innings (
        match_id,
        cycle,
        innings_number,
        batting_team_id,
        bowling_team_id,
        target_runs,
        status
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, 'active'
      )
      RETURNING *
    `,
    [
      matchId,
      cycle,
      inningsNumber,
      battingTeamId,
      bowlingTeamId,
      targetRuns,
    ]
  );

  return result.rows[0];
}

export async function createSimulationState(
  client,
  {
    inningsId,
    battingOrder,
    bowlingOrder,
  }
) {
  if (battingOrder.length !== 11) {
    throw new Error(
      'Batting team must contain 11 players'
    );
  }

  if (bowlingOrder.length !== 5) {
    throw new Error(
      'Bowling order must contain 5 players'
    );
  }

  await client.query(
    `
      INSERT INTO innings_simulation_state (
        innings_id,
        batting_order,
        bowling_order,
        striker_id,
        non_striker_id,
        next_batter_index,
        bowler_index,
        free_hit
      )
      VALUES (
        $1, $2, $3, $4, $5, 3, 1, FALSE
      )
    `,
    [
      inningsId,
      battingOrder,
      bowlingOrder,
      battingOrder[0],
      battingOrder[1],
    ]
  );
}

export async function enqueueBallCommentary(
  client,
  ballId
) {
  await client.query(
    `
      INSERT INTO ai_jobs (
        job_type,
        ball_id,
        status
      )
      VALUES (
        'ball_commentary',
        $1,
        'pending'
      )
      ON CONFLICT DO NOTHING
    `,
    [ballId]
  );
}

export async function enqueueInningsSummary(
  client,
  inningsId
) {
  await client.query(
    `
      INSERT INTO ai_jobs (
        job_type,
        innings_id,
        status
      )
      VALUES (
        'innings_summary',
        $1,
        'pending'
      )
      ON CONFLICT DO NOTHING
    `,
    [inningsId]
  );
}

export async function getFirstInnings(
  client,
  matchId,
  cycle
) {
  const result = await client.query(
    `
      SELECT *
      FROM innings
      WHERE match_id = $1
        AND cycle = $2
        AND innings_number = 1
    `,
    [matchId, cycle]
  );

  return result.rows[0] ?? null;
}
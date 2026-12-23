import {
  query,
} from '../db/pool.js';

import {
  HttpError,
} from '../utils/httpError.js';

import {
  formatOvers,
  calculateRunRate,
  calculateRequiredRunRate,
} from '../simulator/cricket.rules.js';

const MATCH_SELECT = `
  SELECT
    m.id,
    m.title,
    m.status,
    m.current_cycle,
    m.current_innings,
    m.last_seq,
    m.overs_limit,
    m.updated_at,

    ta.id AS team_a_id,
    ta.name AS team_a_name,
    ta.short_name AS team_a_short_name,

    tb.id AS team_b_id,
    tb.name AS team_b_name,
    tb.short_name AS team_b_short_name,

    i.id AS innings_id,
    i.batting_team_id,
    i.bowling_team_id,
    i.runs,
    i.wickets,
    i.legal_balls,
    i.target_runs,

    s.free_hit,

    striker.id AS striker_id,
    striker.name AS striker_name,

    non_striker.id AS non_striker_id,
    non_striker.name AS non_striker_name,

    bowler.id AS bowler_id,
    bowler.name AS bowler_name

  FROM matches m

  JOIN teams ta
    ON ta.id = m.team_a_id

  JOIN teams tb
    ON tb.id = m.team_b_id

  LEFT JOIN innings i
    ON i.match_id = m.id
    AND i.status = 'active'

  LEFT JOIN innings_simulation_state s
    ON s.innings_id = i.id

  LEFT JOIN players striker
    ON striker.id = s.striker_id

  LEFT JOIN players non_striker
    ON non_striker.id = s.non_striker_id

  LEFT JOIN players bowler
    ON bowler.id =
      s.bowling_order[s.bowler_index]
`;

function mapPlayer(id, name) {
  if (!id) {
    return null;
  }

  return { id, name };
}

function mapMatch(row) {
  return {
    id: row.id,
    title: row.title,
    status: row.status,

    simulated: row.id === 'demo',

    currentCycle: row.current_cycle,

    currentInnings: row.current_innings,

    lastSeq: row.last_seq,

    oversLimit: row.overs_limit,

    teams: [
      {
        id: row.team_a_id,
        name: row.team_a_name,
        shortName: row.team_a_short_name,
      },
      {
        id: row.team_b_id,
        name: row.team_b_name,
        shortName: row.team_b_short_name,
      },
    ],

    activeInnings: row.innings_id
      ? {
          id: row.innings_id,

          battingTeamId:
            row.batting_team_id,

          bowlingTeamId:
            row.bowling_team_id,

          targetRuns: row.target_runs,

          freeHit: row.free_hit,

          striker: mapPlayer(
            row.striker_id,
            row.striker_name
          ),

          nonStriker: mapPlayer(
            row.non_striker_id,
            row.non_striker_name
          ),

          bowler: mapPlayer(
            row.bowler_id,
            row.bowler_name
          ),

          scoreboard: {
            runs: row.runs,

            wickets: row.wickets,

            legalBalls: row.legal_balls,

            overs: formatOvers(
              row.legal_balls
            ),

            runRate: calculateRunRate(
              row.runs,
              row.legal_balls
            ),

            requiredRunRate:
              calculateRequiredRunRate(
                row.runs,
                row.target_runs,
                row.legal_balls,
                row.overs_limit
              ),
          },
        }
      : null,

    updatedAt: row.updated_at,
  };
}

export async function listMatches() {
  const result = await query(
    `
      ${MATCH_SELECT}

      ORDER BY
        CASE m.status
          WHEN 'live' THEN 1
          WHEN 'scheduled' THEN 2
          ELSE 3
        END,
        m.updated_at DESC,
        m.id
    `
  );

  return result.rows.map(mapMatch);
}

export async function getMatch(matchId) {
  const result = await query(
    `
      ${MATCH_SELECT}
      WHERE m.id = $1
    `,
    [matchId]
  );

  if (!result.rows[0]) {
    throw new HttpError(
      404,
      'Match not found'
    );
  }

  return mapMatch(result.rows[0]);
}

export function mapBall(row) {
  return {
    id: row.id,

    type: 'ball',

    matchId: row.match_id,

    inningsId: row.innings_id,

    seq: row.seq,

    cycle: row.cycle,

    innings: row.innings_number,

    overNumber: row.over_number,

    ballNumber: row.ball_number,

    batterId: row.batter_id,

    batterName: row.batter_name,

    bowlerId: row.bowler_id,

    bowlerName: row.bowler_name,

    batterRuns: row.batter_runs,

    extraRuns: row.extra_runs,

    extraType: row.extra_type,

    totalRuns: row.total_runs,

    isLegal: row.is_legal,

    isWicket: row.is_wicket,

    wicketType: row.wicket_type,

    dismissedPlayerId:
      row.dismissed_player_id,

    commentary: row.commentary,

    commentarySource:
      row.commentary_source ?? null,

    scoreboard: {
      runs: row.score_runs,

      wickets: row.score_wickets,

      legalBalls: row.score_legal_balls,

      overs: formatOvers(
        row.score_legal_balls
      ),

      runRate: calculateRunRate(
        row.score_runs,
        row.score_legal_balls
      ),

      requiredRunRate:
        calculateRequiredRunRate(
          row.score_runs,
          row.target_runs,
          row.score_legal_balls,
          row.overs_limit
        ),
    },

    createdAt: row.created_at,
  };
}

export async function getMatchBalls(
  matchId,
  since = 0,
  limit = null
) {
  if (
    limit !== null &&
    (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 1000
    )
  ) {
    throw new RangeError('Invalid ball batch limit');
  }

  const match = await query(
    `
      SELECT id
      FROM matches
      WHERE id = $1
    `,
    [matchId]
  );

  if (!match.rows[0]) {
    throw new HttpError(
      404,
      'Match not found'
    );
  }

  const result = await query(
    `
      SELECT
        b.*,
        i.cycle,
        i.innings_number,
        i.target_runs,
        m.overs_limit,
        batter.name AS batter_name,
        bowler.name AS bowler_name

      FROM balls b

      JOIN innings i
        ON i.id = b.innings_id

      JOIN matches m
        ON m.id = b.match_id

      JOIN players batter
        ON batter.id = b.batter_id

      JOIN players bowler
        ON bowler.id = b.bowler_id

      WHERE b.match_id = $1
        AND b.seq > $2

      ORDER BY b.seq ASC

      LIMIT $3::integer
    `,
    [matchId, since, limit]
  );

  return result.rows.map(mapBall);
}

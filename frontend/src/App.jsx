import React from 'react';

import {
  saveOfflineSnapshot,
} from './offlineSnapshot.js';
import FanPanel from './FanPanel.jsx';
import MatchQAPanel from './MatchQAPanel.jsx';
import InningsSummaryPanel from './InningsSummaryPanel.jsx';

import {
  useLiveMatch,
} from './useLiveMatch.js';

function ballLabel(ball) {
  if (ball.isWicket) {
    return 'W';
  }

  if (ball.extraType === 'wide') {
    return 'WD';
  }

  if (ball.extraType === 'no_ball') {
    return 'NB';
  }

  if (ball.extraType === 'bye') {
    return 'B';
  }

  if (ball.extraType === 'leg_bye') {
    return 'LB';
  }

  return String(ball.batterRuns);
}

function ballClass(ball) {
  if (ball.isWicket) {
    return 'wicket';
  }

  if (
    ball.batterRuns === 4 ||
    ball.batterRuns === 6
  ) {
    return 'boundary';
  }

  if (ball.extraRuns > 0) {
    return 'extra';
  }

  return 'normal';
}

function describeBall(ball) {
  const batter =
    ball.batterName || 'Batter';

  if (ball.isWicket) {
    const dismissal =
      ball.wicketType
        ?.replaceAll('_', ' ') ||
      'dismissed';

    return `${batter} — ${dismissal}.`;
  }

  if (ball.extraRuns > 0) {
    const type =
      ball.extraType.replaceAll(
        '_',
        ' '
      );

    return (
      `${ball.totalRuns} run(s) added. ` +
      `${ball.extraRuns} extra(s): ${type}.`
    );
  }

  if (ball.batterRuns === 0) {
    return `${batter} plays a dot ball.`;
  }

  return (
    `${batter} scores ` +
    `${ball.batterRuns} run(s).`
  );
}

function ConnectionStatus({
  status,
}) {
  const labels = {
    loading: 'Loading match',
    connecting: 'Connecting',
    connected: 'Live connected',
    reconnecting: 'Reconnecting',
    offline: 'Offline',
  };

  return (
    <span
      className={`connection ${status}`}
      role="status"
    >
      <span
        className="connection-dot"
        aria-hidden="true"
      />

      {labels[status] || status}
    </span>
  );
}

function Scoreboard({
  match,
  balls,
}) {
  const innings =
    match.activeInnings;

  if (!innings) {
    return (
      <section className="panel">
        No active innings.
      </section>
    );
  }

  const batting =
    match.teams.find(
      (team) =>
        team.id === innings.battingTeamId
    );

  const bowling =
    match.teams.find(
      (team) =>
        team.id === innings.bowlingTeamId
    );

  const latestBall =
    balls.at(-1);

  const score =
    latestBall &&
    latestBall.seq > match.lastSeq &&
    latestBall.inningsId === innings.id

      ? latestBall.scoreboard

      : innings.scoreboard;

  const remainingRuns =
    innings.targetRuns == null

      ? null

      : Math.max(
          0,
          innings.targetRuns - score.runs
        );

  const remainingBalls =
    Math.max(
      0,
      match.oversLimit * 6 -
        score.legalBalls
    );

  return (
    <section
      className="panel scoreboard"
      aria-label="Live cricket scoreboard"
    >
      <div className="match-meta">
        <span className="live-label">
          LIVE SIMULATION
        </span>

        <span>
          Cycle {match.currentCycle}
          {' · '}
          Innings {match.currentInnings}
        </span>
      </div>

      <h1>{match.title}</h1>

      <div className="team-score">
        <div className="team-info">
          <div className="team-avatar">
            {batting?.shortName || '--'}
          </div>

          <div>
            <strong>
              {batting?.name}
            </strong>

            <span className="muted">
              Batting
            </span>
          </div>
        </div>

        <div className="score">
          {score.runs}/{score.wickets}
        </div>
      </div>

      <div className="score-metrics">
        <div>
          <span>Overs</span>

          <strong>
            {score.overs}/{match.oversLimit}
          </strong>
        </div>

        <div>
          <span>Current run rate</span>

          <strong>
            {score.runRate.toFixed(2)}
          </strong>
        </div>

        <div>
          <span>Required run rate</span>

          <strong>
            {score.requiredRunRate == null
              ? '—'
              : score.requiredRunRate
                  .toFixed(2)}
          </strong>
        </div>
      </div>

      <div className="over-track">
        <div
          style={{
            width: `${Math.min(
              100,

              (
                score.legalBalls /
                (match.oversLimit * 6)
              ) * 100
            )}%`,
          }}
        />
      </div>

      <div className="bowling-team">
        <div className="team-info">
          <div className="team-avatar secondary">
            {bowling?.shortName || '--'}
          </div>

          <div>
            <strong>
              {bowling?.name}
            </strong>

            <span className="muted">
              Bowling
            </span>
          </div>
        </div>

        {innings.freeHit && (
          <span className="free-hit">
            FREE HIT
          </span>
        )}
      </div>

      {remainingRuns !== null && (
        <div className="chase-message">
          {batting?.name} needs{' '}
          {remainingRuns} runs from{' '}
          {remainingBalls} balls.
        </div>
      )}

      <div className="player-grid">
        <div>
          <span>Striker</span>

          <strong>
            {innings.striker?.name || '—'}
          </strong>
        </div>

        <div>
          <span>Non-striker</span>

          <strong>
            {innings.nonStriker?.name || '—'}
          </strong>
        </div>

        <div>
          <span>Bowler</span>

          <strong>
            {innings.bowler?.name || '—'}
          </strong>
        </div>
      </div>
    </section>
  );
}

function RecentBalls({ balls }) {
  return (
    <section className="panel">
      <h2>Recent deliveries</h2>

      {balls.length === 0 ? (
        <p className="muted">
          Waiting for the first delivery.
        </p>
      ) : (
        <ol className="recent-balls">
          {balls.slice(-12).map(
            (ball) => (
              <li
                key={ball.seq}

                className={
                  `ball-chip ${ballClass(ball)}`
                }

                title={
                  `Sequence ${ball.seq}: ` +
                  describeBall(ball)
                }

                aria-label={
                  describeBall(ball)
                }
              >
                {ballLabel(ball)}
              </li>
            )
          )}
        </ol>
      )}
    </section>
  );
}

function LiveFeed({ balls }) {
  return (
    <section
      className="panel feed"
      aria-label="Ball-by-ball feed"
    >
      <div className="section-heading">
        <h2>Ball-by-ball</h2>

        <span className="muted">
          Latest first
        </span>
      </div>

      {balls.length === 0 ? (
        <p className="muted">
          No deliveries recorded yet.
        </p>
      ) : (
        <ol className="feed-list">
          {[...balls].reverse().map(
            (ball) => (
              <li
                className="feed-item"
                key={ball.seq}
              >
                <span
                  className={
                    `ball-chip ${ballClass(ball)}`
                  }
                >
                  {ballLabel(ball)}
                </span>

                <div className="feed-detail">
                  <strong>
                    {ball.overNumber}.
                    {ball.ballNumber}
                    {' · '}
                    {ball.scoreboard.runs}/
                    {ball.scoreboard.wickets}
                  </strong>

                  <p>
                    {ball.commentary ||
                      describeBall(ball)}
                  </p>

                  <span className="muted">
                    Cycle {ball.cycle}
                    {' · '}
                    Innings {ball.innings}

                    {ball.commentary
                      ? ball.commentarySource === 'gemini'
                        ? ' · AI commentary'
                        : ' · Match-data commentary'
                      : ' · Recorded delivery'}
                  </span>
                </div>

                <span className="sequence">
                  #{ball.seq}
                </span>
              </li>
            )
          )}
        </ol>
      )}
    </section>
  );
}

export default function App() {
  const {
    match,
    balls,
    chatMessages,
    status,
    error,
    reload,
  } = useLiveMatch('demo');

  const [offline, setOffline] = React.useState(
    () => !navigator.onLine
  );

  React.useEffect(() => {
    saveOfflineSnapshot(match, balls);
  }, [match, balls]);

  React.useEffect(() => {
    function updateConnection() {
      setOffline(!navigator.onLine);
    }

    window.addEventListener(
      'online',
      updateConnection
    );

    window.addEventListener(
      'offline',
      updateConnection
    );

    return () => {
      window.removeEventListener(
        'online',
        updateConnection
      );

      window.removeEventListener(
        'offline',
        updateConnection
      );
    };
  }, []);

  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <a
            className="brand"
            href="/"
            aria-label="Krikbuzz Live home"
          >
            krikbuzz<span>LIVE</span>
          </a>

          <ConnectionStatus
            status={offline ? 'offline' : status}
          />
        </div>
      </header>

      <main className="page">
        {offline && (
          <div className="error-banner" role="status">
            <span>
              Offline. Scores are not updating.
            </span>

            <a
              className="offline-link"
              href="/offline.html"
            >
              Open saved scorecard
            </a>
          </div>
        )}
        {error && (
          <div
            className="error-banner"
            role="alert"
          >
            <span>{error}</span>

            <button
              type="button"
              onClick={reload}
            >
              Reload match
            </button>
          </div>
        )}

        {!match ? (
          <section
            className="panel loading"
            aria-busy="true"
          >
            <h1>
              Loading live match...
            </h1>

            <p className="muted">
              Connecting to the match server.
            </p>
          </section>
        ) : (
          <div className="match-layout">
            <div className="match-main">
              <Scoreboard
                match={match}
                balls={balls}
              />

              <RecentBalls
                balls={balls}
              />

              <InningsSummaryPanel
                key={`summary-${match.id}`}
                matchId={match.id}
                cycle={match.currentCycle}
                innings={match.currentInnings}
              />

              <MatchQAPanel
                key={match.id}
                matchId={match.id}
                latestSeq={Math.max(
                  match.lastSeq,
                  balls.at(-1)?.seq || 0
                )}
              />

              <FanPanel
                matchId={match.id}
                connectionStatus={status}
                chatMessages={chatMessages}
              />
            </div>

            <LiveFeed balls={balls} />
          </div>
        )}
      </main>

      <footer className="site-footer">
        Simulated cricket match.
        Not a real-world live score.
      </footer>
    </>
  );
}

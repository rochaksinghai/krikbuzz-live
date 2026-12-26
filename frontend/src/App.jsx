import React, { useState, useEffect } from 'react';

import { saveOfflineSnapshot } from './offlineSnapshot.js';
import FanPanel from './FanPanel.jsx';
import OverAnalytics from './OverAnalytics.jsx';
import MatchQAPanel from './MatchQAPanel.jsx';
import InningsSummaryPanel from './InningsSummaryPanel.jsx';

import { useLiveMatch } from './useLiveMatch.js';

import {
  deliveryKind,
  filterDeliveries,
  getRecentDeliveries,
  deliveryStatistics,
} from './matchView.js';

const NAVIGATION = [
  ['live', 'Live'],
  ['analytics', 'Analytics'],
  ['commentary', 'Commentary'],
  ['highlights', 'Highlights'],
  ['ask-ai', 'Ask AI'],
  ['fan-zone', 'Account'],
  ['predictions', 'Predict'],
  ['chat', 'Chat'],
];

const FILTERS = [
  ['all', 'All'],
  ['wicket', 'Wickets'],
  ['boundary', 'Boundaries'],
  ['extra', 'Extras'],
];

function ballLabel(ball) {
  if (ball.isWicket) return 'W';

  const extras = {
    wide: 'WD',
    no_ball: 'NB',
    bye: 'B',
    leg_bye: 'LB',
  };

  return extras[ball.extraType] ?? String(ball.batterRuns);
}

function describeBall(ball) {
  const batter = ball.batterName || 'Batter';

  if (ball.isWicket) {
    const dismissal =
      ball.wicketType?.replaceAll('_', ' ') || 'dismissed';

    return `${batter} - ${dismissal}.`;
  }

  if (ball.extraRuns > 0) {
    const type =
      ball.extraType?.replaceAll('_', ' ') || 'extra';

    return `${ball.totalRuns} run(s) added. ${ball.extraRuns} extra(s): ${type}.`;
  }

  if (ball.batterRuns === 0) {
    return `${batter} plays a dot ball.`;
  }

  return `${batter} scores ${ball.batterRuns} run(s).`;
}

function commentarySource(ball) {
  if (!ball.commentary) return 'Recorded delivery';

  return ball.commentarySource === 'gemini'
    ? 'AI commentary'
    : 'Match-data commentary';
}

function ConnectionStatus({ status }) {
  const labels = {
    loading: 'Loading match',
    connecting: 'Connecting',
    connected: 'Live connected',
    reconnecting: 'Reconnecting',
    offline: 'Offline',
  };

  return (
    <span className={`connection ${status}`} role="status">
      <span className="connection-dot" aria-hidden="true" />
      {labels[status] || status}
    </span>
  );
}

function Scoreboard({ match, balls }) {
  const innings = match.activeInnings;

  if (!innings) {
    return (
      <section className="panel scoreboard" id="live">
        <h1>{match.title}</h1>
        <p className="muted">Waiting for the next innings.</p>
      </section>
    );
  }

  const batting = match.teams.find(
    team => team.id === innings.battingTeamId
  );

  const bowling = match.teams.find(
    team => team.id === innings.bowlingTeamId
  );

  const latest = balls.at(-1);

  const score =
    latest &&
    latest.seq > match.lastSeq &&
    latest.inningsId === innings.id
      ? latest.scoreboard
      : innings.scoreboard;

  const limit = match.oversLimit * 6;

  const remainingBalls = Math.max(
    0,
    limit - score.legalBalls
  );

  const remainingRuns =
    innings.targetRuns == null
      ? null
      : Math.max(0, innings.targetRuns - score.runs);

  return (
    <section
      className="panel scoreboard dashboard-scoreboard"
      id="live"
      aria-label="Live cricket scoreboard"
    >
      <div className="match-meta">
        <span className="live-label">
          <span className="simulation-dot" aria-hidden="true" />
          LIVE SIMULATION
        </span>

        <span>{match.oversLimit}-over match</span>
      </div>

      <h1>
        {match.title.replace(/\s*-\s*Live Simulation$/i, '')}
      </h1>

      <p className="match-subtitle">
        Cycle {match.currentCycle} / Innings {match.currentInnings}
      </p>

      <div className="team-score">
        <div className="team-info">
          <div className="team-avatar">
            {batting?.shortName || '--'}
          </div>
          <div>
            <strong>{batting?.name || 'Batting team'}</strong>
            <span className="muted">Batting</span>
          </div>
        </div>

        <div className="score">
          {score.runs}/{score.wickets}
        </div>
      </div>

      <div className="score-metrics">
        <div>
          <span>Overs</span>
          <strong>{score.overs}/{match.oversLimit}</strong>
        </div>
        <div>
          <span>Current run rate</span>
          <strong>{score.runRate.toFixed(2)}</strong>
        </div>
        <div>
          <span>Required run rate</span>
          <strong>
            {score.requiredRunRate == null
              ? '—'
              : score.requiredRunRate.toFixed(2)}
          </strong>
        </div>
      </div>

      <div
        className="over-track"
        role="progressbar"
        aria-label="Innings progress"
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(limit, score.legalBalls)}
      >
        <div style={{
          width: `${Math.min(100, score.legalBalls / limit * 100)}%`,
        }} />
      </div>

      <div className="bowling-team">
        <div className="team-info">
          <div className="team-avatar secondary">
            {bowling?.shortName || '--'}
          </div>
          <div>
            <strong>{bowling?.name || 'Bowling team'}</strong>
            <span className="muted">Bowling</span>
          </div>
        </div>

        {innings.freeHit && (
          <span className="free-hit">FREE HIT</span>
        )}
      </div>

      {remainingRuns !== null && (
        <div className="chase-message">
          <span>Target: {innings.targetRuns}</span>
          <strong>
            {remainingRuns === 0
              ? 'Target reached'
              : `${remainingRuns} runs needed from ${remainingBalls} balls`}
          </strong>
        </div>
      )}

      <div className="player-grid">
        <div>
          <span>Striker</span>
          <strong>{innings.striker?.name || '—'}</strong>
        </div>
        <div>
          <span>Non-striker</span>
          <strong>{innings.nonStriker?.name || '—'}</strong>
        </div>
        <div>
          <span>Bowler</span>
          <strong>{innings.bowler?.name || '—'}</strong>
        </div>
      </div>
    </section>
  );
}

function RecentBalls({ balls }) {
  const stats = deliveryStatistics(balls);
  const latest = balls.at(-1);

  return (
    <section className="panel dashboard-recent">
      <div className="section-heading">
        <h2>Recent deliveries</h2>
        <span className="muted">{balls.length} recorded</span>
      </div>

      {balls.length === 0 ? (
        <p className="muted">
          Waiting for the first delivery of this innings.
        </p>
      ) : (
        <>
          <ol className="recent-balls">
            {balls.map(ball => (
              <li
                key={ball.seq}
                className={`ball-chip ${deliveryKind(ball)}`}
                title={`Delivery ${ball.seq}: ${describeBall(ball)}`}
                aria-label={describeBall(ball)}
              >
                {ballLabel(ball)}
              </li>
            ))}
          </ol>

          <div className="delivery-legend">
            <span><i className="legend-wicket" />Wicket</span>
            <span><i className="legend-boundary" />Boundary</span>
            <span><i className="legend-extra" />Extra</span>
          </div>

          <div className="recent-stat-grid">
            <div><strong>{stats.runs}</strong><span>Runs</span></div>
            <div><strong>{stats.wickets}</strong><span>Wickets</span></div>
            <div><strong>{stats.boundaries}</strong><span>Boundaries</span></div>
          </div>

          <p className="muted recent-caption">
            From the last {balls.length} deliveries of this innings.
          </p>

          <article className="latest-delivery">
            <div className="section-heading">
              <h3>Latest delivery</h3>
              <span className="muted">#{latest.seq}</span>
            </div>

            <div className="latest-delivery-detail">
              <span className={`ball-chip ${deliveryKind(latest)}`}>
                {ballLabel(latest)}
              </span>
              <div>
                <strong>
                  {latest.overNumber}.{latest.ballNumber}
                  {' / '}
                  {latest.scoreboard.runs}/{latest.scoreboard.wickets}
                </strong>

                <p>{latest.commentary || describeBall(latest)}</p>

                <span className="muted">
                  {commentarySource(latest)}
                </span>
              </div>
            </div>
          </article>
        </>
      )}

      <a className="dashboard-link" href="#commentary">
        View ball-by-ball commentary <span aria-hidden="true">→</span>
      </a>
    </section>
  );
}

function LiveFeed({ balls }) {
  const [filter, setFilter] = useState('all');

  const filtered = filterDeliveries(balls, filter);

  return (
    <section
      className="panel feed"
      id="commentary"
      aria-label="Ball-by-ball feed"
    >
      <div className="section-heading">
        <h2>Ball-by-ball commentary</h2>
        <span className="muted">Latest first</span>
      </div>

      <div className="delivery-filters" aria-label="Filter deliveries">
        {FILTERS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <p className="muted">
          {balls.length
            ? 'No matching deliveries in the recent feed.'
            : 'Waiting for live deliveries.'}
        </p>
      ) : (
        <ol
          className="feed-list"
          aria-label="Recorded deliveries, latest first"
          tabIndex={0}
        >
          {[...filtered].reverse().map(ball => (
            <li className="feed-item" key={ball.seq}>
              <span className={`ball-chip ${deliveryKind(ball)}`}>
                {ballLabel(ball)}
              </span>

              <div className="feed-detail">
                <strong>
                  {ball.overNumber}.{ball.ballNumber}
                  {' / '}
                  {ball.scoreboard.runs}/{ball.scoreboard.wickets}
                </strong>

                <p>{ball.commentary || describeBall(ball)}</p>

                <span className="muted">
                  Cycle {ball.cycle} / Innings {ball.innings}
                  {' / '}
                  {commentarySource(ball)}
                </span>
              </div>

              <span className="sequence">#{ball.seq}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function getNavigationSection() {
  const section = window.location.hash.slice(1);

  return NAVIGATION.some(([id]) => id === section)
    ? section
    : 'live';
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

  const [offline, setOffline] = useState(
    () => !navigator.onLine
  );

  useEffect(() => {
    saveOfflineSnapshot(match, balls);
  }, [match, balls]);

  useEffect(() => {
    function updateConnection() {
      setOffline(!navigator.onLine);
    }

    window.addEventListener('online', updateConnection);
    window.addEventListener('offline', updateConnection);

    return () => {
      window.removeEventListener('online', updateConnection);
      window.removeEventListener('offline', updateConnection);
    };
  }, []);

  const [activeSection, setActiveSection] = useState(
    getNavigationSection
  );

  useEffect(() => {
    function updateSection() {
      setActiveSection(getNavigationSection());
    }

    window.addEventListener('hashchange', updateSection);

    return () => {
      window.removeEventListener('hashchange', updateSection);
    };
  }, []);

  const matchId = match?.id;

  useEffect(() => {
    if (!matchId || !window.location.hash) return;

    const frame = window.requestAnimationFrame(() => {
      document.getElementById(getNavigationSection())
        ?.scrollIntoView({ block: 'start' });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [matchId]);

  const connectionStatus = offline ? 'offline' : status;

  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to match
      </a>

      <header className="site-header">
        <div className="header-inner">
          <a className="brand" href="/" aria-label="Krikbuzz Live home">
            <img src="/icons/icon-192.png" alt="" />
            <span className="brand-wordmark">
              krikbuzz <span>LIVE</span>
            </span>
          </a>

          <ConnectionStatus status={connectionStatus} />
        </div>

        {match && (
          <nav className="match-navigation" aria-label="Match navigation">
            {NAVIGATION.map(([id, label]) => (
              <a
                key={id}
                href={`#${id}`}
                aria-current={
                  activeSection === id ? 'location' : undefined
                }
              >
                {label}
              </a>
            ))}
          </nav>
        )}
      </header>

      <main className="page" id="main-content" tabIndex={-1}>
        {offline && (
          <div className="error-banner" role="status">
            <span>Offline. Scores are not updating.</span>
            <a className="offline-link" href="/offline.html">
              Open saved scorecard
            </a>
          </div>
        )}

        {error && (
          <div className="error-banner" role="alert">
            <span>{error}</span>
            <button type="button" onClick={reload}>Reload match</button>
          </div>
        )}

        {!match ? (
          <section className="panel loading dashboard-loading" aria-busy="true">
            <h1>Loading live match...</h1>
            <p className="muted">Connecting to the match server.</p>
            <div className="loading-placeholder" aria-hidden="true" />
          </section>
        ) : (
          <div className="dashboard-layout">
            <div className="dashboard-overview">
              <Scoreboard match={match} balls={balls} />

              <RecentBalls
                balls={getRecentDeliveries(
                  balls,
                  match.activeInnings?.id
                )}
              />
            </div>

            <OverAnalytics
              balls={balls}
              inningsId={match.activeInnings?.id}
            />

            <div className="dashboard-content">
              <div className="dashboard-column">
                <LiveFeed balls={balls} />

                <div id="highlights">
                  <InningsSummaryPanel
                    key={`summary-${match.id}`}
                    matchId={match.id}
                    cycle={match.currentCycle}
                    innings={match.currentInnings}
                  />
                </div>
              </div>

              <div className="dashboard-column">
                <div id="ask-ai">
                  <MatchQAPanel
                    key={match.id}
                    matchId={match.id}
                    latestSeq={Math.max(
                      match.lastSeq,
                      balls.at(-1)?.seq || 0
                    )}
                  />
                </div>

                <div id="fan-zone">
                  <FanPanel
                    matchId={match.id}
                    connectionStatus={connectionStatus}
                    chatMessages={chatMessages}
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      <footer className="site-footer">
        Simulated cricket match. Not a real-world live score.
      </footer>
    </>
  );
}

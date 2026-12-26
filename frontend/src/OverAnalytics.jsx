import React from 'react';

import { getCompletedOvers } from './overAnalytics.js';

export default function OverAnalytics({
  balls,
  inningsId,
}) {
  const overs = getCompletedOvers(balls, inningsId);

  const totalRuns = overs.reduce(
    (sum, over) => sum + over.runs, 0
  );

  const totalWickets = overs.reduce(
    (sum, over) => sum + over.wickets, 0
  );

  const highest = overs.reduce(
    (best, over) =>
      !best || over.runs > best.runs ? over : best,
    null
  );

  const maxRuns = Math.max(
    1, ...overs.map(over => over.runs)
  );

  return (
    <section
      id="analytics"
      className="panel analytics-panel"
      aria-labelledby="analytics-heading"
    >
      <div className="section-heading">
        <h2 id="analytics-heading">
          Match analytics
        </h2>

        <span className="muted">
          Completed overs
        </span>
      </div>

      {overs.length === 0 ? (
        <p className="muted">
          Runs per over will appear when completed
          over data is available.
        </p>
      ) : (
        <>
          <div className="analytics-summary">
            <div>
              <strong>{totalRuns}</strong>
              <span>Runs shown</span>
            </div>

            <div>
              <strong>{totalWickets}</strong>
              <span>Wickets shown</span>
            </div>

            <div>
              <strong>{highest.runs}</strong>
              <span>Best over: {highest.over}</span>
            </div>
          </div>

          <h3 className="analytics-chart-title">
            Runs per over
          </h3>

          <ol
            className="analytics-bars"
            style={{
              gridTemplateColumns:
                `repeat(${overs.length}, minmax(0, 1fr))`,
            }}
            aria-label="Recorded runs and wickets by completed over"
          >
            {overs.map(over => (
              <li
                key={over.over}
                className="analytics-bar-item"
                aria-label={
                  `Over ${over.over}: ${over.runs} runs, ` +
                  `${over.wickets} wickets`
                }
              >
                <strong>{over.runs}</strong>

                <div
                  className="analytics-track"
                  aria-hidden="true"
                >
                  <div
                    className="analytics-bar"
                    style={{
                      height: `${over.runs / maxRuns * 100}%`,
                    }}
                  />
                </div>

                <span>Ov {over.over}</span>

                <span className={
                  over.wickets
                    ? 'analytics-wicket'
                    : 'muted'
                }>
                  {over.wickets}W
                </span>
              </li>
            ))}
          </ol>

          <p className="analytics-caption">
            Up to six completed overs from loaded match
            history. Runs include extras. W indicates wickets.
          </p>
        </>
      )}
    </section>
  );
}

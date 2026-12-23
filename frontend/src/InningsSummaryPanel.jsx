import React, {
  useEffect,
  useState,
} from 'react';

import { apiRequest } from './api.js';

export default function InningsSummaryPanel({
  matchId,
  cycle,
  innings,
}) {
  const [summaries, setSummaries] = useState([]);

  const [loading, setLoading] = useState(true);

  const [error, setError] = useState('');

  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    let timer;
    let request;

    async function load() {
      let nextDelay = 15000;

      request = new AbortController();

      const timeout = window.setTimeout(
        () => request.abort(),
        10000
      );

      try {
        const result = await apiRequest(
          `/api/matches/${encodeURIComponent(matchId)}/innings-summaries`,

          {
            signal: request.signal,
          }
        );

        if (!active) return;

        if (!Array.isArray(result?.summaries)) {
          throw new Error(
            'Invalid innings summary response'
          );
        }

        setSummaries(result.summaries);
        setError('');

        const pending = result.summaries.some(
          (summary) =>
            summary.status === 'pending' ||
            summary.status === 'processing'
        );

        nextDelay = pending ? 15000 : 60000;

      } catch {
        if (active) {
          setError(
            'Unable to refresh innings highlights.'
          );
        }

      } finally {
        window.clearTimeout(timeout);

        if (active) {
          setLoading(false);

          timer = window.setTimeout(
            load,
            nextDelay
          );
        }
      }
    }

    void load();

    return () => {
      active = false;

      window.clearTimeout(timer);

      request?.abort();
    };
  }, [
    matchId,
    cycle,
    innings,
    refresh,
  ]);

  return (
    <section
      className="panel innings-summary-panel"
      aria-labelledby="innings-summary-heading"
      aria-busy={loading}
    >
      <div className="innings-summary-heading">
        <h2 id="innings-summary-heading">
          Innings Highlights
        </h2>

        <button
          type="button"
          className="innings-refresh"
          onClick={() =>
            setRefresh((value) => value + 1)
          }
        >
          Refresh
        </button>
      </div>

      {loading && (
        <p className="muted" role="status">
          Loading innings highlights...
        </p>
      )}

      {error && (
        <p className="fan-error" role="alert">
          {error}
        </p>
      )}

      {!loading &&
        !error &&
        summaries.length === 0 && (
          <p className="muted">
            The first summary will appear
            after an innings ends.
          </p>
      )}

      <div className="innings-summary-list">
        {summaries.slice(0, 2).map(
          (summary) => (
            <article
              className="innings-summary-card"
              key={summary.inningsId}
            >
              <div className="innings-summary-meta">
                <strong>
                  {summary.battingTeam}
                </strong>

                <span className="muted">
                  Cycle {summary.cycle}
                  {' · '}
                  Innings {summary.innings}
                </span>
              </div>

              {summary.status === 'completed' ? (
                <>
                  <span className="innings-summary-source">
                    {summary.source === 'gemini'
                      ? 'Gemini-selected highlights'
                      : 'Match-data highlights'}
                  </span>

                  <ol className="innings-highlight-list">
                    {summary.highlights.map(
                      (highlight) => (
                        <li key={highlight.key}>
                          {highlight.text}
                        </li>
                      )
                    )}
                  </ol>
                </>
              ) : (
                <p className="muted" role="status">
                  {summary.status === 'failed'
                    ? 'AI highlights are temporarily unavailable.'
                    : 'Generating innings highlights...'}
                </p>
              )}
            </article>
          )
        )}
      </div>
    </section>
  );
}

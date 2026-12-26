import React, {
  useEffect,
  useState,
} from 'react';

import { apiRequest } from './api.js';
import ChatPanel from './ChatPanel.jsx';
import PushPanel from './PushPanel.jsx';

const REFRESH_INTERVAL_MS = 2500;

const BUCKETS = ['0-5', '6-10', '11+'];

const STATUS_LABELS = {
  pending: 'Submitted',
  locked: 'Locked',
  scored: 'Scored',
  void: 'Cancelled',
};

function authHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
  };
}

function jsonHeaders(token) {
  return {
    'Content-Type': 'application/json',
    ...(token ? authHeaders(token) : {}),
  };
}

function formatRequestError(error) {
  if (error.status === 401) {
    return 'Invalid credentials or expired session.';
  }

  if (error.status === 403) {
    return 'You do not have permission for this action.';
  }

  if (error.status === 409) {
    return 'This prediction window has changed or a prediction already exists.';
  }

  if (error.status === 429) {
    return 'Too many requests. Please try again shortly.';
  }

  return error.message || 'Request failed.';
}

function AccountForm({
  onAuthenticated,
}) {
  const [mode, setMode] =
    useState('login');

  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState('');

  async function handleSubmit(event) {
    event.preventDefault();

    if (busy) return;

    setBusy(true);
    setError('');

    const fields = new FormData(
      event.currentTarget
    );

    const payload = {
      email: String(fields.get('email')).trim(),

      password: String(fields.get('password')),
    };

    if (mode === 'signup') {
      payload.name = String(
        fields.get('name')
      ).trim();
    }

    try {
      const result = await apiRequest(
        `/api/auth/${mode}`,
        {
          method: 'POST',

          headers: jsonHeaders(),

          body: JSON.stringify(payload),
        }
      );

      if (!result.token || !result.user?.id) {
        throw new Error(
          'Invalid authentication response'
        );
      }

      onAuthenticated(result);
    } catch (requestError) {
      setError(
        formatRequestError(requestError)
      );
    } finally {
      setBusy(false);
    }
  }

  function switchMode(nextMode) {
    setError('');
    setMode(nextMode);
  }

  return (
    <div className="fan-account">
      <div
        className="fan-auth-tabs"
        aria-label="Account options"
      >
        <button
          type="button"
          aria-pressed={mode === 'login'}
          disabled={busy}
          onClick={() => switchMode('login')}
        >
          Login
        </button>

        <button
          type="button"
          aria-pressed={mode === 'signup'}
          disabled={busy}
          onClick={() => switchMode('signup')}
        >
          Sign up
        </button>
      </div>

      <form
        key={mode}
        className="fan-form"
        onSubmit={handleSubmit}
      >
        {mode === 'signup' && (
          <label>
            Name

            <input
              name="name"
              autoComplete="name"
              minLength={2}
              maxLength={100}
              required
              disabled={busy}
            />
          </label>
        )}

        <label>
          Email

          <input
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
            disabled={busy}
          />
        </label>

        <label>
          Password

          <input
            name="password"
            type="password"

            autoComplete={
              mode === 'signup'
                ? 'new-password'
                : 'current-password'
            }

            minLength={
              mode === 'signup' ? 8 : 1
            }

            maxLength={72}
            required
            disabled={busy}
          />
        </label>

        {mode === 'signup' && (
          <span className="muted">
            Use at least 8 characters.
          </span>
        )}

        {error && (
          <p className="fan-error" role="alert">
            {error}
          </p>
        )}

        <button
          className="fan-primary"
          type="submit"
          disabled={busy}
        >
          {busy
            ? 'Please wait...'
            : mode === 'signup'
              ? 'Create fan account'
              : 'Login'}
        </button>
      </form>
    </div>
  );
}

function Leaderboard({
  entries,
  loaded,
}) {
  return (
    <div className="fan-section">
      <h3>Live leaderboard</h3>

      {!loaded ? (
        <p className="muted">
          Loading leaderboard...
        </p>
      ) : entries.length === 0 ? (
        <p className="muted">
          No predictions have been scored yet.
        </p>
      ) : (
        <div className="fan-table-scroll">
          <table className="fan-table">
            <caption className="sr-only">
              Match prediction leaderboard
            </caption>

            <thead>
              <tr>
                <th scope="col">Rank</th>
                <th scope="col">Fan</th>
                <th scope="col">Points</th>
              </tr>
            </thead>

            <tbody>
              {entries.map((entry) => (
                <tr key={entry.userId}>
                  <td>{entry.rank}</td>

                  <td>{entry.name}</td>

                  <td className="fan-points">
                    {entry.points}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="muted">
        Points accumulate across match cycles.
      </p>
    </div>
  );
}

function PredictionHistory({
  predictions,
}) {
  return (
    <div className="fan-section">
      <h3>My recent predictions</h3>

      {predictions.length === 0 ? (
        <p className="muted">
          You have not made a prediction yet.
        </p>
      ) : (
        <ul className="prediction-history">
          {predictions.slice(0, 5).map(
            (prediction) => (
              <li key={prediction.id}>
                <div>
                  <strong>
                    {prediction.bucket} runs
                  </strong>

                  <span className="muted">
                    Cycle {prediction.cycle}
                    {' Â· '}
                    Innings {prediction.innings}
                    {' Â· '}
                    Over {prediction.displayOver}
                  </span>

                  {prediction.actualRuns !== null &&
                    prediction.actualRuns !== undefined && (
                      <span className="muted">
                        Actual: {prediction.actualRuns} runs
                      </span>
                    )}
                </div>

                <div className="prediction-result">
                  <span
                    className={
                      `prediction-status ${prediction.status}`
                    }
                  >
                    {STATUS_LABELS[prediction.status]
                      || prediction.status}
                  </span>

                  {prediction.status === 'scored' && (
                    <strong>
                      +{prediction.points} pts
                    </strong>
                  )}
                </div>
              </li>
            )
          )}
        </ul>
      )}
    </div>
  );
}

export default function FanPanel({
  matchId,
  connectionStatus,
  chatMessages = [],
}) {
  // JWT is kept in memory and is not persisted
  // in browser storage.
  const [session, setSession] =
    useState(null);

  const [snapshot, setSnapshot] =
    useState(null);

  const [selection, setSelection] =
    useState(null);

  const [busy, setBusy] =
    useState(false);

  const [message, setMessage] =
    useState('');

  const [error, setError] =
    useState('');

  const [refreshError, setRefreshError] =
    useState('');

  const [revision, setRevision] =
    useState(0);

  const token = session?.token || null;

  const connected =
    connectionStatus === 'connected';

  const isFan =
    session?.user?.role === 'fan';

  useEffect(() => {
    if (!connected) return;

    let stopped = false;
    let inFlight = false;

    const controller =
      new AbortController();

    const base =
      `/api/matches/${encodeURIComponent(matchId)}`;

    async function refresh() {
      if (stopped || inFlight) return;

      inFlight = true;

      try {
        const tasks = [
          apiRequest(
            `${base}/predictions/window`,
            { signal: controller.signal }
          ),

          apiRequest(
            `${base}/leaderboard`,
            { signal: controller.signal }
          ),
        ];

        if (token && isFan) {
          tasks.push(
            apiRequest(
              `${base}/predictions`,
              {
                headers: authHeaders(token),

                signal: controller.signal,
              }
            )
          );
        }

        const [
          windowResponse,
          leaderboardResponse,
          predictionsResponse,
        ] = await Promise.all(tasks);

        if (stopped) return;

        setSnapshot({
          token,
          window: windowResponse.window,

          leaderboard:
            leaderboardResponse.leaderboard || [],

          predictions:
            predictionsResponse?.predictions || [],
        });

        setRefreshError('');
      } catch (requestError) {
        if (stopped) return;

        if (requestError.status === 401 && token) {
          setSession(null);

          setError(
            'Session expired. Please login again.'
          );

          return;
        }

        setRefreshError(
          'Unable to refresh fan data. Retrying automatically.'
        );
      } finally {
        inFlight = false;
      }
    }

    void refresh();

    const timer = setInterval(
      refresh,
      REFRESH_INTERVAL_MS
    );

    return () => {
      stopped = true;
      clearInterval(timer);
      controller.abort();
    };
  }, [
    matchId,
    token,
    isFan,
    connected,
    revision,
  ]);

  const data =
    snapshot?.token === token
      ? snapshot
      : null;

  const window = data?.window;

  const windowKey = window?.open
    ? `${window.inningsId}:${window.over}`
    : null;

  const selectedBucket =
    selection?.windowKey === windowKey
      ? selection.bucket
      : null;

  const predictions =
    data?.predictions || [];

  const existing = predictions.find(
    (prediction) =>
      prediction.inningsId === window?.inningsId &&
      prediction.over === window?.over
  );

  const canPredict = Boolean(
    connected &&
    isFan &&
    window?.open &&
    !existing &&
    !refreshError &&
    !busy
  );

  function onAuthenticated(result) {
    setSession(result);
    setSnapshot(null);
    setSelection(null);
    setError('');
    setMessage('');
  }

  function logout() {
    setSession(null);
    setSnapshot(null);
    setSelection(null);
    setError('');
    setMessage('Logged out.');
  }

  async function handlePrediction(event) {
    event.preventDefault();

    if (!canPredict || !selectedBucket) {
      return;
    }

    setBusy(true);
    setError('');
    setMessage('');

    const payload = {
      cycle: window.cycle,
      innings: window.innings,
      over: window.over,
      bucket: selectedBucket,
    };

    try {
      const result = await apiRequest(
        `/api/matches/${encodeURIComponent(matchId)}/predictions`,
        {
          method: 'POST',

          headers: jsonHeaders(token),

          body: JSON.stringify(payload),
        }
      );

      setSnapshot((previous) => {
        if (!previous || previous.token !== token) {
          return previous;
        }

        return {
          ...previous,

          predictions: [
            result.prediction,

            ...previous.predictions.filter(
              (prediction) =>
                prediction.id !== result.prediction.id
            ),
          ],
        };
      });

      setMessage(
        `Prediction submitted for over ${window.displayOver}.`
      );

      setSelection(null);
    } catch (requestError) {
      if (requestError.status === 401) {
        setSession(null);
      }

      setError(
        formatRequestError(requestError)
      );
    } finally {
      setBusy(false);

      setRevision(
        (previous) => previous + 1
      );
    }
  }

  return (
    <section
      className="panel fan-panel"
      aria-label="Fan predictions and leaderboard"
    >
      <h2>Fan zone</h2>

      {refreshError && (
        <p className="fan-error" role="status">
          {refreshError}
        </p>
      )}

      {error && (
        <p className="fan-error" role="alert">
          {error}
        </p>
      )}

      {message && (
        <p className="fan-success" role="status">
          {message}
        </p>
      )}

      {!session ? (
        <AccountForm
          onAuthenticated={onAuthenticated}
        />
      ) : (
        <div className="fan-profile">
          <div>
            <span className="muted">
              Signed in as
            </span>

            <strong>
              {session.user.name}
            </strong>

            <span className="muted">
              {session.user.role}
            </span>
          </div>

          <button
            className="fan-secondary"
            type="button"
            onClick={logout}
            disabled={busy}
          >
            Logout
          </button>
        </div>
      )}

      {isFan && (
        <PushPanel
          key={`push:${matchId}:${session.user.id}`}
          matchId={matchId}
          token={token}
        />
      )}

      <div className="fan-section" id="predictions">
        <h3>Predict the next over</h3>

        <p className="muted">
          Correct: +10 points. Adjacent: +3 points.
        </p>

        {!connected ? (
          <p className="muted">
            Predictions are paused until the live
            connection is restored.
          </p>
        ) : !window ? (
          <p className="muted">
            Loading prediction window...
          </p>
        ) : !window.open ? (
          <p className="muted">
            No upcoming over is open for prediction.
          </p>
        ) : (
          <>
            <p className="prediction-window">
              Cycle {window.cycle}
              {' Â· '}
              Innings {window.innings}
              {' Â· '}
              Over {window.displayOver}
            </p>

            <form onSubmit={handlePrediction}>
              <fieldset
                className="prediction-fieldset"
                disabled={!canPredict}
              >
                <legend className="sr-only">
                  Select predicted runs
                </legend>

                <div className="prediction-options">
                  {BUCKETS.map((bucket) => (
                    <label
                      key={bucket}

                      className={
                        `prediction-option ${
                          selectedBucket === bucket ||
                          existing?.bucket === bucket
                            ? 'selected'
                            : ''
                        }`
                      }
                    >
                      <input
                        type="radio"
                        name="prediction-bucket"
                        value={bucket}

                        checked={
                          (
                            selectedBucket ||
                            existing?.bucket
                          ) === bucket
                        }

                        onChange={() => {
                          setSelection({
                            windowKey,
                            bucket,
                          });
                        }}
                      />

                      <strong>{bucket}</strong>

                      <span>runs</span>
                    </label>
                  ))}
                </div>

                <button
                  type="submit"
                  className="fan-primary"
                  disabled={!canPredict || !selectedBucket}
                >
                  {busy
                    ? 'Submitting...'
                    : existing
                      ? 'Prediction submitted'
                      : !session
                        ? 'Login to predict'
                        : !isFan
                          ? 'Fan account required'
                          : 'Submit prediction'}
                </button>
              </fieldset>
            </form>

            {existing && (
              <p className="fan-success">
                Your prediction: {existing.bucket} runs.
              </p>
            )}
          </>
        )}
      </div>

      {isFan && (
        <PredictionHistory
          predictions={predictions}
        />
      )}

      <Leaderboard
        entries={data?.leaderboard || []}
        loaded={Boolean(data)}
      />

      <ChatPanel
        key={`chat:${matchId}:${session?.user?.id || 'guest'}`}
        matchId={matchId}
        session={session}
        connectionStatus={connectionStatus}
        liveMessages={chatMessages}
        onSessionExpired={() => {
          setSession(null);

          setError(
            'Session expired. Please login again.'
          );
        }}
      />
    </section>
  );
}

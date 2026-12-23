import React, {
  useEffect,
  useState,
} from 'react';

import {
  apiRequest,
} from './api.js';

import {
  decodeVapidPublicKey,
  sameApplicationKey,
} from './pushUtils.js';

export default function PushPanel({
  matchId,
  token,
}) {
  const [config, setConfig] = useState(null);

  const [registration, setRegistration] =
    useState(null);

  const [subscription, setSubscription] =
    useState(null);

  const [confirmed, setConfirmed] =
    useState(false);

  const [busy, setBusy] = useState(false);

  const [loading, setLoading] = useState(true);

  const [message, setMessage] = useState('');

  const [error, setError] = useState('');

  const [revision, setRevision] = useState(0);

  const supported =
    window.isSecureContext &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

  const base =
    `/api/matches/${encodeURIComponent(matchId)}`;

  useEffect(() => {
    if (!supported) return;

    let active = true;

    let timer;

    const controller = new AbortController();

    async function load() {
      setLoading(true);
      setError('');

      try {
        const [settings, worker] =
          await Promise.all([
            apiRequest(
              `${base}/push-key`,

              { signal: controller.signal }
            ),

            Promise.race([
              navigator.serviceWorker.ready,

              new Promise((_, reject) => {
                timer = window.setTimeout(
                  () => reject(
                    new Error(
                      'Notification service is not ready. Reload or try again.'
                    )
                  ),
                  10000
                );
              }),
            ]),
          ]);

        const current =
          await worker.pushManager
            .getSubscription();

        if (!active) return;

        setConfig(settings);

        setRegistration(worker);

        setSubscription(current);

        setConfirmed(false);

      } catch {
        if (active) {
          setError(
            'Unable to initialize wicket alerts. Try again.'
          );
        }
      } finally {
        window.clearTimeout(timer);

        if (active) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      active = false;

      controller.abort();

      window.clearTimeout(timer);
    };
  }, [base, supported, revision]);

  function headers() {
    return {
      Authorization: `Bearer ${token}`,

      'Content-Type': 'application/json',
    };
  }

  async function enableAlerts() {
    if (
      busy ||
      !registration ||
      !config?.enabled
    ) return;

    setBusy(true);

    setMessage('');
    setError('');

    let newlyCreated = null;

    try {
      const publicKey =
        decodeVapidPublicKey(
          config.publicKey
        );

      const permission =
        await Notification.requestPermission();

      if (permission !== 'granted') {
        throw new Error(
          'Notification permission was not granted. Check your browser site settings.'
        );
      }

      let current =
        await registration.pushManager
          .getSubscription();

      if (
        current &&
        !sameApplicationKey(current, publicKey)
      ) {
        throw new Error(
          'Notification keys changed. Disable the existing browser subscription first.'
        );
      }

      if (!current) {
        current =
          await registration.pushManager.subscribe({
            userVisibleOnly: true,

            applicationServerKey: publicKey,
          });

        newlyCreated = current;
      }

      const response = await apiRequest(
        `${base}/push-subscriptions`,

        {
          method: 'POST',

          headers: headers(),

          body: JSON.stringify(
            current.toJSON()
          ),

          signal: AbortSignal.timeout(10000),
        }
      );

      if (response?.subscribed !== true) {
        throw new Error(
          'Subscription was not confirmed'
        );
      }

      setSubscription(current);
      setConfirmed(true);

      setMessage(
        'Wicket alerts enabled for this browser.'
      );

    } catch (requestError) {
      if (newlyCreated) {
        try {
          await newlyCreated.unsubscribe();
        } catch {
          // Browser permissions can be changed
          // manually if cleanup is unavailable.
        }
      }

      setConfirmed(false);

      setError(
        requestError.status === 409
          ? 'This browser is registered to another account. Disable the existing browser subscription, then enable again.'
          : requestError.message ||
            'Unable to enable notifications.'
      );

      try {
        setSubscription(
          await registration.pushManager
            .getSubscription()
        );
      } catch {
        // Preserve the previous UI state.
      }

    } finally {
      setBusy(false);
    }
  }

  async function disableAlerts() {
    if (busy || !registration) return;

    setBusy(true);

    setMessage('');
    setError('');

    try {
      const current =
        await registration.pushManager
          .getSubscription();

      if (current) {
        await apiRequest(
          `${base}/push-subscriptions/unsubscribe`,

          {
            method: 'POST',

            headers: headers(),

            body: JSON.stringify({
              endpoint: current.endpoint,
            }),

            signal: AbortSignal.timeout(10000),
          }
        );

        await current.unsubscribe();
      }

      const remaining =
        await registration.pushManager
          .getSubscription();

      setSubscription(remaining);
      setConfirmed(false);

      if (remaining) {
        throw new Error(
          'Browser subscription still exists. Retry or revoke notification permission.'
        );
      }

      setMessage(
        'Wicket alerts disabled for this browser.'
      );

    } catch (requestError) {
      setConfirmed(false);

      setError(
        requestError.message ||
        'Unable to disable notifications.'
      );

    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fan-section push-panel">
      <div className="push-heading">
        <h3>Wicket alerts</h3>

        <span
          className={
            `push-indicator ${
              confirmed ? 'enabled' : ''
            }`
          }
        >
          {confirmed
            ? 'Enabled'
            : subscription
              ? 'Not confirmed'
              : 'Off'}
        </span>
      </div>

      {!supported ? (
        <p className="muted">
          Browser push notifications require a
          supported browser and HTTPS or localhost.
        </p>
      ) : loading ? (
        <p className="muted" role="status">
          Checking notification support...
        </p>
      ) : (
        <>
          <p className="muted">
            Receive wicket notifications even when
            the match tab is closed.
          </p>

          {!config?.enabled && (
            <p className="muted">
              Notifications are currently unavailable.
            </p>
          )}

          {subscription && !confirmed && (
            <p className="muted">
              A browser subscription exists.
              Select Enable alerts to confirm it
              for this account.
            </p>
          )}

          <div className="push-actions">
            <button
              type="button"
              className="fan-primary"
              disabled={
                busy ||
                confirmed ||
                !config?.enabled ||
                !registration
              }
              onClick={enableAlerts}
            >
              {busy
                ? 'Please wait...'
                : confirmed
                  ? 'Alerts enabled'
                  : 'Enable wicket alerts'}
            </button>

            {subscription && (
              <button
                type="button"
                className="fan-secondary"
                disabled={busy}
                onClick={disableAlerts}
              >
                Disable alerts
              </button>
            )}

            {!registration && (
              <button
                type="button"
                className="fan-secondary"
                onClick={() =>
                  setRevision(
                    (value) => value + 1
                  )
                }
              >
                Try again
              </button>
            )}
          </div>

          <p className="muted">
            Alerts can continue after logout.
            Disable them here or through browser
            site permissions.
          </p>
        </>
      )}

      {message && (
        <p
          className="fan-success"
          role="status"
        >
          {message}
        </p>
      )}

      {error && (
        <p
          className="fan-error"
          role="alert"
        >
          {error}
        </p>
      )}
    </div>
  );
}

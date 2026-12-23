import {
  useEffect,
  useState,
} from 'react';

import {
  getMatch,
  getBallHistory,
  createMatchSocket,
} from './api.js';

const MAX_VISIBLE_BALLS = 50;

const INITIAL_HISTORY_SIZE = 24;

const MAX_RETRY_DELAY_MS = 10000;

export function useLiveMatch(
  matchId = 'demo'
) {
  const [match, setMatch] =
    useState(null);

  const [balls, setBalls] =
    useState([]);

  const [chatMessages, setChatMessages] =
    useState([]);

  const [status, setStatus] =
    useState('loading');

  const [error, setError] =
    useState(null);

  const [revision, setRevision] =
    useState(0);

  useEffect(() => {
    let stopped = false;

    let socket = null;

    let retryTimer = null;

    let retryAttempt = 0;

    let cursor = 0;

    let refreshing = false;

    let refreshRequested = false;

    const controller =
      new AbortController();

    setMatch(null);
    setBalls([]);
    setChatMessages([]);
    setError(null);
    setStatus('loading');

    function applyMatch(snapshot) {
      if (stopped) {
        return;
      }

      setMatch((previous) => {
        if (
          previous &&
          previous.lastSeq > snapshot.lastSeq
        ) {
          return previous;
        }

        return snapshot;
      });
    }

    async function refreshMatch() {
      refreshRequested = true;

      if (refreshing || stopped) {
        return;
      }

      refreshing = true;

      try {
        while (
          refreshRequested &&
          !stopped
        ) {
          refreshRequested = false;

          const snapshot =
            await getMatch(
              matchId,
              controller.signal
            );

          applyMatch(snapshot);
        }
      } catch (requestError) {
        if (!stopped) {
          console.warn(
            'Match refresh failed:',
            requestError.message
          );
        }
      } finally {
        refreshing = false;
      }
    }

    function scheduleRetry(action) {
      if (stopped) {
        return;
      }

      clearTimeout(retryTimer);

      const delay = Math.min(
        500 * 2 ** retryAttempt,

        MAX_RETRY_DELAY_MS
      );

      retryAttempt += 1;

      setStatus('reconnecting');

      retryTimer = setTimeout(
        action,
        delay
      );
    }

    function connect() {
      if (stopped) {
        return;
      }

      setStatus('connecting');

      let connection;

      try {
        connection =
          createMatchSocket(
            matchId,
            cursor
          );
      } catch (connectionError) {
        setError(
          connectionError.message
        );

        scheduleRetry(connect);

        return;
      }

      socket = connection;

      connection.onopen = () => {
        if (stopped) {
          return;
        }

        retryAttempt = 0;

        setError(null);

        setStatus('connected');

        void refreshMatch();
      };

      connection.onmessage =
        (message) => {
          if (stopped) {
            return;
          }

          try {
            const event =
              JSON.parse(message.data);

            if (event.type === 'chat') {
              const chat = event.message;

              if (
                event.matchId !== matchId ||
                chat?.matchId !== matchId ||
                chat.id == null ||
                typeof chat.text !== 'string' ||
                typeof chat.name !== 'string' ||
                !Number.isFinite(
                  Date.parse(chat.createdAt)
                )
              ) {
                return;
              }

              setChatMessages((previous) => [
                ...previous.filter(
                  (message) =>
                    String(message.id) !==
                    String(chat.id)
                ),
                chat,
              ].slice(-50));

              return;
            }

            if (event.type !== 'ball') {
              return;
            }

            if (
              event.matchId !== matchId ||
              !Number.isInteger(event.seq)
            ) {
              throw new Error(
                'Invalid ball event'
              );
            }

            if (event.seq <= cursor) {
              // Ignore already processed events.
              return;
            }

            if (event.seq !== cursor + 1) {
              throw new Error(
                'Missing sequence; reconnecting'
              );
            }

            cursor = event.seq;

            setBalls((previous) => [
              ...previous,
              event,
            ].slice(
              -MAX_VISIBLE_BALLS
            ));

            void refreshMatch();
          } catch (messageError) {
            setError(
              messageError.message
            );

            connection.close(
              1002,
              'Invalid ball sequence'
            );
          }
        };

      connection.onerror = () => {
        if (!stopped) {
          setError(
            'Live connection interrupted'
          );
        }
      };

      connection.onclose = () => {
        if (
          stopped ||
          socket !== connection
        ) {
          return;
        }

        socket = null;

        scheduleRetry(connect);
      };
    }

    async function initialize() {
      if (stopped) {
        return;
      }

      try {
        const snapshot =
          await getMatch(
            matchId,
            controller.signal
          );

        if (stopped) {
          return;
        }

        const snapshotSeq =
          snapshot.lastSeq;

        const history =
          await getBallHistory(
            matchId,

            Math.max(
              0,
              snapshotSeq -
                INITIAL_HISTORY_SIZE
            ),

            controller.signal
          );

        if (stopped) {
          return;
        }

        applyMatch(snapshot);

        setBalls(
          history
            .filter(
              (ball) =>
                ball.seq <= snapshotSeq
            )
            .sort(
              (a, b) => a.seq - b.seq
            )
            .slice(
              -MAX_VISIBLE_BALLS
            )
        );

        // Deliveries generated after the REST
        // snapshot will arrive through replay.
        cursor = snapshotSeq;

        connect();
      } catch (requestError) {
        if (stopped) {
          return;
        }

        setError(
          requestError.message
        );

        scheduleRetry(initialize);
      }
    }

    void initialize();

    return () => {
      stopped = true;

      clearTimeout(retryTimer);

      controller.abort();

      if (socket) {
        socket.onclose = null;

        socket.close();
      }
    };
  }, [
    matchId,
    revision,
  ]);

  return {
    match,

    balls,

    chatMessages,

    status,

    error,

    reload: () => {
      setRevision(
        (previous) => previous + 1
      );
    },
  };
}
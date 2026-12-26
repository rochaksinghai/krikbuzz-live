import React, {
  useEffect,
  useRef,
  useState,
} from 'react';

import { apiRequest } from './api.js';

const MAX_MESSAGES = 50;
const HISTORY_REFRESH_MS = 15000;

function mergeMessages(previous, incoming) {
  const messages = new Map();

  for (const message of [...previous, ...incoming]) {
    if (message?.id == null) continue;

    messages.set(
      String(message.id),
      message
    );
  }

  return [...messages.values()]
    .sort((a, b) => {
      const timeDifference =
        Date.parse(a.createdAt) -
        Date.parse(b.createdAt);

      return timeDifference ||
        String(a.id).localeCompare(String(b.id));
    })
    .slice(-MAX_MESSAGES);
}

function formatTime(value) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function chatError(error) {
  switch (error.status) {
    case 401:
      return 'Session expired. Please sign in again.';

    case 403:
      return 'A fan account is required.';

    case 422:
      return 'Message rejected by AI moderation.';

    case 429:
      return 'Maximum 5 messages per 10 seconds. Please wait.';

    case 503:
      return 'AI moderation is temporarily unavailable. Your message was not posted. Choose a pre-approved reaction instead.';

    default:
      return error.message || 'Unable to send message.';
  }
}

export default function ChatPanel({
  matchId,
  session,
  connectionStatus,
  liveMessages = [],
  onSessionExpired,
}) {
  const [messages, setMessages] = useState([]);

  const [draft, setDraft] = useState('');

  const [quickReactions, setQuickReactions] =
    useState([]);

  const [sending, setSending] = useState(false);

  const [loaded, setLoaded] = useState(false);

  const [error, setError] = useState('');

  const [historyError, setHistoryError] = useState('');

  const listRef = useRef(null);

  const pinnedToBottom = useRef(true);

  const sendController = useRef(null);

  const connected =
    connectionStatus === 'connected';

  const isFan =
    session?.user?.role === 'fan';

  const endpoint =
    `/api/matches/${encodeURIComponent(matchId)}/chat`;

  useEffect(() => {
    setMessages((previous) =>
      mergeMessages(
        previous,
        liveMessages.filter(
          (message) => message.matchId === matchId
        )
      )
    );
  }, [liveMessages, matchId]);

  useEffect(() => {
    let stopped = false;

    let inFlight = false;

    const controller = new AbortController();

    async function refresh() {
      if (stopped || inFlight) return;

      inFlight = true;

      try {
        const result = await apiRequest(
          endpoint,
          {
            signal: controller.signal,
          }
        );

        if (stopped) return;

        setMessages((previous) =>
          mergeMessages(
            previous,
            result.messages || []
          )
        );

        setQuickReactions(
          Array.isArray(result.quickReactions)
            ? result.quickReactions
                .filter(text =>
                  typeof text === 'string' &&
                  text.length > 0 &&
                  text.length <= 100
                )
                .slice(0, 8)
            : []
        );

        setLoaded(true);

        setHistoryError('');
      } catch {
        if (!stopped) {
          setHistoryError(
            'Unable to refresh chat history.'
          );
        }
      } finally {
        inFlight = false;
      }
    }

    void refresh();

    const timer = connected
      ? setInterval(
          refresh,
          HISTORY_REFRESH_MS
        )
      : null;

    return () => {
      stopped = true;

      clearInterval(timer);

      controller.abort();
    };
  }, [endpoint, connected]);

  useEffect(() => {
    if (
      listRef.current &&
      pinnedToBottom.current
    ) {
      listRef.current.scrollTop =
        listRef.current.scrollHeight;
    }
  }, [messages]);

  useEffect(() => {
    return () => {
      sendController.current?.abort();
    };
  }, []);

  function handleScroll() {
    const element = listRef.current;

    if (!element) return;

    pinnedToBottom.current =
      element.scrollHeight -
      element.scrollTop -
      element.clientHeight < 60;
  }

  async function handleSubmit(event) {
    event.preventDefault();

    const text = draft.trim();

    if (
      !isFan ||
      !connected ||
      sending ||
      sendController.current ||
      !text ||
      text.length > 500
    ) {
      return;
    }

    const controller = new AbortController();

    sendController.current = controller;

    setSending(true);

    setError('');

    try {
      const response = await apiRequest(
        endpoint,
        {
          method: 'POST',

          signal: controller.signal,

          headers: {
            'Content-Type': 'application/json',

            Authorization:
              `Bearer ${session.token}`,
          },

          body: JSON.stringify({ text }),
        }
      );

      if (controller.signal.aborted) return;

      setMessages((previous) =>
        mergeMessages(
          previous,
          [response.message]
        )
      );

      setDraft('');

      pinnedToBottom.current = true;
    } catch (requestError) {
      if (controller.signal.aborted) return;

      if (requestError.status === 401) {
        onSessionExpired?.();
        return;
      }

      setError(
        chatError(requestError)
      );
    } finally {
      sendController.current = null;

      if (!controller.signal.aborted) {
        setSending(false);
      }
    }
  }

  return (
    <div className="fan-section chat-panel" id="chat">

      <div className="section-heading">
        <h3>Live match chat</h3>

        <span className="muted">
          {connected ? 'Live' : 'Offline'}
        </span>
      </div>

      {historyError && (
        <p className="fan-error" role="status">
          {historyError}
        </p>
      )}

      <div
        className="chat-messages"
        ref={listRef}
        onScroll={handleScroll}
        role="log"
        aria-label="Match chat messages"
        aria-live="polite"
        aria-relevant="additions"
        tabIndex={0}
      >
        {messages.length === 0 ? (
          <p className="muted">
            {loaded
              ? 'No messages yet. Start the conversation.'
              : 'Loading chat history...'}
          </p>
        ) : (
          messages.map((message) => (
            <article
              key={message.id}
              className={
                `chat-message ${
                  message.userId === session?.user?.id
                    ? 'own-message'
                    : ''
                }`
              }
            >
              <div className="chat-message-header">
                <strong>
                  {message.name}
                </strong>

                <time dateTime={message.createdAt}>
                  {formatTime(message.createdAt)}
                </time>
              </div>

              <p>{message.text}</p>
            </article>
          ))
        )}
      </div>

      {!session ? (
        <p className="muted">
          Login with a fan account to join the chat.
        </p>
      ) : !isFan ? (
        <p className="muted">
          Only fan accounts can post messages.
        </p>
      ) : (
        <form
          className="chat-form"
          onSubmit={handleSubmit}
        >
          {quickReactions.length > 0 && (
            <div className="chat-quick-reactions">
              <span className="muted">
                Pre-approved reactions
              </span>

              <div
                className="chat-reaction-buttons"
                role="group"
                aria-label="Pre-approved cricket reactions"
              >
                {quickReactions.map(reaction => (
                  <button
                    key={reaction}
                    type="button"
                    disabled={!connected || sending}
                    onClick={() => {
                      setDraft(reaction);
                      setError('');
                    }}
                  >
                    {reaction}
                  </button>
                ))}
              </div>
            </div>
          )}

          <label htmlFor="chat-draft">
            Your message
          </label>

          <textarea
            id="chat-draft"
            value={draft}
            onChange={(event) =>
              setDraft(event.target.value)
            }
            maxLength={500}
            rows={3}
            placeholder="Discuss the match..."
            disabled={!connected || sending}
          />

          <div className="chat-composer-footer">
            <span className="muted">
              {draft.length}/500
            </span>

            <span className="muted">
              5 messages / 10 seconds
            </span>
          </div>

          {error && (
            <p className="fan-error" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            className="fan-primary"
            disabled={
              !connected ||
              sending ||
              !draft.trim()
            }
          >
            {sending
              ? 'Checking message...'
              : connected
                ? 'Send message'
                : 'Reconnecting...'}
          </button>
        </form>
      )}
    </div>
  );
}

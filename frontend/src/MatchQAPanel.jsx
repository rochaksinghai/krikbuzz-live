import React, {
  useEffect,
  useRef,
  useState,
} from 'react';

import { apiRequest } from './api.js';

import VoiceQuestionInput
  from './VoiceQuestionInput.jsx';

import ReadAnswerButton
  from './ReadAnswerButton.jsx';

const QUICK_QUESTIONS = [
  'What is the current score?',
  'Who is the top scorer?',
  'What is the run rate?',
  'Who is on strike?',
  'Who is bowling?',
  'How many runs are needed?',
  'What happened on the last ball?',
];

export default function MatchQAPanel({
  matchId,
  latestSeq,
}) {
  const [question, setQuestion] =
    useState('');

  const [busy, setBusy] =
    useState(false);

  const [answer, setAnswer] =
    useState(null);

  const [error, setError] =
    useState('');

  const requestRef = useRef(null);

  useEffect(() => {
    return () => {
      const controller =
        requestRef.current;

      requestRef.current = null;

      controller?.abort();
    };
  }, []);

  async function askQuestion(value) {
    const text = value.trim();

    if (
      !text ||
      text.length > 300 ||
      requestRef.current
    ) {
      return;
    }

    const controller =
      new AbortController();

    requestRef.current = controller;

    setQuestion(text);
    setBusy(true);
    setError('');
    setAnswer(null);

    const timeout = window.setTimeout(
      () => controller.abort(),
      15000
    );

    try {
      const result = await apiRequest(
        `/api/matches/${encodeURIComponent(matchId)}/ask`,

        {
          method: 'POST',

          signal: controller.signal,

          headers: {
            'Content-Type': 'application/json',
          },

          body: JSON.stringify({
            question: text,
          }),
        }
      );

      if (
        requestRef.current !== controller
      ) {
        return;
      }

      if (
        !result ||
        result.matchId !== matchId ||
        typeof result.answer !== 'string' ||
        typeof result.supported !== 'boolean' ||
        !Number.isInteger(result.asOfSeq) ||
        result.asOfSeq < 0 ||
        !['gemini', 'match-data'].includes(
          result.source
        )
      ) {
        throw new Error(
          'Invalid answer received from the server.'
        );
      }

      setAnswer(result);
    } catch (requestError) {
      if (
        requestRef.current !== controller
      ) {
        return;
      }

      if (controller.signal.aborted) {
        setError(
          'The request timed out. Please try again.'
        );
      } else if (requestError.status === 429) {
        setError(
          'Too many questions. Please wait before trying again.'
        );
      } else {
        setError(
          requestError.message ||
          'Unable to retrieve a match answer.'
        );
      }
    } finally {
      window.clearTimeout(timeout);

      if (
        requestRef.current === controller
      ) {
        requestRef.current = null;

        setBusy(false);
      }
    }
  }

  function handleSubmit(event) {
    event.preventDefault();

    void askQuestion(question);
  }

  const newerDeliveries =
    answer &&
    latestSeq > answer.asOfSeq;

  return (
    <section
      className="panel qa-panel"
      aria-labelledby="qa-heading"
    >
      <h2 id="qa-heading">
        Ask AI
      </h2>

      <p className="qa-description">
        Ask about scores, players, targets
        and recorded deliveries.
      </p>

      <div
        className="qa-quick-questions"
        aria-label="Suggested questions"
      >
        {QUICK_QUESTIONS.map(
          (suggestion) => (
            <button
              key={suggestion}
              type="button"
              disabled={busy}
              onClick={() => {
                void askQuestion(suggestion);
              }}
            >
              {suggestion}
            </button>
          )
        )}
      </div>

      <form
        className="qa-form"
        onSubmit={handleSubmit}
      >
        <VoiceQuestionInput
          disabled={busy}
          onTranscript={setQuestion}
        />

        <label htmlFor="match-question">
          Your question
        </label>

        <textarea
          id="match-question"
          placeholder="Ask about the current match..."
          value={question}
          maxLength={300}
          rows={3}
          required
          disabled={busy}

          onChange={(event) => {
            setQuestion(
              event.target.value
            );
          }}
        />

        <div className="qa-form-footer">
          <span className="muted">
            {question.length}/300
          </span>

          <button
            className="qa-submit"
            type="submit"
            disabled={
              busy ||
              !question.trim()
            }
          >
            {busy
              ? 'Checking match data...'
              : 'Ask question'}
          </button>
        </div>
      </form>

      {busy && (
        <p
          className="qa-loading"
          role="status"
        >
          Retrieving verified match information...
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

      {answer && (
        <div
          className={
            answer.supported
              ? 'qa-answer supported'
              : 'qa-answer unsupported'
          }

          role="status"
          aria-live="polite"
        >
          <span className="qa-source">
            {answer.source === 'gemini'
              ? 'Gemini-selected response'
              : 'Database-based response'}
          </span>

          <p>{answer.answer}</p>

          <ReadAnswerButton
            text={answer.answer}
          />

          <div className="qa-answer-meta">
            <span>
              Cycle {answer.cycle}
            </span>

            <span>
              Innings {answer.innings}
            </span>

            <span>
              Snapshot #{answer.asOfSeq}
            </span>
          </div>

          {newerDeliveries && (
            <p className="qa-snapshot-note">
              New deliveries have occurred.
              Ask again for the latest answer.
            </p>
          )}
        </div>
      )}

      <p className="qa-disclaimer">
        Answers are restricted to recorded
        match facts. Predictions and unsupported
        questions may be refused.
      </p>
    </section>
  );
}

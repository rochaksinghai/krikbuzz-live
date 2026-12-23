import React, {
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  extractFinalTranscript,
  recognitionErrorMessage,
} from './voiceUtils.js';

export default function VoiceQuestionInput({
  disabled,
  onTranscript,
}) {
  const [language, setLanguage] =
    useState('en-IN');

  const [listening, setListening] =
    useState(false);

  const [message, setMessage] =
    useState('');

  const recognitionRef = useRef(null);
  const timerRef = useRef(null);

  const Recognition =
    window.SpeechRecognition ||
    window.webkitSpeechRecognition;

  function release(abort = false) {
    window.clearTimeout(timerRef.current);

    timerRef.current = null;

    const recognition =
      recognitionRef.current;

    recognitionRef.current = null;

    if (!recognition) return;

    recognition.onresult = null;
    recognition.onerror = null;
    recognition.onend = null;
    recognition.onnomatch = null;
    recognition.onstart = null;

    if (abort) {
      try {
        recognition.abort();
      } catch {
        // Already stopped.
      }
    }
  }

  useEffect(() => {
    return () => release(true);
  }, []);

  useEffect(() => {
    if (disabled && recognitionRef.current) {
      release(true);
      setListening(false);
    }
  }, [disabled]);

  function cancel() {
    release(true);
    setListening(false);
    setMessage('Recording cancelled.');
  }

  function startVoice() {
    if (
      disabled ||
      recognitionRef.current ||
      !Recognition
    ) {
      return;
    }

    if (!window.isSecureContext) {
      setMessage(
        'Voice input requires HTTPS or localhost.'
      );
      return;
    }

    if (!navigator.onLine) {
      setMessage(
        'Go online to use voice input.'
      );
      return;
    }

    try {
      const recognition =
        new Recognition();

      recognitionRef.current =
        recognition;

      recognition.lang = language;

      recognition.continuous = false;

      recognition.interimResults = false;

      recognition.maxAlternatives = 1;

      setListening(true);

      setMessage(
        'Waiting for microphone permission...'
      );

      recognition.onstart = () => {
        if (
          recognitionRef.current !== recognition
        ) return;

        setMessage(
          'Listening. Speak your match question.'
        );
      };

      recognition.onresult = (event) => {
        if (
          recognitionRef.current !== recognition
        ) return;

        const transcript =
          extractFinalTranscript(event);

        if (!transcript) return;

        release(true);

        setListening(false);

        onTranscript(transcript);

        setMessage(
          'Question captured. Review and press Ask question.'
        );
      };

      recognition.onerror = (event) => {
        if (
          recognitionRef.current !== recognition
        ) return;

        release(true);
        setListening(false);

        setMessage(
          recognitionErrorMessage(event.error)
        );
      };

      recognition.onnomatch = () => {
        if (
          recognitionRef.current !== recognition
        ) return;

        release(true);
        setListening(false);

        setMessage(
          'Speech could not be recognized. Try again.'
        );
      };

      recognition.onend = () => {
        if (
          recognitionRef.current !== recognition
        ) return;

        release();
        setListening(false);

        setMessage(
          'Microphone stopped. Try again or type your question.'
        );
      };

      timerRef.current = window.setTimeout(
        () => {
          if (
            recognitionRef.current !== recognition
          ) return;

          release(true);

          setListening(false);

          setMessage(
            'Recording timed out. Please try again.'
          );
        },
        20000
      );

      recognition.start();

    } catch {
      release(true);

      setListening(false);

      setMessage(
        'Unable to start the microphone. You can type your question.'
      );
    }
  }

  return (
    <div className="voice-panel">
      {!Recognition ? (
        <p className="muted">
          Voice recognition is not supported in
          this browser. Text questions remain available.
        </p>
      ) : (
        <>
          <div className="voice-controls">
            <label htmlFor="voice-language">
              Voice language
            </label>

            <select
              id="voice-language"
              value={language}
              disabled={disabled || listening}
              onChange={(event) =>
                setLanguage(event.target.value)
              }
            >
              <option value="en-IN">
                English (India)
              </option>

              <option value="hi-IN">
                Hindi
              </option>
            </select>

            <button
              type="button"
              className={
                listening
                  ? 'voice-button recording'
                  : 'voice-button'
              }
              disabled={disabled}
              aria-pressed={listening}
              onClick={
                listening
                  ? cancel
                  : startVoice
              }
            >
              {listening
                ? 'Stop recording'
                : 'Speak question'}
            </button>
          </div>

          <p className="muted">
            Voice is processed by your browser's
            speech recognition service.
          </p>
        </>
      )}

      {message && (
        <p
          className="voice-status"
          role="status"
        >
          {message}
        </p>
      )}
    </div>
  );
}

import React, {
  useEffect,
  useRef,
  useState,
} from 'react';

export default function ReadAnswerButton({
  text,
}) {
  const [speaking, setSpeaking] =
    useState(false);

  const [error, setError] =
    useState('');

  const utteranceRef = useRef(null);

  const supported =
    'speechSynthesis' in window &&
    'SpeechSynthesisUtterance' in window;

  useEffect(() => {
    setSpeaking(false);
    setError('');

    return () => {
      if (utteranceRef.current) {
        utteranceRef.current.onend = null;
        utteranceRef.current.onerror = null;

        utteranceRef.current = null;

        window.speechSynthesis.cancel();
      }
    };
  }, [text]);

  if (!supported || !text) {
    return null;
  }

  function stop() {
    if (utteranceRef.current) {
      utteranceRef.current.onend = null;
      utteranceRef.current.onerror = null;

      utteranceRef.current = null;
    }

    window.speechSynthesis.cancel();
    setSpeaking(false);
  }

  function speak() {
    if (speaking) {
      stop();
      return;
    }

    setError('');

    try {
      const utterance =
        new SpeechSynthesisUtterance(text);

      utterance.lang = 'en-IN';
      utterance.rate = 0.95;

      utteranceRef.current =
        utterance;

      utterance.onend = () => {
        if (
          utteranceRef.current !== utterance
        ) return;

        utteranceRef.current = null;
        setSpeaking(false);
      };

      utterance.onerror = () => {
        if (
          utteranceRef.current !== utterance
        ) return;

        utteranceRef.current = null;

        setSpeaking(false);

        setError(
          'Audio playback unavailable.'
        );
      };

      setSpeaking(true);

      window.speechSynthesis.speak(
        utterance
      );

    } catch {
      utteranceRef.current = null;
      setSpeaking(false);

      setError(
        'Audio playback unavailable.'
      );
    }
  }

  return (
    <div>
      <button
        type="button"
        className="voice-button"
        aria-pressed={speaking}
        onClick={speak}
      >
        {speaking
          ? 'Stop audio'
          : 'Listen to answer'}
      </button>

      {error && (
        <p role="status" className="muted">
          {error}
        </p>
      )}
    </div>
  );
}

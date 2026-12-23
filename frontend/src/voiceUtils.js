export function extractFinalTranscript(event) {
  const results = Array.from(
    event?.results || []
  );

  const transcript = results
    .filter((result) => result.isFinal)
    .map(
      (result) => result[0]?.transcript || ''
    )
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  return transcript.slice(0, 300);
}

export function recognitionErrorMessage(code) {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission denied. You can still type your question.';

    case 'audio-capture':
      return 'No available microphone was found.';

    case 'no-speech':
      return 'No speech detected. Please try again.';

    case 'network':
      return 'Voice recognition requires a working connection.';

    case 'aborted':
      return 'Voice recording cancelled.';

    default:
      return 'Voice recognition unavailable. Please type your question.';
  }
}

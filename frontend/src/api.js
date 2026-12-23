const API_URL =
  import.meta.env.VITE_API_URL ||
  (
    import.meta.env.DEV
      ? 'http://localhost:5000'
      : window.location.origin
  );

export async function apiRequest(
  path,
  options = {}
) {
  const url = new URL(
    path,
    API_URL
  );

  const response = await fetch(
    url,
    {
      ...options,

      headers: {
        Accept: 'application/json',

        ...options.headers,
      },
    }
  );

  const body = await response
    .json()
    .catch(() => null);

  if (!response.ok) {
    const error = new Error(
      body?.error ||
      `Request failed (${response.status})`
    );

    error.status = response.status;

    throw error;
  }

  return body;
}

export async function getMatch(
  matchId,
  signal
) {
  const body = await apiRequest(
    `/api/matches/${encodeURIComponent(matchId)}`,
    { signal }
  );

  return body.match;
}

export async function getBallHistory(
  matchId,
  since,
  signal,
  limit = null
) {
  const params = new URLSearchParams({
    since: String(since),
  });

  if (limit !== null) {
    params.set(
      'limit',
      String(limit)
    );
  }

  const body = await apiRequest(
    `/api/matches/${encodeURIComponent(matchId)}/balls?${params}`,

    { signal }
  );

  return body.balls;
}

export function createMatchSocket(
  matchId,
  since
) {
  const url = new URL(
    '/ws',
    API_URL
  );

  url.protocol =
    url.protocol === 'https:'
      ? 'wss:'
      : 'ws:';

  url.searchParams.set(
    'matchId',
    matchId
  );

  url.searchParams.set(
    'since',
    String(since)
  );

  return new WebSocket(
    url.toString()
  );
}
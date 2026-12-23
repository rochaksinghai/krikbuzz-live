export function decodeVapidPublicKey(value) {
  if (
    typeof value !== 'string' ||
    !/^[A-Za-z0-9_-]{87}$/.test(value)
  ) {
    throw new Error(
      'Invalid notification public key'
    );
  }

  const normalized = value
    .replace(/-/g, '+')
    .replace(/_/g, '/');

  const decoded = atob(
    normalized + '='
  );

  const bytes = Uint8Array.from(
    decoded,

    (character) => character.charCodeAt(0)
  );

  if (
    bytes.length !== 65 ||
    bytes[0] !== 4
  ) {
    throw new Error(
      'Invalid notification public key'
    );
  }

  return bytes;
}

export function sameApplicationKey(
  subscription,
  expected
) {
  const current =
    subscription?.options?.applicationServerKey;

  if (!current) return false;

  const bytes = new Uint8Array(current);

  return (
    bytes.length === expected.length &&

    bytes.every(
      (value, index) =>
        value === expected[index]
    )
  );
}

import * as pushModule from 'web-push';

const provider =
  typeof pushModule.generateVAPIDKeys === 'function'
    ? pushModule
    : pushModule.default;

if (
  typeof provider?.generateVAPIDKeys !== 'function' ||
  typeof provider?.sendNotification !== 'function'
) {
  throw new Error(
    'Unsupported Web Push provider exports'
  );
}

export function generatePushKeys() {
  return provider.generateVAPIDKeys();
}

export function sendWebPush(
  subscription,
  payload,
  options
) {
  return provider.sendNotification(
    subscription,
    payload,
    options
  );
}

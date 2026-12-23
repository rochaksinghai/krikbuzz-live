import {
  isAllowedPushEndpoint,
} from './push.validation.js';

import {
  sendWebPush,
} from './push.provider.js';

import {
  claimWicketNotifications,
  removeExpiredSubscription,
} from './push.repository.js';

export async function processWicketNotifications({
  matchId,
  config,
  claim = claimWicketNotifications,
  send = sendWebPush,
  remove = removeExpiredSubscription,
}) {
  if (!config) {
    return [];
  }

  const jobs = await claim(matchId, 20);

  return Promise.all(
    jobs.map(async (job) => {
      if (!isAllowedPushEndpoint(job.endpoint)) {
        await remove(job);

        return {
          status: 'invalid',
          seq: job.seq,
        };
      }

      const payload = JSON.stringify({
        type: 'wicket',

        matchId: job.matchId,

        seq: job.seq,

        title: 'WICKET! - Krikbuzz Live',

        body:
          `${job.dismissedPlayer} is out. ` +
          `${job.battingTeam} ` +
          `${job.scoreRuns}/${job.scoreWickets}.`,

        url: '/',
      });

      try {
        await send(
          {
            endpoint: job.endpoint,

            keys: {
              p256dh: job.p256dh,
              auth: job.auth,
            },
          },

          payload,

          {
            vapidDetails: config,

            TTL: 60,

            urgency: 'normal',

            timeout: 5000,
          }
        );

        return {
          status: 'accepted',
          seq: job.seq,
        };

      } catch (error) {
        const status =
          error?.statusCode ?? error?.status;

        if (status === 404 || status === 410) {
          await remove(job);

          return {
            status: 'expired',
            seq: job.seq,
          };
        }

        return {
          status: 'failed',
          seq: job.seq,
        };
      }
    })
  );
}

export function createWicketPushWorker({
  matchId,
  config,
  intervalMs = 2000,
}) {
  let active = false;
  let timer;
  let inFlight;

  function tick() {
    if (!active) return;

    inFlight = processWicketNotifications({
      matchId,
      config,
    })
      .then((results) => {
        if (results.length === 0) return;

        const accepted = results.filter(
          (item) => item.status === 'accepted'
        ).length;

        console.log(
          `[Push] Attempted: ${results.length} | ` +
          `Accepted: ${accepted}`
        );
      })
      .catch(() => {
        console.error(
          '[Push] Notification processing failed'
        );
      })
      .finally(() => {
        inFlight = null;

        if (active) {
          timer = setTimeout(tick, intervalMs);
        }
      });
  }

  return {
    start() {
      if (!config || active) return;

      active = true;

      tick();
    },

    async stop() {
      active = false;

      clearTimeout(timer);

      await inFlight;
    },
  };
}

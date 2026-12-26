import { env } from '../config/env.js';

import {
  fallbackInningsSummary,
} from './grounded.fallback.js';

import {
  claimInningsSummaryJob,
  getInningsFacts,
  completeInningsSummaryJob,
  failInningsSummaryJob,
} from './innings.summary.repository.js';

import {
  generateInningsSummary,
  buildInningsHighlights,
} from './innings.summary.service.js';

export async function processNextInningsSummary({
  matchId = env.DEMO_MATCH_ID,

  generate = generateInningsSummary,
} = {}) {
  const job = await claimInningsSummaryJob(
    matchId
  );

  if (!job) {
    return null;
  }

  try {
    const facts = await getInningsFacts(
      job.innings_id
    );

    if (
      !facts ||
      facts.matchId !== matchId
    ) {
      throw new Error(
        'Completed innings facts missing'
      );
    }

    let summary;

    let source = 'gemini';

    try {
      summary = await generate(facts);

    } catch (error) {
      if (error?.status !== 503) {
        throw error;
      }

      source = 'match-data';

      summary = fallbackInningsSummary(facts);
    }

    const allowed = new Map(
      buildInningsHighlights(facts)
        .map((candidate) => [
          candidate.key,
          candidate.text,
        ])
    );

    if (
      !summary ||
      summary.inningsId !== facts.inningsId ||
      summary.matchId !== facts.matchId ||
      summary.cycle !== facts.cycle ||
      summary.innings !== facts.innings ||
      summary.battingTeam !== facts.battingTeam ||
      summary.asOfSeq !== facts.asOfSeq ||
      !Array.isArray(summary.highlights) ||
      summary.highlights.length !== 3 ||
      summary.highlights[0].key !== 'score' ||
      new Set(
        summary.highlights.map(
          (highlight) => highlight.key
        )
      ).size !== 3 ||
      summary.highlights.some(
        (highlight) =>
          !allowed.has(highlight.key) ||
          allowed.get(highlight.key) !== highlight.text
      )
    ) {
      throw new Error(
        'Ungrounded innings summary'
      );
    }

    summary = {
      ...summary,
      source,
    };

    const completed =
      await completeInningsSummaryJob(
        job,
        summary
      );

    if (!completed) {
      return {
        status: 'superseded',
        events: [],
      };
    }

    if (source === 'gemini') {
      console.info(
        '[Gemini] Grounded innings summary persisted'
      );
    }

    return {
      status: 'completed',

      summary,

      events: [],
    };

  } catch {
    const status =
      await failInningsSummaryJob(job);

    return {
      status: status ?? 'superseded',

      events: [],
    };
  }
}

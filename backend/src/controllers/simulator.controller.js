import {
  simulateNextBall,
} from '../simulator/simulator.service.js';

import {
  publishBall,
} from '../simulator/simulator.events.js';

import {
  validateMatchId,
} from './match.controller.js';

export async function simulateBallController(
  req,
  res,
  next
) {
  try {
    const matchId = validateMatchId(
      req.params.id
    );

    const event = await simulateNextBall(
      matchId,
      {
        force: true,
      }
    );

    publishBall(event);

    return res.status(200).json(event);
  } catch (error) {
    return next(error);
  }
}
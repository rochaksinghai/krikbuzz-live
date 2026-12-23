export const BALLS_PER_OVER = 6;

export const MAX_WICKETS = 10;

export const PLAYERS_PER_TEAM = 11;

export const BOWLERS_PER_TEAM = 5;

export const DEFAULT_OVERS_LIMIT = 20;

export const DEFAULT_MATCH_ID = 'demo';

export const EXTRA_TYPES = Object.freeze({
  NONE: 'none',
  WIDE: 'wide',
  NO_BALL: 'no_ball',
  BYE: 'bye',
  LEG_BYE: 'leg_bye',
});

export const WICKET_TYPES = Object.freeze({
  BOWLED: 'bowled',
  CAUGHT: 'caught',
  LBW: 'lbw',
});

export const MATCH_STATUS = Object.freeze({
  SCHEDULED: 'scheduled',
  LIVE: 'live',
  COMPLETED: 'completed',
});

export const INNINGS_STATUS = Object.freeze({
  PENDING: 'pending',
  ACTIVE: 'active',
  COMPLETED: 'completed',
});
export const PRISMA = Symbol('PRISMA');
export const REDIS = Symbol('REDIS');
export const MAILER = Symbol('MAILER');
export const SECRET_BOX = Symbol('SECRET_BOX');
export const MARKETPLACES = Symbol('MARKETPLACES');
export const CLOCK = Symbol('CLOCK');

/** Current time; tests replace it to get stable "today". */
export interface Clock {
  now(): Date;
}

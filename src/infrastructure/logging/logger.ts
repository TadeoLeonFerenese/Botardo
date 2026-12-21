import { pino, type DestinationStream, type Logger } from 'pino';

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

export type LogLevel = (typeof LOG_LEVELS)[number];

export const REDACT_CENSOR = '[REDACTED]' as const;

export const REDACTED_PATHS = [
  'apiKey',
  'apiSecret',
  'authorization',
  'token',
  'telegramBotToken',
  '*.apiKey',
  '*.apiSecret',
  '*.authorization',
  '*.token',
  '*.telegramBotToken',
  'req.headers.authorization',
  'req.headers.Authorization',
  'req.headers["x-mbx-apikey"]',
  'req.headers["X-MBX-APIKEY"]',
  'headers.authorization',
  'headers.Authorization',
  'headers["x-mbx-apikey"]',
  'headers["X-MBX-APIKEY"]',
] as const;

export interface CreateLoggerOptions {
  readonly level: LogLevel;
  readonly name?: string;
}

export function createLogger(
  options: CreateLoggerOptions,
  destination?: DestinationStream,
): Logger {
  const pinoOptions = {
    level: options.level,
    ...(options.name !== undefined ? { name: options.name } : {}),
    redact: {
      paths: [...REDACTED_PATHS],
      censor: REDACT_CENSOR,
    },
  };

  return destination !== undefined ? pino(pinoOptions, destination) : pino(pinoOptions);
}

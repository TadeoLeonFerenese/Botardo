import { z } from 'zod';
import {
  DEFAULT_EXCHANGE_MODE,
  EXCHANGE_MODES,
  type ExchangeMode,
} from '../../domain/exchangeMode.ts';
import { LOG_LEVELS, type LogLevel } from '../logging/logger.ts';

export const DEFAULT_TESTNET_BASE_URL = 'https://testnet.binance.vision';
export const DEFAULT_LIVE_BASE_URL = 'https://api.binance.com';

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 3001;
const DEFAULT_DATABASE_URL = 'file:./data/bot.db';
const DEFAULT_LOG_LEVEL: LogLevel = 'info';
const DEFAULT_HTTP_TIMEOUT_MS = 3000;
const MIN_HTTP_TIMEOUT_MS = 500;
const MAX_HTTP_TIMEOUT_MS = 3000;
const MIN_BEARER_TOKEN_LENGTH = 32;

const TESTNET_DEFAULT_MAX_CAPITAL_USD = 1000;
const TESTNET_DEFAULT_MAX_POSITION_USD = 100;
const TESTNET_DEFAULT_MAX_DAILY_LOSS_PCT = 2;

const LIVE_BINANCE_HOST_RE = /^api\d*\.binance\.com$/i;
const TESTNET_BINANCE_HOST_RE = /^testnet\.binance\.vision$/i;

export interface EnvValidationIssue {
  readonly field: string;
  readonly message: string;
}

export class EnvConfigError extends Error {
  readonly issues: readonly EnvValidationIssue[];

  constructor(issues: readonly EnvValidationIssue[]) {
    const summary = issues.map((issue) => `${issue.field}: ${issue.message}`).join('; ');
    super(`Invalid environment configuration: ${summary}`);
    this.name = 'EnvConfigError';
    this.issues = Object.freeze([...issues]);
  }
}

export interface BaseAppEnv {
  readonly exchangeBaseUrl: string;
  readonly host: string;
  readonly port: number;
  readonly databaseUrl: string;
  readonly logLevel: LogLevel;
  readonly httpTimeoutMs: number;
  readonly maxCapitalUsd: number;
  readonly maxPositionUsd: number;
  readonly maxDailyLossPct: number;
}

export interface TestnetEnv extends BaseAppEnv {
  readonly exchangeMode: 'TESTNET';
  readonly apiBearerToken?: string;
  readonly binanceApiKey?: string;
  readonly binanceApiSecret?: string;
}

export interface LiveEnv extends BaseAppEnv {
  readonly exchangeMode: 'LIVE';
  readonly apiBearerToken: string;
  readonly binanceApiKey: string;
  readonly binanceApiSecret: string;
}

export type AppEnv = TestnetEnv | LiveEnv;

function normalizeRawEnv(
  rawEnv: Readonly<Record<string, string | undefined>>,
): Record<string, string | undefined> {
  const normalized: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(rawEnv)) {
    if (value === undefined) {
      continue;
    }
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      normalized[key] = trimmed;
    }
  }
  return normalized;
}

const optionalFiniteNumber = z
  .string()
  .transform((val, ctx) => {
    const parsed = Number(val);
    if (!Number.isFinite(parsed)) {
      ctx.addIssue({ code: 'custom', message: 'Must be a finite number' });
      return z.NEVER;
    }
    return parsed;
  })
  .optional();

const optionalInteger = optionalFiniteNumber.refine(
  (val) => val === undefined || Number.isInteger(val),
  { error: 'Must be an integer' },
);

const rawEnvSchema = z.object({
  EXCHANGE_MODE: z
    .enum(EXCHANGE_MODES, { error: 'Must be TESTNET or LIVE' })
    .default(DEFAULT_EXCHANGE_MODE),
  EXCHANGE_BASE_URL: z.string().optional(),
  HOST: z.string().min(1, 'Must be non-empty').default(DEFAULT_HOST),
  PORT: optionalInteger,
  DATABASE_URL: z.string().min(1, 'Must be non-empty').default(DEFAULT_DATABASE_URL),
  LOG_LEVEL: z
    .enum(LOG_LEVELS, { error: `Must be one of: ${LOG_LEVELS.join(', ')}` })
    .default(DEFAULT_LOG_LEVEL),
  HTTP_TIMEOUT_MS: optionalInteger,
  MAX_CAPITAL_USD: optionalFiniteNumber,
  MAX_POSITION_USD: optionalFiniteNumber,
  MAX_DAILY_LOSS_PCT: optionalFiniteNumber,
  API_BEARER_TOKEN: z.string().optional(),
  BINANCE_API_KEY: z.string().optional(),
  BINANCE_API_SECRET: z.string().optional(),
});

function validateBaseUrl(
  rawUrl: string | undefined,
  mode: ExchangeMode,
  issues: EnvValidationIssue[],
): string {
  const urlString = rawUrl ?? (mode === 'LIVE' ? DEFAULT_LIVE_BASE_URL : DEFAULT_TESTNET_BASE_URL);

  let parsed: URL;
  try {
    parsed = new URL(urlString);
  } catch {
    issues.push({ field: 'EXCHANGE_BASE_URL', message: 'Must be a valid HTTPS URL' });
    return urlString;
  }

  if (parsed.protocol !== 'https:') {
    issues.push({ field: 'EXCHANGE_BASE_URL', message: 'Must use HTTPS protocol' });
  }
  if (mode === 'TESTNET' && LIVE_BINANCE_HOST_RE.test(parsed.hostname)) {
    issues.push({
      field: 'EXCHANGE_BASE_URL',
      message: 'TESTNET mode must not target live Binance production host',
    });
  }
  if (mode === 'LIVE' && TESTNET_BINANCE_HOST_RE.test(parsed.hostname)) {
    issues.push({
      field: 'EXCHANGE_BASE_URL',
      message: 'LIVE mode must not target Binance testnet host',
    });
  }

  return urlString;
}

export function parseEnv(
  rawEnv: Readonly<Record<string, string | undefined>> = process.env,
): AppEnv {
  const normalized = normalizeRawEnv(rawEnv);
  const parsed = rawEnvSchema.safeParse(normalized);

  if (!parsed.success) {
    const schemaIssues: EnvValidationIssue[] = parsed.error.issues.map((issue) => ({
      field: issue.path.length > 0 ? issue.path.join('.') : 'ENV',
      message: issue.message,
    }));
    throw new EnvConfigError(schemaIssues);
  }

  const data = parsed.data;
  const issues: EnvValidationIssue[] = [];

  const port = data.PORT ?? DEFAULT_PORT;
  if (port < 1 || port > 65535) {
    issues.push({ field: 'PORT', message: 'Must be between 1 and 65535' });
  }

  const httpTimeoutMs = data.HTTP_TIMEOUT_MS ?? DEFAULT_HTTP_TIMEOUT_MS;
  if (httpTimeoutMs < MIN_HTTP_TIMEOUT_MS || httpTimeoutMs > MAX_HTTP_TIMEOUT_MS) {
    issues.push({
      field: 'HTTP_TIMEOUT_MS',
      message: `Must be between ${String(MIN_HTTP_TIMEOUT_MS)} and ${String(MAX_HTTP_TIMEOUT_MS)}`,
    });
  }

  const exchangeBaseUrl = validateBaseUrl(data.EXCHANGE_BASE_URL, data.EXCHANGE_MODE, issues);

  if (data.EXCHANGE_MODE === 'LIVE') {
    if (data.MAX_CAPITAL_USD === undefined) {
      issues.push({ field: 'MAX_CAPITAL_USD', message: 'Required in LIVE mode' });
    }
    if (data.MAX_POSITION_USD === undefined) {
      issues.push({ field: 'MAX_POSITION_USD', message: 'Required in LIVE mode' });
    }
    if (data.MAX_DAILY_LOSS_PCT === undefined) {
      issues.push({ field: 'MAX_DAILY_LOSS_PCT', message: 'Required in LIVE mode' });
    }
    if (data.API_BEARER_TOKEN === undefined) {
      issues.push({ field: 'API_BEARER_TOKEN', message: 'Required in LIVE mode' });
    } else if (data.API_BEARER_TOKEN.length < MIN_BEARER_TOKEN_LENGTH) {
      issues.push({
        field: 'API_BEARER_TOKEN',
        message: `Must be at least ${String(MIN_BEARER_TOKEN_LENGTH)} characters in LIVE mode`,
      });
    }
    if (data.BINANCE_API_KEY === undefined) {
      issues.push({ field: 'BINANCE_API_KEY', message: 'Required in LIVE mode' });
    }
    if (data.BINANCE_API_SECRET === undefined) {
      issues.push({ field: 'BINANCE_API_SECRET', message: 'Required in LIVE mode' });
    }
  }

  const maxCapitalUsd =
    data.MAX_CAPITAL_USD ??
    (data.EXCHANGE_MODE === 'TESTNET' ? TESTNET_DEFAULT_MAX_CAPITAL_USD : undefined);
  const maxPositionUsd =
    data.MAX_POSITION_USD ??
    (data.EXCHANGE_MODE === 'TESTNET' ? TESTNET_DEFAULT_MAX_POSITION_USD : undefined);
  const maxDailyLossPct =
    data.MAX_DAILY_LOSS_PCT ??
    (data.EXCHANGE_MODE === 'TESTNET' ? TESTNET_DEFAULT_MAX_DAILY_LOSS_PCT : undefined);

  if (maxCapitalUsd !== undefined && maxCapitalUsd <= 0) {
    issues.push({ field: 'MAX_CAPITAL_USD', message: 'Must be greater than 0' });
  }
  if (maxPositionUsd !== undefined && maxPositionUsd <= 0) {
    issues.push({ field: 'MAX_POSITION_USD', message: 'Must be greater than 0' });
  }
  if (
    maxCapitalUsd !== undefined &&
    maxPositionUsd !== undefined &&
    maxPositionUsd > maxCapitalUsd
  ) {
    issues.push({
      field: 'MAX_POSITION_USD',
      message: 'Must not exceed MAX_CAPITAL_USD',
    });
  }
  if (maxDailyLossPct !== undefined && (maxDailyLossPct <= 0 || maxDailyLossPct > 100)) {
    issues.push({ field: 'MAX_DAILY_LOSS_PCT', message: 'Must be > 0 and <= 100' });
  }

  if (issues.length > 0) {
    throw new EnvConfigError(issues);
  }

  if (data.EXCHANGE_MODE === 'LIVE') {
    if (
      maxCapitalUsd === undefined ||
      maxPositionUsd === undefined ||
      maxDailyLossPct === undefined ||
      data.API_BEARER_TOKEN === undefined ||
      data.BINANCE_API_KEY === undefined ||
      data.BINANCE_API_SECRET === undefined
    ) {
      throw new EnvConfigError([{ field: 'ENV', message: 'Incomplete LIVE configuration' }]);
    }

    const liveEnv: LiveEnv = {
      exchangeMode: 'LIVE',
      exchangeBaseUrl,
      host: data.HOST,
      port,
      databaseUrl: data.DATABASE_URL,
      logLevel: data.LOG_LEVEL,
      httpTimeoutMs,
      maxCapitalUsd,
      maxPositionUsd,
      maxDailyLossPct,
      apiBearerToken: data.API_BEARER_TOKEN,
      binanceApiKey: data.BINANCE_API_KEY,
      binanceApiSecret: data.BINANCE_API_SECRET,
    };
    return Object.freeze(liveEnv);
  }

  const testnetEnv: TestnetEnv = {
    exchangeMode: 'TESTNET',
    exchangeBaseUrl,
    host: data.HOST,
    port,
    databaseUrl: data.DATABASE_URL,
    logLevel: data.LOG_LEVEL,
    httpTimeoutMs,
    maxCapitalUsd: maxCapitalUsd ?? TESTNET_DEFAULT_MAX_CAPITAL_USD,
    maxPositionUsd: maxPositionUsd ?? TESTNET_DEFAULT_MAX_POSITION_USD,
    maxDailyLossPct: maxDailyLossPct ?? TESTNET_DEFAULT_MAX_DAILY_LOSS_PCT,
    ...(data.API_BEARER_TOKEN !== undefined ? { apiBearerToken: data.API_BEARER_TOKEN } : {}),
    ...(data.BINANCE_API_KEY !== undefined ? { binanceApiKey: data.BINANCE_API_KEY } : {}),
    ...(data.BINANCE_API_SECRET !== undefined ? { binanceApiSecret: data.BINANCE_API_SECRET } : {}),
  };
  return Object.freeze(testnetEnv);
}

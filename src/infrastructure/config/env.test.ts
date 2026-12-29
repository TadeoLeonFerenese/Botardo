import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LIVE_BASE_URL,
  DEFAULT_TESTNET_BASE_URL,
  EnvConfigError,
  parseEnv,
} from './env.ts';

const VALID_LIVE_ENV: Record<string, string> = {
  EXCHANGE_MODE: 'LIVE',
  MAX_CAPITAL_USD: '5000',
  MAX_POSITION_USD: '500',
  MAX_DAILY_LOSS_PCT: '2.5',
  API_BEARER_TOKEN: 'a'.repeat(32),
  BINANCE_API_KEY: 'live-spot-api-key',
  BINANCE_API_SECRET: 'live-spot-api-secret',
};

function parseDotEnvFile(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith('#')) {
      continue;
    }
    const eqIndex = line.indexOf('=');
    if (eqIndex > 0) {
      const key = line.slice(0, eqIndex).trim();
      const value = line.slice(eqIndex + 1).trim();
      result[key] = value;
    }
  }
  return result;
}

describe('parseEnv (fail-closed env-config)', () => {
  it('resolves safe TESTNET defaults from an empty environment', () => {
    const env = parseEnv({});

    expect(env).toEqual({
      exchangeMode: 'TESTNET',
      exchangeBaseUrl: DEFAULT_TESTNET_BASE_URL,
      host: '127.0.0.1',
      port: 3001,
      databaseUrl: 'file:./data/bot.db',
      logLevel: 'info',
      httpTimeoutMs: 3000,
      maxCapitalUsd: 1000,
      maxPositionUsd: 100,
      maxDailyLossPct: 2,
      tradingEnabled: false,
      tradingSymbols: ['BTCUSDT'],
      tradingInterval: '15m',
      tradingPollMs: 60_000,
      tradingNotionalUsd: 50,
      strategyProfile: 'BALANCED',
    });
    expect(Object.isFrozen(env)).toBe(true);
    expect('apiBearerToken' in env).toBe(false);
    expect('binanceApiKey' in env).toBe(false);
    expect('binanceApiSecret' in env).toBe(false);
  });

  it('treats whitespace-only EXCHANGE_MODE as omitted and defaults to TESTNET', () => {
    const env = parseEnv({ EXCHANGE_MODE: '   ' });
    expect(env.exchangeMode).toBe('TESTNET');
    expect(env.exchangeBaseUrl).toBe(DEFAULT_TESTNET_BASE_URL);
  });

  it.each(['live', 'testnet', 'PROD', 'FUTURES'])(
    'fails fast on invalid EXCHANGE_MODE=%s',
    (mode) => {
      expect(() => parseEnv({ EXCHANGE_MODE: mode })).toThrow(EnvConfigError);
      try {
        parseEnv({ EXCHANGE_MODE: mode });
      } catch (error) {
        expect(error).toBeInstanceOf(EnvConfigError);
        expect((error as EnvConfigError).message).toContain('EXCHANGE_MODE');
      }
    },
  );

  it('accepts a complete, valid LIVE configuration', () => {
    const env = parseEnv(VALID_LIVE_ENV);

    expect(env.exchangeMode).toBe('LIVE');
    expect(env.exchangeBaseUrl).toBe(DEFAULT_LIVE_BASE_URL);
    expect(env.maxCapitalUsd).toBe(5000);
    expect(env.maxPositionUsd).toBe(500);
    expect(env.maxDailyLossPct).toBe(2.5);
    if (env.exchangeMode === 'LIVE') {
      expect(env.apiBearerToken).toBe('a'.repeat(32));
      expect(env.binanceApiKey).toBe('live-spot-api-key');
      expect(env.binanceApiSecret).toBe('live-spot-api-secret');
    }
    expect(Object.isFrozen(env)).toBe(true);
  });

  it.each([
    'MAX_CAPITAL_USD',
    'MAX_POSITION_USD',
    'MAX_DAILY_LOSS_PCT',
    'API_BEARER_TOKEN',
    'BINANCE_API_KEY',
    'BINANCE_API_SECRET',
  ] as const)('fails fast in LIVE when %s is missing or blank', (missingKey) => {
    const missingEnv = Object.fromEntries(
      Object.entries(VALID_LIVE_ENV).filter(([key]) => key !== missingKey),
    );

    expect(() => parseEnv(missingEnv)).toThrow(EnvConfigError);
    try {
      parseEnv(missingEnv);
    } catch (error) {
      expect(error).toBeInstanceOf(EnvConfigError);
      expect((error as EnvConfigError).issues.some((i) => i.field === missingKey)).toBe(true);
    }

    const blankEnv: Record<string, string> = { ...VALID_LIVE_ENV, [missingKey]: '   ' };
    expect(() => parseEnv(blankEnv)).toThrow(EnvConfigError);
  });

  it('rejects LIVE API_BEARER_TOKEN shorter than 32 characters', () => {
    const weakEnv = { ...VALID_LIVE_ENV, API_BEARER_TOKEN: 'x'.repeat(31) };
    expect(() => parseEnv(weakEnv)).toThrow(EnvConfigError);
    try {
      parseEnv(weakEnv);
    } catch (error) {
      expect(error).toBeInstanceOf(EnvConfigError);
      expect((error as EnvConfigError).issues.some((i) => i.field === 'API_BEARER_TOKEN')).toBe(
        true,
      );
    }
  });

  it('enforces risk ceiling invariants in both TESTNET and LIVE', () => {
    expect(() => parseEnv({ MAX_CAPITAL_USD: '0' })).toThrow(EnvConfigError);
    expect(() => parseEnv({ MAX_CAPITAL_USD: '-50' })).toThrow(EnvConfigError);
    expect(() => parseEnv({ MAX_CAPITAL_USD: 'abc' })).toThrow(EnvConfigError);
    expect(() => parseEnv({ MAX_CAPITAL_USD: '500', MAX_POSITION_USD: '600' })).toThrow(
      EnvConfigError,
    );
    expect(() => parseEnv({ MAX_DAILY_LOSS_PCT: '0' })).toThrow(EnvConfigError);
    expect(() => parseEnv({ MAX_DAILY_LOSS_PCT: '100.5' })).toThrow(EnvConfigError);

    const boundary = parseEnv({
      MAX_CAPITAL_USD: '500',
      MAX_POSITION_USD: '500',
      MAX_DAILY_LOSS_PCT: '100',
    });
    expect(boundary.maxPositionUsd).toBe(500);
    expect(boundary.maxDailyLossPct).toBe(100);
  });

  it('enforces transport, port, HTTPS, and URL-to-mode invariants', () => {
    expect(() => parseEnv({ HTTP_TIMEOUT_MS: '499' })).toThrow(EnvConfigError);
    expect(() => parseEnv({ HTTP_TIMEOUT_MS: '3001' })).toThrow(EnvConfigError);
    expect(() => parseEnv({ HTTP_TIMEOUT_MS: '1500.5' })).toThrow(EnvConfigError);
    expect(() => parseEnv({ PORT: '0' })).toThrow(EnvConfigError);
    expect(() => parseEnv({ PORT: '65536' })).toThrow(EnvConfigError);
    expect(() => parseEnv({ EXCHANGE_BASE_URL: 'http://testnet.binance.vision' })).toThrow(
      EnvConfigError,
    );
    expect(() =>
      parseEnv({ EXCHANGE_MODE: 'TESTNET', EXCHANGE_BASE_URL: 'https://api.binance.com' }),
    ).toThrow(EnvConfigError);
    expect(() =>
      parseEnv({ EXCHANGE_MODE: 'TESTNET', EXCHANGE_BASE_URL: 'https://api2.binance.com' }),
    ).toThrow(EnvConfigError);
    expect(() =>
      parseEnv({ ...VALID_LIVE_ENV, EXCHANGE_BASE_URL: 'https://testnet.binance.vision' }),
    ).toThrow(EnvConfigError);
  });

  it('never leaks raw secret values in validation errors', () => {
    const rawBearer = 'short-secret-123';
    const rawApiKey = 'raw-secret-binance-key-999';
    const rawApiSecret = 'raw-secret-binance-secret-888';

    const failingEnv: Record<string, string | undefined> = {
      ...VALID_LIVE_ENV,
      API_BEARER_TOKEN: rawBearer,
      BINANCE_API_KEY: rawApiKey,
      BINANCE_API_SECRET: rawApiSecret,
    };
    delete failingEnv['MAX_CAPITAL_USD'];

    let caught: unknown;
    try {
      parseEnv(failingEnv);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(EnvConfigError);
    const err = caught as EnvConfigError;
    const serialized = `${err.message} ${JSON.stringify(err.issues)}`;
    expect(serialized).toContain('API_BEARER_TOKEN');
    expect(serialized).toContain('MAX_CAPITAL_USD');
    expect(serialized).not.toContain(rawBearer);
    expect(serialized).not.toContain(rawApiKey);
    expect(serialized).not.toContain(rawApiSecret);
  });

  it('parses the repository .env.example template cleanly into safe TESTNET defaults', () => {
    const templatePath = resolve(process.cwd(), '.env.example');
    const rawVars = parseDotEnvFile(readFileSync(templatePath, 'utf8'));
    const env = parseEnv(rawVars);

    expect(env.exchangeMode).toBe('TESTNET');
    expect(env.exchangeBaseUrl).toBe(DEFAULT_TESTNET_BASE_URL);
    expect(env.host).toBe('127.0.0.1');
    expect(env.port).toBe(3001);
    expect(env.httpTimeoutMs).toBe(3000);
    expect(env.tradingEnabled).toBe(false);
    expect(env.tradingSymbols).toEqual(['BTCUSDT']);
    expect(env.tradingInterval).toBe('15m');
    expect('apiBearerToken' in env).toBe(false);
    expect('binanceApiKey' in env).toBe(false);
    expect('binanceApiSecret' in env).toBe(false);
  });

  it('validates trading loop settings and keeps TRADING_ENABLED fail-closed by default', () => {
    const custom = parseEnv({
      TRADING_ENABLED: 'true',
      TRADING_SYMBOLS: ' btcusdt , ethusdt ',
      TRADING_INTERVAL: '1h',
      TRADING_POLL_MS: '15000',
      TRADING_NOTIONAL_USD: '40',
    });
    expect(custom.tradingEnabled).toBe(true);
    expect(custom.tradingSymbols).toEqual(['BTCUSDT', 'ETHUSDT']);
    expect(custom.tradingInterval).toBe('1h');
    expect(custom.tradingPollMs).toBe(15_000);
    expect(custom.tradingNotionalUsd).toBe(40);
    expect(custom.strategyProfile).toBe('BALANCED');

    const aggressive = parseEnv({ STRATEGY_PROFILE: 'AGGRESSIVE' });
    expect(aggressive.strategyProfile).toBe('AGGRESSIVE');

    expect(() => parseEnv({ STRATEGY_PROFILE: 'YOLO' })).toThrow(EnvConfigError);
    expect(() => parseEnv({ TRADING_POLL_MS: '1000' })).toThrow(EnvConfigError);
    expect(() => parseEnv({ TRADING_NOTIONAL_USD: '500', MAX_POSITION_USD: '100' })).toThrow(
      EnvConfigError,
    );
    expect(() => parseEnv({ TRADING_SYMBOLS: ' , ' })).toThrow(EnvConfigError);
  });

  it('enforces paired fail-closed Telegram configuration without leaking raw token', () => {
    const valid = parseEnv({
      TELEGRAM_BOT_TOKEN: '123456:valid-token-value',
      TELEGRAM_ALLOWED_CHAT_ID: '987654321',
    });
    expect(valid.telegramBotToken).toBe('123456:valid-token-value');
    expect(valid.telegramAllowedChatId).toBe('987654321');

    const secretToken = '123456:SUPER_SECRET_BOT_TOKEN';
    let caught: unknown;
    try {
      parseEnv({ TELEGRAM_BOT_TOKEN: secretToken });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(EnvConfigError);
    const serialized = caught instanceof Error ? caught.message : '';
    expect(serialized).toContain('TELEGRAM_ALLOWED_CHAT_ID');
    expect(serialized).not.toContain(secretToken);

    expect(() => parseEnv({ TELEGRAM_ALLOWED_CHAT_ID: '987654321' })).toThrow(EnvConfigError);
    expect(() =>
      parseEnv({
        TELEGRAM_BOT_TOKEN: '123456:abc',
        TELEGRAM_ALLOWED_CHAT_ID: 'not-numeric',
      }),
    ).toThrow(EnvConfigError);
  });

  it('validates CORS_ORIGINS allowlist and rejects wildcard "*" fail-closed', () => {
    const valid = parseEnv({
      CORS_ORIGINS: ' https://localhost , capacitor://localhost , http://localhost:5173/ ',
    });
    expect(valid.corsOrigins).toEqual([
      'https://localhost',
      'capacitor://localhost',
      'http://localhost:5173',
    ]);

    expect(() => parseEnv({ CORS_ORIGINS: '*' })).toThrow(EnvConfigError);
    expect(() => parseEnv({ CORS_ORIGINS: 'not-a-url' })).toThrow(EnvConfigError);
    expect(() => parseEnv({ CORS_ORIGINS: ' , ' })).toThrow(EnvConfigError);
  });
});

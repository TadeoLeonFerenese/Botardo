import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger, REDACT_CENSOR } from './logger.ts';

function createMemoryStream(): {
  stream: Writable;
  readRaw: () => string;
  readLines: () => unknown[];
} {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
      callback();
    },
  });

  return {
    stream,
    readRaw: () => chunks.join(''),
    readLines: () =>
      chunks
        .join('')
        .trim()
        .split('\n')
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line) as unknown),
  };
}

describe('createLogger (redacted-logging)', () => {
  it('filters log records according to configured level', () => {
    const sink = createMemoryStream();
    const logger = createLogger({ level: 'warn' }, sink.stream);

    logger.info({ symbol: 'BTCUSDT' }, 'ignored-info');
    logger.warn({ symbol: 'BTCUSDT' }, 'emitted-warn');

    const lines = sink.readLines() as { msg: string; symbol: string }[];
    expect(lines).toHaveLength(1);
    expect(lines[0]?.msg).toBe('emitted-warn');
    expect(lines[0]?.symbol).toBe('BTCUSDT');
  });

  it('redacts top-level and 1-level nested sensitive fields', () => {
    const sink = createMemoryStream();
    const logger = createLogger({ level: 'info' }, sink.stream);

    const secrets = [
      'top-api-key-secret-1',
      'top-api-secret-2',
      'Bearer top-auth-token-3',
      'top-token-4',
      'nested-api-key-5',
      'nested-api-secret-6',
      'Bearer nested-auth-7',
      'nested-token-8',
    ] as const;

    logger.info(
      {
        apiKey: secrets[0],
        apiSecret: secrets[1],
        authorization: secrets[2],
        token: secrets[3],
        exchange: {
          apiKey: secrets[4],
          apiSecret: secrets[5],
          authorization: secrets[6],
          token: secrets[7],
        },
      },
      'secret-payload',
    );

    const raw = sink.readRaw();
    for (const secret of secrets) {
      expect(raw).not.toContain(secret);
    }

    const lines = sink.readLines() as {
      apiKey: string;
      apiSecret: string;
      authorization: string;
      token: string;
      exchange: {
        apiKey: string;
        apiSecret: string;
        authorization: string;
        token: string;
      };
    }[];
    expect(lines).toHaveLength(1);
    const entry = lines[0];
    expect(entry?.apiKey).toBe(REDACT_CENSOR);
    expect(entry?.apiSecret).toBe(REDACT_CENSOR);
    expect(entry?.authorization).toBe(REDACT_CENSOR);
    expect(entry?.token).toBe(REDACT_CENSOR);
    expect(entry?.exchange).toEqual({
      apiKey: REDACT_CENSOR,
      apiSecret: REDACT_CENSOR,
      authorization: REDACT_CENSOR,
      token: REDACT_CENSOR,
    });
  });

  it('redacts HTTP and Binance headers across lowercase and capitalized casings', () => {
    const sink = createMemoryStream();
    const logger = createLogger({ level: 'info' }, sink.stream);

    const secrets = [
      'Bearer req-lower-auth',
      'Bearer req-upper-auth',
      'req-lower-mbx-key',
      'req-upper-mbx-key',
      'Bearer hdr-lower-auth',
      'Bearer hdr-upper-auth',
      'hdr-lower-mbx-key',
      'hdr-upper-mbx-key',
    ] as const;

    logger.info(
      {
        req: {
          headers: {
            authorization: secrets[0],
            Authorization: secrets[1],
            'x-mbx-apikey': secrets[2],
            'X-MBX-APIKEY': secrets[3],
          },
        },
        headers: {
          authorization: secrets[4],
          Authorization: secrets[5],
          'x-mbx-apikey': secrets[6],
          'X-MBX-APIKEY': secrets[7],
        },
      },
      'header-payload',
    );

    const raw = sink.readRaw();
    for (const secret of secrets) {
      expect(raw).not.toContain(secret);
    }

    const lines = sink.readLines() as {
      req: { headers: Record<string, string> };
      headers: Record<string, string>;
    }[];
    expect(lines).toHaveLength(1);
    expect(lines[0]?.req.headers).toEqual({
      authorization: REDACT_CENSOR,
      Authorization: REDACT_CENSOR,
      'x-mbx-apikey': REDACT_CENSOR,
      'X-MBX-APIKEY': REDACT_CENSOR,
    });
    expect(lines[0]?.headers).toEqual({
      authorization: REDACT_CENSOR,
      Authorization: REDACT_CENSOR,
      'x-mbx-apikey': REDACT_CENSOR,
      'X-MBX-APIKEY': REDACT_CENSOR,
    });
  });

  it('preserves non-sensitive trading metadata alongside redacted secrets', () => {
    const sink = createMemoryStream();
    const logger = createLogger({ level: 'info' }, sink.stream);

    logger.info(
      {
        apiSecret: 'super-secret-value',
        mode: 'TESTNET',
        symbol: 'BTCUSDT',
        clientOrderId: 'ord-001',
      },
      'order-dispatched',
    );

    const raw = sink.readRaw();
    expect(raw).not.toContain('super-secret-value');

    const lines = sink.readLines() as {
      apiSecret: string;
      mode: string;
      symbol: string;
      clientOrderId: string;
      msg: string;
    }[];
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      apiSecret: '[REDACTED]',
      mode: 'TESTNET',
      symbol: 'BTCUSDT',
      clientOrderId: 'ord-001',
      msg: 'order-dispatched',
    });
  });
});

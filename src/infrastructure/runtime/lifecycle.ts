import type { Logger } from 'pino';

export type ShutdownSignal = 'SIGTERM' | 'SIGINT';

export interface SignalTarget {
  on(event: ShutdownSignal, listener: () => void): unknown;
  off(event: ShutdownSignal, listener: () => void): unknown;
}

export interface GracefulShutdownOptions {
  readonly stopLoop?: () => void;
  readonly closeServer: () => Promise<void>;
  readonly closeDatabase: () => void;
  readonly logger?: Logger;
  readonly onExit?: (code: number) => void;
  readonly signalTarget?: SignalTarget;
}

export function registerGracefulShutdown(options: GracefulShutdownOptions): () => void {
  let shuttingDown = false;
  const target: SignalTarget = options.signalTarget ?? process;
  const exit =
    options.onExit ??
    ((code: number): void => {
      process.exit(code);
    });

  const handleSignal = (signal: ShutdownSignal): void => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;

    options.logger?.info({ signal }, 'Graceful shutdown initiated');

    void (async () => {
      let exitCode = 0;
      try {
        options.stopLoop?.();
      } catch (error) {
        exitCode = 1;
        options.logger?.error({ err: error, signal }, 'Error while stopping trading loop');
      }

      try {
        await options.closeServer();
      } catch (error) {
        exitCode = 1;
        options.logger?.error({ err: error, signal }, 'Error while closing HTTP server');
      }

      try {
        options.closeDatabase();
      } catch (error) {
        exitCode = 1;
        options.logger?.error({ err: error, signal }, 'Error while closing SQLite database');
      }

      options.logger?.info({ signal, exitCode }, 'Graceful shutdown completed');
      exit(exitCode);
    })();
  };

  const onSigterm = (): void => {
    handleSignal('SIGTERM');
  };
  const onSigint = (): void => {
    handleSignal('SIGINT');
  };

  target.on('SIGTERM', onSigterm);
  target.on('SIGINT', onSigint);

  return (): void => {
    target.off('SIGTERM', onSigterm);
    target.off('SIGINT', onSigint);
  };
}

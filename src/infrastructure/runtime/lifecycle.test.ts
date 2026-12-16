import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { registerGracefulShutdown } from './lifecycle.ts';

describe('registerGracefulShutdown', () => {
  it('runs cleanup exactly once on repeated SIGTERM signals and exits with 0', async () => {
    const emitter = new EventEmitter();
    const closeServer = vi.fn(() => Promise.resolve());
    const closeDatabase = vi.fn();
    const onExit = vi.fn();

    const unregister = registerGracefulShutdown({
      closeServer,
      closeDatabase,
      onExit,
      signalTarget: emitter,
    });

    emitter.emit('SIGTERM');
    emitter.emit('SIGTERM');
    emitter.emit('SIGINT');

    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(closeServer).toHaveBeenCalledTimes(1);
    expect(closeDatabase).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledWith(0);

    unregister();
  });

  it('exits with code 1 when cleanup throws an error', async () => {
    const emitter = new EventEmitter();
    const closeServer = vi.fn(() => Promise.reject(new Error('close boom')));
    const closeDatabase = vi.fn();
    const onExit = vi.fn();

    const unregister = registerGracefulShutdown({
      closeServer,
      closeDatabase,
      onExit,
      signalTarget: emitter,
    });

    emitter.emit('SIGINT');

    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(closeServer).toHaveBeenCalledTimes(1);
    expect(closeDatabase).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledWith(1);

    unregister();
  });
});

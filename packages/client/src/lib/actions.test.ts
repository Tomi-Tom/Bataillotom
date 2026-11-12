import { describe, expect, it, vi } from 'vitest';

vi.mock('./socket.js', () => ({
  request: vi.fn(async () => ({
    rttMs: 10,
    result: { code: 'ABCD', seat: 0, token: 't', view: {} },
  })),
  send: vi.fn(),
  emitSlap: vi.fn(),
}));
vi.mock('./store.js', () => ({
  useStore: {
    getState: () => ({
      setMyName: vi.fn(),
      recordRtt: vi.fn(),
      setSeat: vi.fn(),
      applyTruth: vi.fn(),
    }),
  },
}));
vi.mock('./display.js', () => ({ display: { settle: vi.fn(), clear: vi.fn() } }));
vi.mock('./router.js', () => ({ goToTable: vi.fn(), goHome: vi.fn() }));
vi.mock('./identity.js', () => ({ saveName: vi.fn(), saveToken: vi.fn() }));

import { request } from './socket.js';
import { createTable } from './actions.js';
import { DEFAULT_OPTIONS } from '@bataillotom/engine';

describe('créer une table', () => {
  it('transmet le pseudo au serveur (P1-2)', async () => {
    await createTable('Tom', DEFAULT_OPTIONS);
    expect(request).toHaveBeenCalledWith(
      'room:join',
      expect.objectContaining({ name: 'Tom' }),
    );
  });
});

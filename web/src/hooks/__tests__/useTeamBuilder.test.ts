import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { useTeamBuilder } from '../useTeamBuilder';
import { emptyLayout } from '../../services/teamLayout';
import type { TeamFormationWorkerRequest } from '../../services/teamFormationWorkerProtocol';

class MockWorker {
  static instance: MockWorker;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  requests: TeamFormationWorkerRequest[] = [];

  constructor() {
    MockWorker.instance = this;
  }

  postMessage(request: TeamFormationWorkerRequest) {
    this.requests.push(request);
  }

  terminate() {}

  respond(hero: string) {
    const request = this.requests[this.requests.length - 1];
    const layout = emptyLayout();
    layout[0][0].hero = hero;
    this.onmessage?.({ data: { requestId: request.requestId, layout } } as MessageEvent);
  }
}

afterEach(() => vi.unstubAllGlobals());

describe('useTeamBuilder request lifecycle', () => {
  test('an old worker response cannot replace the current pool layout', () => {
    vi.stubGlobal('Worker', MockWorker);
    const { result, rerender } = renderHook(
      ({ heroes }) => useTeamBuilder(heroes, []),
      { initialProps: { heroes: ['A'] } }
    );

    act(() => MockWorker.instance.respond('A'));
    expect(result.current.layout[0][0].hero).toBe('A');

    rerender({ heroes: ['B'] });
    rerender({ heroes: ['A'] });
    act(() => MockWorker.instance.respond('B'));

    expect(result.current.layout[0][0].hero).toBe('A');
    expect(result.current.allocating).toBe(false);
  });
});

import fitted from '../../../sim/fitted.json';
import { createSimulator } from '../services/simulation';
import { publicUrl } from '../publicUrl';
import type { SimulatorRequest, SimulatorResponse } from '../services/simulatorProtocol';

const scope = self as unknown as {
  addEventListener: (type: 'message', listener: (event: MessageEvent<SimulatorRequest>) => void) => void;
  postMessage: (message: SimulatorResponse) => void;
};

let simulator: Promise<ReturnType<typeof createSimulator>> | null = null;

const loadSimulator = () => {
  simulator ??= (async () => {
    const response = await fetch(publicUrl('/game-data/database.json'));
    if (!response.ok) throw new Error(`database: HTTP ${response.status}`);
    return createSimulator(fitted, await response.json());
  })();
  simulator.catch(() => {
    simulator = null;
  });
  return simulator;
};

const handle = async (request: SimulatorRequest): Promise<unknown> => {
  const engine = await loadSimulator();
  if (request.task === 'pair') return engine.pair(request.input.mine, request.input.theirs);
  if (request.task === 'report') return engine.report(request.input.mine, request.input.theirs, request.input.seed);
  if (request.task === 'formations') {
    return engine.formations(request.input.mine, request.input.theirs, (done, total) =>
      scope.postMessage({ id: request.id, progress: { done, total } })
    );
  }
  if (request.task === 'match') {
    return engine.match(request.input.candidates, request.input.opponents, (done, total) =>
      scope.postMessage({ id: request.id, progress: { done, total } })
    );
  }
  const total = request.input.teams.length;
  scope.postMessage({ id: request.id, progress: { done: 0, total } });
  return engine.all(request.input.mine, request.input.teams, (team, done) =>
    scope.postMessage({ id: request.id, progress: { done, total, team } })
  );
};

scope.addEventListener('message', ({ data }) => {
  handle(data).then(
    (output) => scope.postMessage({ id: data.id, output }),
    (error: unknown) =>
      scope.postMessage({ id: data.id, error: error instanceof Error ? error.message : '模拟失败' })
  );
});

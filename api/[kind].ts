import {
  createMoodHandler,
  type ApiRequest,
  type ApiResponse,
  type ApiEnv,
  type ApiKind,
} from '../src/server/moodApi.js';
type Req = ApiRequest & { url?: string; body?: unknown };
export function deployment(env: ApiEnv & { ECHO_TEAM_CODE?: string }) {
  const code = env.ECHO_TEAM_CODE?.trim();
  const ready = !!(
    code &&
    code.length >= 16 &&
    env.MOOD_API_KEY &&
    env.MOOD_MODEL &&
    env.MOOD_API_URL?.startsWith('https://')
  );
  const handlers = new Map<ApiKind, ReturnType<typeof createMoodHandler>>();
  for (const kind of ['dj', 'mood', 'organize'] as const)
    handlers.set(kind, createMoodHandler(ready ? env : {}, kind));
  return async (req: Req, res: ApiResponse) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');
    const kind = new URL(req.url ?? '/', 'https://localhost').pathname
      .split('/')
      .pop() as ApiKind;
    const handler = handlers.get(kind);
    if (!handler) {
      res.statusCode = 404;
      res.end('[]');
      return;
    }
    if (req.method === 'POST') {
      if (!ready) {
        res.statusCode = 503;
        res.end('[]');
        return;
      }
      if (req.headers['x-echo-team'] !== code) {
        res.statusCode = 401;
        res.end('[]');
        return;
      }
    }
    const body = req.body;
    if (body === undefined) return handler(req, res);
    return handler(
      {
        method: req.method,
        headers: req.headers,
        socket: req.socket,
        async *[Symbol.asyncIterator]() {
          yield typeof body === 'string' || body instanceof Uint8Array
            ? body
            : JSON.stringify(body);
        },
      },
      res,
    );
  };
}
export default deployment(process.env as ApiEnv);

import { deployment } from '../../../api/[kind]';
import { vi } from 'vitest';
import {
  createMoodHandler,
  type ApiEnv,
  type ApiRequest,
  type ApiResponse,
} from '../../server/moodApi';

const ENV: ApiEnv = {
  MOOD_API_URL: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
  MOOD_MODEL: 'qwen-flash',
  MOOD_API_KEY: 'test-key',
};

const MOOD_PAYLOAD = JSON.stringify({
  title: '夜曲',
  lyrics: '一群嗜血的蚂蚁',
  features: 'bpm 90',
});

function request(
  method: string,
  body = '',
  headers: Record<string, string> = {},
  ip = '127.0.0.1',
): ApiRequest {
  return {
    method,
    headers: {
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      ...headers,
    },
    socket: { remoteAddress: ip },
    setEncoding() {},
    async *[Symbol.asyncIterator]() {
      if (body) yield body;
    },
  };
}

function response() {
  const state = {
    statusCode: 0,
    body: '',
    headers: {} as Record<string, string>,
    setHeader(name: string, value: string) {
      state.headers[name] = value;
    },
    end(body?: string) {
      state.body = body ?? '';
    },
  };
  return state as typeof state & ApiResponse;
}

function reply(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name] ?? null },
    json: async () => body,
  } as unknown as Response;
}

function modelReply(tags: unknown, status = 200, headers: Record<string, string> = {}) {
  return reply(
    { choices: [{ message: { content: JSON.stringify(tags) } }] },
    status,
    headers,
  );
}

async function call(handler: ReturnType<typeof createMoodHandler>, req: ApiRequest) {
  const res = response();
  await handler(req, res);
  return { status: res.statusCode, body: JSON.parse(res.body), headers: res.headers };
}

describe('mood api handler', () => {
  it('reports model only when both url and model are configured', async () => {
    const configured = await call(createMoodHandler(ENV), request('GET'));
    expect(configured.status).toBe(200);
    expect(configured.body).toEqual({
      model: 'qwen-flash',
      host: 'dashscope.aliyuncs.com',
    });
    const empty = await call(createMoodHandler({}), request('GET'));
    expect(empty.body).toEqual({ model: null, host: null });
  });

  it('rejects cross-site, wrong content-type and unconfigured calls', async () => {
    const handler = createMoodHandler(ENV);
    const crossSite = await call(
      handler,
      request('POST', MOOD_PAYLOAD, { 'sec-fetch-site': 'cross-site' }),
    );
    expect(crossSite.status).toBe(403);
    const wrongType = await call(
      handler,
      request('POST', MOOD_PAYLOAD, { 'content-type': 'text/plain' }),
    );
    expect(wrongType.status).toBe(403);
    const unconfigured = await call(
      createMoodHandler({ MOOD_API_URL: ENV.MOOD_API_URL }),
      request('POST', MOOD_PAYLOAD),
    );
    expect(unconfigured.status).toBe(503);
  });

  it('validates payload shape, lengths and body size', async () => {
    const handler = createMoodHandler(ENV, 'mood', {
      fetchImpl: vi.fn() as unknown as typeof fetch,
    });
    expect(
      (await call(handler, request('POST', JSON.stringify({ title: 1 })))).status,
    ).toBe(400);
    expect((await call(handler, request('POST', 'x'.repeat(5001)))).status).toBe(413);
    const dj = createMoodHandler(ENV, 'dj', {
      fetchImpl: vi.fn() as unknown as typeof fetch,
    });
    expect(
      (await call(dj, request('POST', JSON.stringify({ query: '安静', candidates: [] }))))
        .status,
    ).toBe(400);
    expect(
      (
        await call(
          dj,
          request('POST', JSON.stringify({ query: 'a'.repeat(301), candidates: ['x'] })),
        )
      ).status,
    ).toBe(400);
  });

  it('filters mood tags to the vocabulary and strips code fences', async () => {
    const fetchImpl = vi.fn(async () =>
      reply({
        choices: [
          { message: { content: '```json\n["治愈","胡说","深夜","伤感","轻快"]\n```' } },
        ],
      }),
    ) as unknown as typeof fetch;
    const handler = createMoodHandler(ENV, 'mood', { fetchImpl });
    const res = await call(handler, request('POST', MOOD_PAYLOAD));
    expect(res.status).toBe(200);
    expect(res.body).toEqual(['治愈', '深夜', '伤感']);
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe(ENV.MOOD_API_URL);
    expect((init as RequestInit).headers).toMatchObject({
      Authorization: 'Bearer test-key',
    });
    const sent = JSON.parse(String((init as RequestInit).body));
    expect(sent.model).toBe('qwen-flash');
    expect(sent.messages[1].content).toBe(MOOD_PAYLOAD);
  });

  it('distinguishes upstream credentials from the team code', async () => {
    const handler = createMoodHandler(ENV, 'organize', {
      fetchImpl: vi.fn(async () => reply({}, 401)) as unknown as typeof fetch,
    });
    expect(await call(handler, request('POST', MOOD_PAYLOAD))).toMatchObject({
      status: 503,
      body: { code: 'MODEL_AUTH_FAILED' },
    });
  });
  it('passes through upstream 429 and turns failures into 502', async () => {
    const limited = createMoodHandler(ENV, 'mood', {
      fetchImpl: vi.fn(async () =>
        reply({}, 429, { 'Retry-After': '7' }),
      ) as unknown as typeof fetch,
    });
    const throttled = await call(limited, request('POST', MOOD_PAYLOAD));
    expect(throttled.status).toBe(429);
    expect(throttled.headers['Retry-After']).toBe('7');

    const broken = createMoodHandler(ENV, 'mood', {
      fetchImpl: vi.fn(async () => reply({}, 500)) as unknown as typeof fetch,
    });
    expect((await call(broken, request('POST', MOOD_PAYLOAD))).status).toBe(502);

    const garbage = createMoodHandler(ENV, 'mood', {
      fetchImpl: vi.fn(async () =>
        modelReply('not-json', 200, { 'content-type': 'text/html' }),
      ) as unknown as typeof fetch,
    });
    expect((await call(garbage, request('POST', MOOD_PAYLOAD))).status).toBe(502);
  });

  it('limits paid calls per client and globally per minute', async () => {
    let now = 1_700_000_000_000;
    const fetchImpl = vi.fn(async () => modelReply(['治愈'])) as unknown as typeof fetch;
    const handler = createMoodHandler(ENV, 'mood', {
      now: () => now,
      fetchImpl,
      limits: { perClientPerMinute: 2, globalPerMinute: 3, daily: 10 },
    });
    expect((await call(handler, request('POST', MOOD_PAYLOAD))).status).toBe(200);
    expect((await call(handler, request('POST', MOOD_PAYLOAD))).status).toBe(200);
    const third = await call(handler, request('POST', MOOD_PAYLOAD));
    expect(third.status).toBe(429);
    expect(Number(third.headers['Retry-After'])).toBeGreaterThan(0);
    expect(Number(third.headers['Retry-After'])).toBeLessThanOrEqual(60);
    expect((fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(2);

    const otherClient = await call(
      handler,
      request('POST', MOOD_PAYLOAD, { 'x-forwarded-for': '203.0.113.9' }),
    );
    expect(otherClient.status).toBe(200);
    const globalBlocked = await call(
      handler,
      request('POST', MOOD_PAYLOAD, { 'x-forwarded-for': '203.0.113.10' }),
    );
    expect(globalBlocked.status).toBe(429);

    now += 60_000;
    expect((await call(handler, request('POST', MOOD_PAYLOAD))).status).toBe(200);
  });

  it('enforces a rolling daily cap and resets after 24 hours', async () => {
    let now = 1_700_000_000_000;
    const fetchImpl = vi.fn(async () => modelReply(['治愈'])) as unknown as typeof fetch;
    const handler = createMoodHandler(ENV, 'mood', {
      now: () => now,
      fetchImpl,
      limits: { perClientPerMinute: 10, globalPerMinute: 10, daily: 2 },
    });
    expect((await call(handler, request('POST', MOOD_PAYLOAD))).status).toBe(200);
    now += 61_000;
    expect((await call(handler, request('POST', MOOD_PAYLOAD))).status).toBe(200);
    now += 61_000;
    const blocked = await call(handler, request('POST', MOOD_PAYLOAD));
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['Retry-After'])).toBeGreaterThan(80_000);
    now += 86_400_000;
    expect((await call(handler, request('POST', MOOD_PAYLOAD))).status).toBe(200);
  });

  it('does not count GET, rejected or invalid requests against paid limits', async () => {
    let now = 1_700_000_000_000;
    const fetchImpl = vi.fn(async () => modelReply(['治愈'])) as unknown as typeof fetch;
    const handler = createMoodHandler(ENV, 'mood', {
      now: () => now,
      fetchImpl,
      limits: { perClientPerMinute: 1, globalPerMinute: 1, daily: 1 },
    });
    expect((await call(handler, request('GET'))).status).toBe(200);
    expect((await call(handler, request('GET'))).status).toBe(200);
    expect((await call(handler, request('POST', '{"title":1}'))).status).toBe(400);
    expect(
      (
        await call(
          handler,
          request('POST', MOOD_PAYLOAD, { 'sec-fetch-site': 'cross-site' }),
        )
      ).status,
    ).toBe(403);
    expect((await call(handler, request('POST', MOOD_PAYLOAD))).status).toBe(200);
    now += 61_000;
    expect((await call(handler, request('POST', MOOD_PAYLOAD))).status).toBe(429);
  });

  it('ranks dj candidates and drops invalid or duplicate rows', async () => {
    const fetchImpl = vi.fn(async () =>
      modelReply([
        { index: 1, reason: '贴合夜跑' },
        { index: 0, reason: '备选' },
        { index: 5, reason: '越界' },
        { index: 1, reason: '重复' },
        { index: 0, reason: '' },
      ]),
    ) as unknown as typeof fetch;
    const handler = createMoodHandler(ENV, 'dj', { fetchImpl });
    const res = await call(
      handler,
      request(
        'POST',
        JSON.stringify({
          query: '跑步听的',
          candidates: [
            { index: 0, title: '慢歌', info: '平静' },
            { index: 1, title: '快歌', info: '燃系' },
          ],
        }),
      ),
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      { index: 1, reason: '贴合夜跑' },
      { index: 0, reason: '备选' },
    ]);
  });

  it('returns organize suggestions, catalogue references and failure flags', async () => {
    const fetchImpl = vi.fn(async () =>
      modelReply({ genres: ['摇滚'], moods: ['燃系'] }),
    ) as unknown as typeof fetch;
    const lookupImpl = vi.fn(
      async () => undefined,
    ) as unknown as typeof import('../../utils/recording').lookup;
    const handler = createMoodHandler(ENV, 'organize', {
      fetchImpl,
      lookupImpl,
      limits: { perClientPerMinute: 10, globalPerMinute: 10, daily: 10 },
    });
    const body = JSON.stringify({
      title: 'Yellow',
      artist: 'Coldplay',
      album: 'Parachutes',
      duration: 266,
      lyrics: '',
      features: 'bpm 87',
      fields: ['genres', 'moods'],
      network: true,
    });
    const res = await call(handler, request('POST', body));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      suggestions: { genres: ['摇滚'], moods: ['燃系'] },
      reference: undefined,
      unavailable: false,
      web: true,
    });
    expect(lookupImpl).toHaveBeenCalledTimes(1);
    const init = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0][1] as RequestInit;
    const sent = JSON.parse(String(init.body));
    expect(sent.enable_search).toBe(true);

    const offline = createMoodHandler(ENV, 'organize', { fetchImpl, lookupImpl });
    const local = await call(
      offline,
      request('POST', body.replace('"network":true', '"network":false')),
    );
    expect(local.body).toEqual({ genres: ['摇滚'], moods: ['燃系'] });
    expect((lookupImpl as unknown as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(
      1,
    );
  });
});

it('意图理解仅发送描述，不携带客户端附加曲库', async () => {
  const fetchImpl = vi.fn(async () => modelReply({ moods: ['专注'], scene: '拼模型' }));
  const handler = createMoodHandler(ENV, 'dj', {
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  const res = await call(
    handler,
    request(
      'POST',
      JSON.stringify({ mode: 'intent', query: '拼模型', candidates: ['private'] }),
    ),
  );
  expect(res.status).toBe(200);
  expect(res.body.moods).toEqual(['专注']);
  expect(JSON.stringify(fetchImpl.mock.calls)).not.toContain('private');
});

it('线上未配置时返回 JSON，已配置时拒绝无体验码请求', async () => {
  for (const kind of ['dj', 'organize', 'mood']) {
    const url = '/api/' + kind;
    const get = await call(deployment({}), Object.assign(request('GET'), { url }));
    expect(get.body.model).toBeNull();
    const raw = { url, body: { mode: 'intent', query: '写作业' } };
    const denied = await call(
      deployment({
        ...ENV,
        MOOD_API_KEY: 'dummy',
        ECHO_TEAM_CODE: 'example-code-only-123',
      }),
      Object.assign(request('POST'), raw),
    );
    expect(denied.status).toBe(401);
    const off = await call(deployment({}), Object.assign(request('POST'), raw));
    expect(off.status).toBe(503);
  }
});
it('线上适配已解析 JSON 并保留同源检查', async () => {
  const handler = deployment({
    ...ENV,
    MOOD_API_KEY: 'dummy',
    ECHO_TEAM_CODE: 'example-code-only-123',
  });
  const req = Object.assign(request('POST'), {
    url: '/api/dj',
    body: { mode: 'intent', query: '写作业' },
  });
  req.headers['x-echo-team'] = 'example-code-only-123';
  req.headers['sec-fetch-site'] = 'cross-site';
  expect((await call(handler, req)).status).toBe(403);
  req.headers['sec-fetch-site'] = 'same-origin';
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => modelReply({ moods: ['专注'] })),
  );
  try {
    const active = deployment({
      ...ENV,
      MOOD_API_KEY: 'dummy',
      ECHO_TEAM_CODE: 'example-code-only-123',
    });
    expect((await call(active, req)).body.moods).toEqual(['专注']);
  } finally {
    vi.unstubAllGlobals();
  }
});

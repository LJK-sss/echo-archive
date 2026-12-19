import { it, expect } from 'vitest';
import { constrained, bestMatch } from '../../services/semantic';
import { useAI, reserve, today } from '../../services/intelligence';
import { parseIntent } from '../../utils/djIntent';
it('模糊召回排除否定、曲风、年份和分数冲突', () => {
  for (const q of ['不要摇滚', '英文', '纯音乐', '爵士', '2021年', '周杰伦的现场'])
    expect(constrained(q, [])).toBe(true);
  const p = parseIntent({ moods: ['怀旧'] }),
    b = parseIntent({ moods: ['燃系'] });
  expect(bestMatch([p, b], [0.91, 0.9])).toBeUndefined();
  expect(bestMatch([p, b], [0.73, 0.51])).toBeUndefined();
  expect(bestMatch([p, b], [0.92, 0.67])).toBe(p);
});
it('共享限额拒绝未授权及超额请求，跨日重置', () => {
  useAI.setState({ cloud: false, limit: 10, used: 10, day: 'old' });
  expect(() => reserve()).toThrow();
  useAI.setState({ cloud: true });
  reserve();
  expect(useAI.getState()).toMatchObject({ day: today(), used: 1 });
  useAI.setState({ used: 10 });
  expect(() => reserve()).toThrow();
});

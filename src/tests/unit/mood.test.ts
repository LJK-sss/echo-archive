import { expect, it } from 'vitest';
import { describeAudio, rankMoods } from '../../utils/mood';

it('keeps silence unlabelled and estimates a pulse train', () => {
  const samples = new Float32Array(10000);
  expect(describeAudio(samples, 1000)).toBeUndefined();
  expect(rankMoods('').tags).toEqual([]);
  for (let i = 0; i < samples.length; i += 500) samples.fill(0.9, i, i + 60);
  const audio = describeAudio(samples, 1000);
  expect(audio?.bpm).toBe(120);
  expect(rankMoods('', audio).tags).not.toContain('燃系');
  expect(rankMoods('rock', audio).tags).toContain('燃系');
});
it('combines lyrics and model votes in a limited vocabulary', () => {
  expect(rankMoods('あの日の思い出').tags).toContain('怀旧');
  expect(rankMoods('midnight rain', undefined, ['雨天', '其他']).tags).toEqual([
    '雨天',
    '深夜',
  ]);
  expect(rankMoods('阳光 微笑', undefined, ['深夜', '治愈']).tags[0]).toBe('治愈');
});

it('matches lyrical cues for a slower high-energy track without forcing a label from tempo', () => {
  const audio = { bpm: 88, energy: 0.21, bright: false };
  expect(rankMoods('', audio).tags).toEqual([]);
  expect(rankMoods('相遇 相爱 无奈', audio).tags).toEqual(['浪漫', '伤感']);
});

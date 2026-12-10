import { describe, expect, it } from 'vitest';
import {
  findActiveLrcIndex,
  formatDisplayTime,
  formatLrcTime,
  parseLrc,
  shiftLrcOffset,
  shiftSingleLrcLine,
  validateLrcRaw,
} from '../../utils/lrc';

describe('LRC utility functions', () => {
  it('parses valid LRC lines and sorts out-of-order timestamps', () => {
    const raw = `[00:05.00]Second line\n[00:01.25]First line\ninvalid line\n[00:65.00]Bad seconds`;
    const parsed = parseLrc(raw);

    expect(parsed).toEqual([
      { timeSec: 1.25, text: 'First line' },
      { timeSec: 5, text: 'Second line' },
    ]);
  });

  it('clamps negative timestamps to 00:00.00 when shifting backwards', () => {
    const raw = `[00:00.20]Intro\n[00:02.50]Verse`;
    const shifted = shiftLrcOffset(raw, -0.5);

    expect(shifted).toBe(`[00:00.00]Intro\n[00:02.00]Verse`);
  });

  it('shifts a single LRC line by ±0.1s with 0 lower clamp and sort', () => {
    const lines = parseLrc(`[00:00.05]A\n[00:02.00]B`);
    const clamped = shiftSingleLrcLine(lines, 0, -0.1);
    expect(clamped[0].timeSec).toBe(0);

    const moved = shiftSingleLrcLine(lines, 1, 0.1);
    expect(moved[1].timeSec).toBe(2.1);
  });

  it('finds active line index across playback boundaries', () => {
    const lines = parseLrc(`[00:01.00]A\n[00:04.00]B\n[00:08.00]C`);

    expect(findActiveLrcIndex(lines, 0.2)).toBe(-1);
    expect(findActiveLrcIndex(lines, 1.0)).toBe(0);
    expect(findActiveLrcIndex(lines, 5.5)).toBe(1);
    expect(findActiveLrcIndex(lines, 9.9)).toBe(2);
  });

  it('validates LRC text and formats display time with fallback', () => {
    expect(formatLrcTime(62.5)).toBe('01:02.50');
    expect(formatDisplayTime(12)).toBe('00:12');
    expect(formatDisplayTime(0)).toBe('--:--');
    expect(formatDisplayTime(-1)).toBe('--:--');
    expect(validateLrcRaw('').valid).toBe(false);
    expect(validateLrcRaw('no timestamp here').valid).toBe(false);
    expect(validateLrcRaw('[00:02.00]Valid').valid).toBe(true);
  });
});

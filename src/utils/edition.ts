export type Edition = 'live' | 'cover' | 'instrumental' | 'remix';

export const editionLabels: Record<Edition, string> = {
  live: '现场版',
  cover: '翻唱',
  instrumental: '伴奏',
  remix: '改编/混音',
};

const patterns: Record<Edition, RegExp> = {
  live: /现场|演唱会|音乐会|不插电|[(（[]\s*live|\blive\s*(?:版|版本|version)|unplugged/i,
  cover: /翻唱|翻自|重唱|翻版|[(（[]\s*cover|\bcover\s*(?:版|version)/i,
  instrumental:
    /伴奏|纯音乐|[(（[]\s*instrumental|\binstrumental\b|karaoke|off\s*vocal|\binst\.?(?:\s|$)/i,
  remix: /\bremix\b|改编|混音版|\brework\b|\bmashup\b/i,
};

/** 从歌名、专辑、文件名或目录标签中识别版本类型；没有标记返回空数组 */
export function detectEditions(...parts: (string | undefined | null)[]): Edition[] {
  const text = parts.filter(Boolean).join(' ');
  if (!text.trim()) return [];
  return (Object.keys(patterns) as Edition[]).filter((edition) =>
    patterns[edition].test(text),
  );
}

/** 目录条目必须与歌曲的版本类型完全一致，否则不采用该目录资料 */
export function editionCompatible(expected: Edition[], actual: Edition[]) {
  return (
    expected.length === actual.length && expected.every((item) => actual.includes(item))
  );
}

export function editionLabel(editions: Edition[]) {
  return editions.map((item) => editionLabels[item]).join('、');
}

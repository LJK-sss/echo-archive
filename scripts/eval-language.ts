/**
 * 离线语种判定评估（不调用付费接口，不写入任何文件）
 * 用法：npx.cmd vite-node scripts/eval-language.ts [200首数据集目录]
 * 默认读取课程工作区 ../测试素材/音乐导入/3-随机200首，测试素材不入 Git。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseFile } from 'music-metadata';
import {
  countTranslationLines,
  detectLanguage,
  detectVocal,
  isInstrumentalTag,
} from '../src/utils/language';
import { detectEditions, editionLabel, type Edition } from '../src/utils/edition';
import type { VocalTag } from '../src/types/music';

declare const process: { argv: string[]; cwd: () => string };

const dir = resolve(process.cwd(), process.argv[2] ?? '../测试素材/音乐导入/3-随机200首');
const TRUTH: Record<string, string> = {
  中文: '国语',
  英文: '英语',
  日文: '日语',
  韩文: '韩语',
  纯音乐: '纯音乐',
};

function parseCsv(input: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (cell || row.length) {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      }
      if (ch === '\r' && input[i + 1] === '\n') i++;
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** 2026-12-17 之前的旧规则副本，仅用于对比：缺歌词时会按标题假名/谚文猜语种。 */
function legacyDetect(tag = '', lyrics = '', title = '') {
  const map: Record<string, string> = {
    cmn: '国语',
    mandarin: '国语',
    国语: '国语',
    普通话: '国语',
    yue: '粤语',
    cantonese: '粤语',
    粤语: '粤语',
    ja: '日语',
    jpn: '日语',
    japanese: '日语',
    日语: '日语',
    en: '英语',
    eng: '英语',
    english: '英语',
    英语: '英语',
    ko: '韩语',
    kor: '韩语',
    korean: '韩语',
    韩语: '韩语',
    fr: '法语',
    fra: '法语',
    fre: '法语',
    french: '法语',
    法语: '法语',
    es: '西班牙语',
    spa: '西班牙语',
    spanish: '西班牙语',
    西班牙语: '西班牙语',
    de: '德语',
    deu: '德语',
    ger: '德语',
    german: '德语',
    德语: '德语',
    zxx: '纯音乐',
  };
  const code = tag.trim().toLowerCase().split(/[-_]/)[0];
  const explicit = map[code];
  if (explicit) return explicit;
  const text = lyrics.replace(/\[[^\]]*\]/g, ' ').normalize('NFKC');
  const kana = text.match(/[ぁ-ゖァ-ヺ]/g)?.length ?? 0;
  const hangul = text.match(/[가-힣]/g)?.length ?? 0;
  const han = text.match(/\p{Script=Han}/gu)?.length ?? 0;
  const latin = text.match(/[a-z]/gi)?.length ?? 0;
  const english = new Set(
    text
      .toLowerCase()
      .match(
        /\b(i|you|we|they|it|my|the|is|this|and|to|in|me|of|your|are|be|that|on|with|do|for|can|have|was|a)\b/g,
      ),
  );
  if (kana >= 6 && kana >= hangul && kana * 5 >= han) return '日语';
  if (hangul >= 6 && hangul * 5 >= han) return '韩语';
  if (latin > han && english.size >= 3) return '英语';
  if ((text.match(/[嘅咗喺唔嚟冇佢哋啲嗰畀睇俾乜嘢]/g)?.length ?? 0) >= 2) return '粤语';
  if ((han >= 20 && han >= latin) || ['zh', 'zho', 'chi', 'chinese'].includes(code))
    return '国语';
  if (/[ぁ-ゖァ-ヺ]/.test(title)) return '日语';
  if (/[가-힣]/.test(title)) return '韩语';
  return '待补充';
}

type Sample = {
  title: string;
  artist: string;
  truth: string;
  hasLrc: boolean;
  tag: string;
  legacy: string;
  next: string;
  vocal: VocalTag;
  editions: Edition[];
  translationLines: number;
  hasTranslationFile: boolean;
};

async function main() {
  const csvPath = join(dir, '原始文件', '随机200首歌曲清单.csv');
  if (!existsSync(csvPath)) throw Error('找不到清单: ' + csvPath);
  const table = parseCsv(readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, ''));
  const head = table[0];
  const index = (name: string) => head.indexOf(name);
  const samples: Sample[] = [];
  for (const cells of table.slice(1)) {
    if (!cells.length || !cells[index('歌曲名')]) continue;
    const title = cells[index('歌曲名')];
    const artist = cells[index('歌手名')];
    const album = cells[index('专辑名')];
    const filename = cells[index('压缩后音频文件名')];
    const truth = TRUTH[cells[index('语种')]] ?? '待补充';
    const stem = filename.replace(/\.[^.]+$/, '');
    const lrcPath = join(dir, '导入曲库', stem + '.lrc');
    const mp3Path = join(dir, '导入曲库', stem + '.mp3');
    const lrc = existsSync(lrcPath) ? readFileSync(lrcPath, 'utf8') : '';
    let tag = '';
    let embeddedLyrics = '';
    if (existsSync(mp3Path)) {
      try {
        const meta = await parseFile(mp3Path, { duration: false });
        tag = meta.common.language ?? '';
        embeddedLyrics = (meta.common.lyrics ?? []).map((l) => l.text ?? '').join(' ');
      } catch {
        /* 读取失败按无标签处理 */
      }
    }
    const lyrics = lrc || embeddedLyrics;
    const editions = detectEditions(title, album, filename);
    samples.push({
      title,
      artist,
      truth,
      hasLrc: !!lrc,
      tag,
      legacy: legacyDetect(tag, lyrics, title),
      next: detectLanguage(tag, lyrics, editions).language,
      vocal: detectVocal(tag, lyrics, editions),
      editions,
      translationLines: countTranslationLines(lrc),
      hasTranslationFile: existsSync(join(dir, '翻译歌词', stem + '.t.lrc')),
    });
  }

  const tally = (key: 'legacy' | 'next', list = samples) => {
    let consistent = 0;
    let wrong = 0;
    let abstain = 0;
    for (const s of list) {
      if (s[key] === '待补充') abstain++;
      else if (s[key] === s.truth) consistent++;
      else wrong++;
    }
    const answered = consistent + wrong;
    const pct = (n: number) => ((n / (list.length || 1)) * 100).toFixed(1) + '%';
    return {
      total: list.length,
      answered,
      consistent,
      wrong,
      abstain,
      compare: `作答 ${answered} (${pct(answered)}) · 清单一致 ${consistent} (${pct(consistent)}) · 误判 ${wrong} (占作答 ${((wrong / (answered || 1)) * 100).toFixed(1)}%) · 弃答 ${abstain}`,
    };
  };

  console.log('数据集:', dir);
  console.log(
    `总数 ${samples.length} | 有LRC ${samples.filter((s) => s.hasLrc).length} | 无LRC ${samples.filter((s) => !s.hasLrc).length}`,
  );
  const dist: Record<string, number> = {};
  for (const s of samples) dist[s.truth] = (dist[s.truth] ?? 0) + 1;
  console.log('清单语种分布:', JSON.stringify(dist));
  console.log('旧规则:', tally('legacy').compare);
  console.log('新规则:', tally('next').compare);

  for (const [label, list] of [
    ['纯音乐', samples.filter((s) => s.truth === '纯音乐')],
    ['非纯音乐', samples.filter((s) => s.truth !== '纯音乐')],
    ['有LRC', samples.filter((s) => s.hasLrc)],
    ['无LRC', samples.filter((s) => !s.hasLrc)],
  ] as const) {
    console.log(`\n[${label}] ${list.length} 首`);
    console.log('  旧:', tally('legacy', list).compare);
    console.log('  新:', tally('next', list).compare);
  }

  console.log('\n按清单语种（新规则）:');
  for (const truth of Object.keys(dist)) {
    const list = samples.filter((s) => s.truth === truth);
    console.log(`  ${truth} (${list.length}):`, tally('next', list).compare);
  }
  const confused = samples.filter((s) => s.next !== '待补充' && s.next !== s.truth);
  console.log(
    '\n新规则误判明细:',
    confused.length ? confused.map((s) => `${s.truth}→${s.next}`).join(', ') : '无',
  );
  const legacyWrong = samples.filter(
    (s) => s.legacy !== '待补充' && s.legacy !== s.truth,
  );
  console.log(
    '旧规则误判明细:',
    legacyWrong.length
      ? legacyWrong.map((s) => `${s.truth}→${s.legacy}`).join(', ')
      : '无',
  );

  const pure = samples.filter((s) => s.truth === '纯音乐');
  const others = samples.filter((s) => s.truth !== '纯音乐');
  const vocalCount = (list: Sample[], vocal: VocalTag) =>
    list.filter((s) => s.vocal === vocal).length;
  console.log('\n[两维拆分：有无人声]');
  console.log(
    `带器乐文件标签(zxx)的歌曲: ${samples.filter((s) => isInstrumentalTag(s.tag)).length} 首`,
  );
  console.log(
    `清单纯音乐 ${pure.length} 首: 标为纯音乐 ${vocalCount(pure, '纯音乐')} · 有词 ${vocalCount(pure, '有词')} · 未知 ${vocalCount(pure, '未知')}`,
  );
  console.log(
    `非纯音乐 ${others.length} 首: 误标纯音乐 ${vocalCount(others, '纯音乐')} · 有词 ${vocalCount(others, '有词')} · 未知 ${vocalCount(others, '未知')}`,
  );

  const bilingual = samples.filter((s) => s.translationLines > 0);
  const translationFiles = samples.filter((s) => s.hasTranslationFile);
  const marked = samples.filter((s) => s.editions.length > 0);
  console.log('\n[版本与翻译 LRC 核验]');
  console.log(
    `带单独翻译歌词(.t.lrc)的歌曲: ${translationFiles.length} 首（导入时不再当作原词）`,
  );
  console.log(
    `原词 LRC 内嵌翻译行的歌曲: ${bilingual.length} 首，共排除 ${samples.reduce((sum, s) => sum + s.translationLines, 0)} 行翻译`,
  );
  console.log(`带翻唱/现场/伴奏/改编标记的歌曲: ${marked.length} 首`);
  for (const s of marked)
    console.log(`  ${s.title} · ${s.artist} → ${editionLabel(s.editions)}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

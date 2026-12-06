const NON_TITLE_CHARACTERS = new RegExp('[^\\p{L}\\p{N}]+', 'gu');
const HAN_TITLE = new RegExp('^\\p{Script=Han}{5,}$', 'u');
const PRIMARY_EXTRA_FILLERS = new Set(['到', '了', '啊', '呢', '吗', '在']);
const SECONDARY_FILLERS = new Set(['的', '之', '最']);
const FILLER_CHARS = new Set([
  ...Array.from(PRIMARY_EXTRA_FILLERS),
  ...Array.from(SECONDARY_FILLERS),
]);
const CN_NUMERAL_MAP: Record<string, string> = {
  一: '1',
  二: '2',
  三: '3',
  四: '4',
  五: '5',
  六: '6',
  七: '7',
  八: '8',
  九: '9',
};

function normalizeTitle(title: string): string {
  return title.normalize('NFKC').toLowerCase().replace(NON_TITLE_CHARACTERS, '');
}

function stripCommonFillerChars(text: string): string {
  return Array.from(text)
    .filter((ch) => !FILLER_CHARS.has(ch))
    .join('');
}

function normalizeChineseNumerals(text: string): string {
  return Array.from(text)
    .map((ch) => CN_NUMERAL_MAP[ch] ?? ch)
    .join('');
}

function editDistanceLeq(
  leftChars: string[],
  rightChars: string[],
  maxDist: number
): number {
  const m = leftChars.length;
  const n = rightChars.length;
  if (Math.abs(m - n) > maxDist) return maxDist + 1;
  if (m === 0) return n;
  if (n === 0) return m;

  // 针对 maxDist === 1 保留相邻交换优化（如打字顺序颠倒）
  if (maxDist === 1 && m === n) {
    let diffFirst = -1;
    let diffs = 0;
    for (let i = 0; i < m; i++) {
      if (leftChars[i] !== rightChars[i]) {
        diffs += 1;
        if (diffFirst === -1) diffFirst = i;
      }
    }
    if (diffs === 0) return 0;
    if (diffs === 1) return 1;
    if (
      diffs === 2 &&
      diffFirst >= 0 &&
      diffFirst + 1 < m &&
      leftChars[diffFirst] === rightChars[diffFirst + 1] &&
      leftChars[diffFirst + 1] === rightChars[diffFirst]
    ) {
      return 1;
    }
  }

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= n; j++) {
      const cost = leftChars[i - 1] === rightChars[j - 1] ? 0 : 1;
      const del = prev[j] + 1;
      const ins = curr[j - 1] + 1;
      const sub = prev[j - 1] + cost;
      let val = del < ins ? del : ins;
      if (sub < val) val = sub;
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[n];
}

function longestCommonSubstringLen(
  leftChars: string[],
  rightChars: string[]
): number {
  const m = leftChars.length;
  const n = rightChars.length;
  if (m === 0 || n === 0) return 0;

  let prev = new Array<number>(n + 1).fill(0);
  let curr = new Array<number>(n + 1).fill(0);
  let best = 0;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (leftChars[i - 1] === rightChars[j - 1]) {
        curr[j] = prev[j - 1] + 1;
        if (curr[j] > best) best = curr[j];
      } else {
        curr[j] = 0;
      }
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
    curr.fill(0);
  }

  return best;
}

function countSharedUniqueChars(leftChars: string[], rightChars: string[]): {
  shared: number;
  uniqueLeftCount: number;
} {
  const uniqueLeft = Array.from(new Set(leftChars));
  const rightSet = new Set(rightChars);
  let shared = 0;
  for (let i = 0; i < uniqueLeft.length; i++) {
    if (rightSet.has(uniqueLeft[i])) shared += 1;
  }
  return { shared, uniqueLeftCount: uniqueLeft.length };
}

export function createSearchTitleScorer(query: string, exact: boolean) {
  const phrase = normalizeTitle(query);
  const phraseChars = Array.from(phrase);
  const strippedPhrase = stripCommonFillerChars(phrase);
  const numeralPhrase = normalizeChineseNumerals(phrase);
  const terms = query.trim().split(/\s+/).map(normalizeTitle).filter(Boolean);
  const matchTerms =
    terms.length > 1 && terms.every((term) => Array.from(term).length >= 2);

  return (title: string): number => {
    if (!phrase || typeof title !== 'string') return 0;
    const normalized = normalizeTitle(title);
    if (!normalized) return 0;

    if (normalized === phrase) return 5;
    if (normalized.includes(phrase)) return 4;
    if (exact) return 0;

    const normChars = Array.from(normalized);
    if (
      phraseChars.length >= 4 &&
      normChars.length >= 4 &&
      phrase.includes(normalized)
    ) {
      return 4;
    }

    if (matchTerms) {
      let offset = 0;
      const allTermsInOrder = terms.every((term) => {
        const index = normalized.indexOf(term, offset);
        offset = index + term.length;
        return index !== -1;
      });
      if (allTermsInOrder) return 3;
    }

    const strippedNorm = stripCommonFillerChars(normalized);
    if (
      strippedPhrase.length >= 3 &&
      strippedNorm.length >= 3 &&
      (strippedNorm === strippedPhrase ||
        strippedNorm.includes(strippedPhrase) ||
        strippedPhrase.includes(strippedNorm))
    ) {
      return 2;
    }

    if (
      phraseChars.length >= 4 &&
      editDistanceLeq(phraseChars, normChars, 1) <= 1
    ) {
      return 2;
    }

    const numeralNorm = normalizeChineseNumerals(normalized);
    if (
      numeralPhrase.length >= 3 &&
      numeralNorm.length >= 3 &&
      (numeralNorm === numeralPhrase ||
        numeralNorm.includes(numeralPhrase) ||
        numeralPhrase.includes(numeralNorm))
    ) {
      return 2;
    }

    if (
      phraseChars.length >= 5 &&
      normChars.length >= 3 &&
      phrase.endsWith(normalized)
    ) {
      return 2;
    }

    if (
      phraseChars.length >= 6 &&
      editDistanceLeq(phraseChars, normChars, 2) <= 2
    ) {
      return 1;
    }

    if (phraseChars.length >= 4 && normChars.length >= 3) {
      const lcs = longestCommonSubstringLen(phraseChars, normChars);
      const { shared, uniqueLeftCount } = countSharedUniqueChars(
        phraseChars,
        normChars
      );
      const minLen = Math.min(phraseChars.length, normChars.length);
      if (
        lcs >= 3 &&
        uniqueLeftCount > 0 &&
        shared / uniqueLeftCount >= 0.65 &&
        shared / minLen >= 0.6
      ) {
        return 1;
      }
    }

    return 0;
  };
}

export function getFallbackSearchQueries(query: string): string[] {
  const trimmed = query.trim();
  const normalized = normalizeTitle(trimmed);
  if (!normalized) return [];

  const normChars = Array.from(normalized);
  const candidates: string[] = [];
  const seen = new Set<string>([trimmed, normalized]);

  const pushCandidate = (candidate: string) => {
    const clean = candidate.trim();
    const normCand = normalizeTitle(clean);
    if (!clean || !normCand || seen.has(clean) || seen.has(normCand)) return;
    seen.add(clean);
    seen.add(normCand);
    candidates.push(clean);
  };

  // 优先级 1：逐个尝试删掉最常见的“多打虚词单字”（先删 到/了/啊/呢/吗/在，再考虑 的/之/最）
  const rawChars = Array.from(trimmed);
  const tryRemoveFiller = (fillerSet: Set<string>): boolean => {
    for (let i = 0; i < rawChars.length; i++) {
      if (fillerSet.has(rawChars[i])) {
        const removed = rawChars.slice(0, i).concat(rawChars.slice(i + 1)).join('');
        if (Array.from(normalizeTitle(removed)).length >= 3) {
          pushCandidate(removed);
          return true;
        }
      }
    }
    return false;
  };
  if (!tryRemoveFiller(PRIMARY_EXTRA_FILLERS)) {
    tryRemoveFiller(SECONDARY_FILLERS);
  }

  // 次级：全部虚词去除 / 中文数字转阿拉伯数字（如 流浪地球二 -> 流浪地球2）
  const stripped = stripCommonFillerChars(normalized);
  if (Array.from(stripped).length >= 3) {
    pushCandidate(stripped);
  }
  const numeralConverted = normalizeChineseNumerals(trimmed);
  if (numeralConverted !== trimmed) {
    pushCandidate(numeralConverted);
  }

  // 优先级 2：取后半核心关键词（如 欢迎来到龙餐馆 -> 龙餐馆）
  if (normChars.length >= 5) {
    const tail = normChars.slice(-3).join('');
    if (Array.from(tail).length >= 3) {
      pushCandidate(tail);
    }
  }

  return candidates.slice(0, 2);
}

export function getShorterSearchTitle(query: string): string | undefined {
  const fallbacks = getFallbackSearchQueries(query);
  if (fallbacks.length > 0) return fallbacks[0];

  const title = normalizeTitle(query);
  if (!HAN_TITLE.test(title)) return undefined;
  const chars = Array.from(title);
  return chars.slice(-Math.min(6, Math.floor(chars.length / 2))).join('');
}

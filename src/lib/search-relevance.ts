const NON_TITLE_CHARACTERS = new RegExp('[^\\p{L}\\p{N}]+', 'gu');
const HAN_TITLE = new RegExp('^\\p{Script=Han}{6,}$', 'u');

function normalizeTitle(title: string): string {
  return title.normalize('NFKC').toLowerCase().replace(NON_TITLE_CHARACTERS, '');
}

function differsByOneEdit(left: string, right: string): boolean {
  const [shorter, longer] = [Array.from(left), Array.from(right)].sort(
    (a, b) => a.length - b.length
  );
  if (longer.length - shorter.length > 1) return false;

  let index = 0;
  while (index < shorter.length && shorter[index] === longer[index]) index++;
  const shortTail = shorter.slice(index);
  const longTail = longer.slice(index);

  if (shorter.length !== longer.length) {
    return shortTail.join('') === longTail.slice(1).join('');
  }

  const sameAfterOne = shortTail.slice(1).join('') === longTail.slice(1).join('');
  const adjacentSwap =
    shortTail[0] === longTail[1] &&
    shortTail[1] === longTail[0] &&
    shortTail.slice(2).join('') === longTail.slice(2).join('');
  return sameAfterOne || adjacentSwap;
}

export function createSearchTitleScorer(query: string, exact: boolean) {
  const phrase = normalizeTitle(query);
  const terms = query.trim().split(/\s+/).map(normalizeTitle).filter(Boolean);
  const matchTerms = terms.length > 1 && terms.every((term) => term.length >= 2);
  const allowTypo = Array.from(phrase).length >= 5;

  return (title: string): number => {
    if (!phrase || typeof title !== 'string') return 0;
    const normalized = normalizeTitle(title);
    if (!normalized) return 0;
    if (normalized === phrase) return 4;
    if (normalized.includes(phrase)) return 3;
    if (exact) return 0;

    if (matchTerms) {
      let offset = 0;
      const allTermsInOrder = terms.every((term) => {
        const index = normalized.indexOf(term, offset);
        offset = index + term.length;
        return index !== -1;
      });
      if (allTermsInOrder) return 2;
    }

    return allowTypo && differsByOneEdit(phrase, normalized) ? 1 : 0;
  };
}

export function getShorterSearchTitle(query: string): string | undefined {
  const title = normalizeTitle(query);
  if (!HAN_TITLE.test(title)) return undefined;
  const chars = Array.from(title);
  return chars.slice(-Math.min(6, Math.floor(chars.length / 2))).join('');
}

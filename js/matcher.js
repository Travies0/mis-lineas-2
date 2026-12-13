// Compara lo que dijiste con lo que dice el guion (misma lógica que la app de Mac).

export function normalize(s) {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/** Divide el texto en palabras; las que van entre paréntesis (acotaciones) no se cuentan. */
export function tokenize(text) {
  const tokens = [];
  let depth = 0;
  let index = 0;
  for (const s of text.split(/\s+/).filter(Boolean)) {
    const opens = (s.match(/[([]/g) || []).length;
    const closes = (s.match(/[)\]]/g) || []).length;
    const inside = depth > 0 || opens > 0;
    depth = Math.max(0, depth + opens - closes);
    if (inside || !normalize(s)) {
      tokens.push({ display: s, wordIndex: null });
    } else {
      tokens.push({ display: s, wordIndex: index });
      index += 1;
    }
  }
  return tokens;
}

export function words(text) {
  return tokenize(text).filter((t) => t.wordIndex !== null).map((t) => normalize(t.display));
}

/** Texto para leer en voz alta, sin acotaciones. */
export function speakable(text) {
  const kept = [];
  for (const t of tokenize(text)) {
    if (t.wordIndex !== null) kept.push(t.display);
    else if (!normalize(t.display) && !/[()[\]]/.test(t.display)) kept.push(t.display);
  }
  return kept.join(' ');
}

function levenshtein(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > limit) return limit + 1;
    prev = cur;
  }
  return prev[b.length];
}

const NUMBERS = {
  '0': 'cero', '1': 'uno', '2': 'dos', '3': 'tres', '4': 'cuatro', '5': 'cinco', '6': 'seis',
  '7': 'siete', '8': 'ocho', '9': 'nueve', '10': 'diez', '11': 'once', '12': 'doce',
  '15': 'quince', '20': 'veinte', '30': 'treinta', '100': 'cien',
};

export function similar(a, b) {
  if (a === b) return true;
  if (NUMBERS[a] === b || NUMBERS[b] === a) return true;
  if (a === 'un' && b === 'uno') return true;
  if (Math.min(a.length, b.length) < 4) return false;
  const allowed = Math.max(a.length, b.length) >= 8 ? 2 : 1;
  return levenshtein(a, b, allowed) <= allowed;
}

/** Marca qué palabras esperadas aparecen, en orden, en lo que se escuchó. */
export function align(expected, heard) {
  const n = expected.length;
  const m = heard.length;
  if (n === 0) return [];
  if (m === 0) return new Array(n).fill(false);
  const eq = expected.map((e) => heard.map((x) => similar(e, x)));
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = eq[i][j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const result = new Array(n).fill(false);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (eq[i][j] && dp[i][j] === dp[i + 1][j + 1] + 1) {
      result[i] = true; i++; j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  return result;
}

export function score(matched) {
  if (!matched.length) return 1;
  return matched.filter(Boolean).length / matched.length;
}

/** ¿Ya dijiste la última palabra de tu línea (la "cue")? */
export function cueReached(expected, heard, matched, strictness) {
  if (!expected.length || !heard.length) return false;
  const count = Math.min(3, expected.length);
  const tail = expected.slice(-count);
  const end = heard.slice(-count);
  if (end.length !== count || !tail.every((w,i)=>similar(w,end[i]))) return false;
  return score(matched) >= strictness;
}

export function firstLetterForm(word) {
  let out = '';
  let seen = false;
  for (const ch of word) {
    if (/[\p{L}\p{N}]/u.test(ch)) {
      if (!seen) { out += ch; seen = true; }
    } else {
      out += ch;
    }
  }
  return out;
}

export function mask(word, visibility) {
  if (visibility === 'primeraLetra') return firstLetterForm(word);
  if (visibility === 'oculto') return '_'.repeat(Math.min(Math.max(word.length, 2), 8));
  return word;
}

export function masked(text, visibility) {
  if (visibility === 'completo') return text;
  return tokenize(text).map((t) => (t.wordIndex === null ? t.display : mask(t.display, visibility))).join(' ');
}

/** Divide un monólogo en fragmentos por oraciones, de al menos `minWords` palabras. */
export function chunks(text, minWords = 4) {
  const parts = [];
  let current = '';
  for (const ch of text) {
    current += ch;
    if ('.!?;:…'.includes(ch)) { parts.push(current); current = ''; }
  }
  parts.push(current);
  const trimmed = parts.map((p) => p.trim()).filter(Boolean);
  const merged = [];
  let buffer = '';
  for (const p of trimmed) {
    buffer = buffer ? buffer + ' ' + p : p;
    if (words(buffer).length >= minWords) { merged.push(buffer); buffer = ''; }
  }
  if (buffer) {
    if (merged.length) merged[merged.length - 1] += ' ' + buffer;
    else merged.push(buffer);
  }
  return merged.length ? merged : [text];
}

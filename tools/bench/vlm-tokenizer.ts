/**
 * Byte-level BPE tokenizer (GPT-2/RoBERTa style) from a Hugging Face tokenizer.json, for
 * the V7 probe CLI only: checks the `<OCR>` prompt ids and turns generated ids into text
 * on the computer. Supports what Florence-2's tokenizer uses: ByteLevel pre-tokenizer
 * without a prefix space, BPE merges, added tokens, RobertaProcessing (`<s>` … `</s>`).
 */

export interface ByteLevelBpe {
  /** Ids of `text` wrapped in `<s>` … `</s>` (plain text only; added tokens are not matched). */
  encode(text: string): number[];
  /** Text of `ids`; special added tokens are left out. */
  decode(ids: readonly number[]): string;
}

interface AddedToken {
  id: number;
  content: string;
  special: boolean;
}

/** GPT-2's byte ↔ printable character table. */
function byteTable(): string[] {
  const printable = (b: number): boolean => (b >= 33 && b <= 126) || (b >= 161 && b <= 172) || (b >= 174 && b <= 255);
  const table: string[] = [];
  let extra = 0;
  for (let b = 0; b < 256; b++) table[b] = String.fromCodePoint(printable(b) ? b : 256 + extra++);
  return table;
}

/** GPT-2 pre-tokenisation pattern (ByteLevel use_regex). */
const PRE_TOKEN = /'s|'t|'re|'ve|'m|'ll|'d| ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+/gu;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function parseTokenizerJson(json: unknown): ByteLevelBpe {
  if (!isRecord(json) || !isRecord(json.model) || json.model.type !== 'BPE' || !isRecord(json.model.vocab) || !Array.isArray(json.model.merges)) {
    throw new Error('tokenizer.json is not a BPE tokenizer.');
  }
  const pre = json.pre_tokenizer;
  if (!isRecord(pre) || pre.type !== 'ByteLevel' || pre.add_prefix_space !== false) {
    throw new Error('Only a ByteLevel pre-tokenizer without a prefix space is supported.');
  }
  const vocab = new Map<string, number>();
  const tokens = new Map<number, string>();
  for (const [token, id] of Object.entries(json.model.vocab)) {
    if (typeof id !== 'number') throw new Error('Invalid vocabulary entry.');
    vocab.set(token, id);
    tokens.set(id, token);
  }
  const ranks = new Map<string, number>();
  json.model.merges.forEach((m: unknown, rank) => {
    const pair = typeof m === 'string' ? m : Array.isArray(m) ? m.join(' ') : null;
    if (pair === null) throw new Error('Invalid merge entry.');
    ranks.set(pair, rank);
  });
  const added = new Map<number, AddedToken>();
  for (const a of Array.isArray(json.added_tokens) ? json.added_tokens : []) {
    if (!isRecord(a) || typeof a.id !== 'number' || typeof a.content !== 'string') throw new Error('Invalid added token.');
    added.set(a.id, { id: a.id, content: a.content, special: a.special === true });
  }
  const idOf = (content: string): number => {
    for (const a of added.values()) if (a.content === content) return a.id;
    const id = vocab.get(content);
    if (id === undefined) throw new Error(`Token ${content} is missing.`);
    return id;
  };
  const cls = idOf('<s>');
  const sep = idOf('</s>');

  const toChar = byteTable();
  const toByte = new Map(toChar.map((c, b) => [c, b]));
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  function bpe(word: string): string[] {
    let parts = [...word];
    for (;;) {
      let best: string | null = null;
      let bestRank = Infinity;
      for (let i = 0; i + 1 < parts.length; i++) {
        const rank = ranks.get(`${parts[i]} ${parts[i + 1]}`);
        if (rank !== undefined && rank < bestRank) {
          bestRank = rank;
          best = `${parts[i]} ${parts[i + 1]}`;
        }
      }
      if (best === null) return parts;
      const merged: string[] = [];
      for (let i = 0; i < parts.length; i++) {
        if (i + 1 < parts.length && `${parts[i]} ${parts[i + 1]}` === best) {
          merged.push(parts[i]! + parts[i + 1]!);
          i++;
        } else merged.push(parts[i]!);
      }
      parts = merged;
    }
  }

  return {
    encode(text: string): number[] {
      const ids = [cls];
      for (const piece of text.match(PRE_TOKEN) ?? []) {
        const mapped = [...encoder.encode(piece)].map((b) => toChar[b]!).join('');
        for (const token of bpe(mapped)) {
          const id = vocab.get(token);
          if (id === undefined) throw new Error('Text has a token outside the vocabulary.');
          ids.push(id);
        }
      }
      ids.push(sep);
      return ids;
    },

    decode(ids: readonly number[]): string {
      let text = '';
      let bytes: number[] = [];
      const flush = (): void => {
        text += decoder.decode(new Uint8Array(bytes));
        bytes = [];
      };
      for (const id of ids) {
        const a = added.get(id);
        if (a !== undefined) {
          if (a.special) continue;
          flush();
          text += a.content;
          continue;
        }
        const token = tokens.get(id);
        if (token === undefined) throw new Error(`Unknown token id ${id}.`);
        for (const c of token) {
          const b = toByte.get(c);
          if (b === undefined) throw new Error('Token is not byte-level text.');
          bytes.push(b);
        }
      }
      flush();
      return text;
    },
  };
}

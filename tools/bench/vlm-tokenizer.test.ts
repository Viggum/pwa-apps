import { describe, expect, it } from 'vitest';
import { parseTokenizerJson } from './vlm-tokenizer.ts';

/** Tiny invented tokenizer: "Ġ" is the byte-level form of a space, "Ã¤" of "ä". */
const json = {
  pre_tokenizer: { type: 'ByteLevel', add_prefix_space: false },
  model: {
    type: 'BPE',
    vocab: { '<s>': 0, '<pad>': 1, '</s>': 2, a: 3, b: 4, c: 5, Ġ: 6, ab: 7, Ġc: 8, abc: 9, Ã: 10, '¤': 11, 'Ã¤': 12, '?': 13 },
    merges: ['a b', 'Ġ c', 'ab c', 'Ã ¤'],
  },
  added_tokens: [
    { id: 0, content: '<s>', special: true },
    { id: 1, content: '<pad>', special: true },
    { id: 2, content: '</s>', special: true },
    { id: 14, content: '<sep>', special: false },
  ],
};

describe('parseTokenizerJson', () => {
  const tokenizer = parseTokenizerJson(json);

  it('encodes with merges in rank order and wraps in <s> … </s>', () => {
    expect(tokenizer.encode('abc c?')).toEqual([0, 9, 8, 13, 2]);
    expect(tokenizer.encode('ab ä')).toEqual([0, 7, 6, 12, 2]);
  });

  it('decodes bytes back to text, leaving special tokens out', () => {
    expect(tokenizer.decode([0, 9, 8, 13, 2, 1])).toBe('abc c?');
    expect(tokenizer.decode([7, 6, 12])).toBe('ab ä');
    expect(tokenizer.decode([3, 14, 4])).toBe('a<sep>b');
  });

  it('rejects unknown ids and text outside the vocabulary', () => {
    expect(() => tokenizer.decode([99])).toThrow(/Unknown token/);
    expect(() => tokenizer.encode('x')).toThrow(/outside the vocabulary/);
  });

  it('rejects unsupported tokenizers', () => {
    expect(() => parseTokenizerJson({ ...json, model: { ...json.model, type: 'WordPiece' } })).toThrow();
    expect(() => parseTokenizerJson({ ...json, pre_tokenizer: { type: 'ByteLevel', add_prefix_space: true } })).toThrow();
  });
});

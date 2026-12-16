import { describe, expect, it } from 'vitest';
import { formatQuestionText, keepQuestionIds, parseQuestionText, questionProblem } from './questions';

describe('parseQuestionText', () => {
  it('parses choice questions, answers, points, and multi-line prompts', () => {
    const text = `1. She ___ to school every day.
A) go
B) goes
(C) going
答案: B
配分: 5

2. What does the writer mean by "a blessing in disguise"?
Use evidence from paragraph 2.
參考答案：Something that seems bad at first but turns out good.`;
    const qs = parseQuestionText(text);
    expect(qs).toHaveLength(2);
    expect(qs[0]).toEqual({
      id: 'q1',
      prompt: 'She ___ to school every day.',
      options: ['go', 'goes', 'going'],
      answer: 'B',
      points: 5,
    });
    expect(qs[1].prompt).toBe('What does the writer mean by "a blessing in disguise"?\nUse evidence from paragraph 2.');
    expect(qs[1].options).toBeUndefined();
    expect(qs[1].answer).toBe('Something that seems bad at first but turns out good.');
  });

  it('round-trips through formatQuestionText', () => {
    const qs = parseQuestionText('1. Pick one\nA) x\nB) y\n答案: A\n配分: 2\n\n2. Explain');
    expect(parseQuestionText(formatQuestionText(qs))).toEqual(qs);
  });

  it('does not treat a prompt starting with "A." as an option', () => {
    expect(parseQuestionText('A. Read the dialogue and reply politely.')[0].prompt).toBe(
      'A. Read the dialogue and reply politely.',
    );
  });

  it('accepts common Word formats: inline options, "Ans: B", "答案：(B)", no blank line', () => {
    const qs = parseQuestionText(`1. I have lived here ____ 2010.
(A) for (B) since (C) in
答案：(B)
2. They ____ dinner now.
（A）eat
（B）are eating
Ans: B
3. Which is right?
A. see
B. at 5 p.m. C. Lee's house
答案 A`);
    expect(qs.map((q) => [q.options, q.answer])).toEqual([
      [['for', 'since', 'in'], 'B'],
      [['eat', 'are eating'], 'B'],
      [['see', "at 5 p.m. C. Lee's house"], undefined],
    ]);
  });

  it('keeps prompts that merely start with "Answer"', () => {
    expect(parseQuestionText('Answer the question politely.')[0].prompt).toBe('Answer the question politely.');
  });
});

describe('questionProblem', () => {
  it('flags missing or out-of-range choice answers only', () => {
    const q = { id: 'q1', prompt: 'p', options: ['a', 'b'] };
    expect(questionProblem('MULTIPLE_CHOICE', { ...q, answer: 'B' })).toBeNull();
    expect(questionProblem('MULTIPLE_CHOICE', { ...q, answer: 'D' })).toContain('不在選項裡');
    expect(questionProblem('MULTIPLE_CHOICE', q)).toContain('沒有答案');
    expect(questionProblem('SEMANTIC', { id: 'q1', prompt: 'p' })).toBeNull();
  });
});

describe('keepQuestionIds', () => {
  const old = [{ id: 'q1', prompt: 'one' }, { id: 'q2', prompt: 'two' }];
  const ids = (prompts: string[]) =>
    keepQuestionIds(prompts.map((prompt, i) => ({ id: `q${i + 1}`, prompt })), old).map((q) => q.id);

  it('does not shift student answers when a question is inserted, fixed, or removed', () => {
    expect(ids(['new', 'one', 'two'])).toEqual(['q3', 'q1', 'q2']);
    expect(ids(['one (typo fixed)', 'two'])).toEqual(['q1', 'q2']);
    expect(ids(['two'])).toEqual(['q2']);
  });
});

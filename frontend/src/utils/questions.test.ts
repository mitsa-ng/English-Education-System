import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { layoutsFor, SAMPLE_FILES } from './questionLayouts';
import {
  formatQuestionText,
  keepQuestionIds,
  parseQuestionsFor,
  parseQuestionText,
  questionProblem,
  splitArticle,
} from './questions';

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

  it('「題型: 作文」標成作文題（全形冒號也可），並且 round-trip', () => {
    const text = '第一部分：作文\n\n1. Write about your summer.\n題型：作文\n配分: 20\n\n2. Why?\n題型: 作文';
    const qs = parseQuestionsFor('EXAM', text);
    expect(qs).toEqual([
      { id: 'q1', prompt: 'Write about your summer.', passage: '第一部分：作文', points: 20, essay: true },
      { id: 'q2', prompt: 'Why?', essay: true },
    ]);
    expect(parseQuestionsFor('EXAM', formatQuestionText(qs))).toEqual(qs);
    expect(parseQuestionText('1. Explain')[0].essay).toBeUndefined();
    const withOptions = parseQuestionsFor('EXAM', '1. Pick\nA) x\nB) y\n答案: A\n題型: 作文');
    expect(questionProblem('EXAM', withOptions[0])).toBe('作文題不能有選項');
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

  it('attaches unnumbered paragraphs to the next question as a passage, and round-trips', () => {
    const text = `Read the story.

Tom missed his bus. He was late.

1. Why was Tom late?
答案: He missed his bus.

2. Who was late?
A) Tom
B) Ann
答案: A

Trailing note`;
    const qs = parseQuestionText(text, true);
    expect(qs.map((q) => [q.passage, q.prompt])).toEqual([
      ['Read the story.\n\nTom missed his bus. He was late.', 'Why was Tom late?'],
      [undefined, 'Who was late?'],
      [undefined, 'Trailing note'],
    ]);
    expect(parseQuestionText(formatQuestionText(qs), true)).toEqual(qs);
    expect(parseQuestionText('What does it mean?')).toHaveLength(1);
  });
});

describe('questions without a stem (cloze, listening)', () => {
  it('reads inline and multi-line options after a bare number', () => {
    const qs = parseQuestionText(
      'Tom has lived here __1__ 2010.\n\n1. (A) for (B) since (C) in\n答案: B\n2.\n(A) go\n(B) goes\n答案: A\n3. (A) x (B) y\n4. (A) z (B) w',
      true,
    );
    expect(qs.map((q) => [q.options, q.answer])).toEqual([
      [['for', 'since', 'in'], 'B'],
      [['go', 'goes'], 'A'],
      [['x', 'y'], undefined],
      [['z', 'w'], undefined],
    ]);
    expect(qs[0].passage).toBe('Tom has lived here __1__ 2010.');
    expect(qs.every((q) => q.prompt === '選出最適當的答案')).toBe(true);
    expect(parseQuestionText(formatQuestionText(qs), true)).toEqual(qs);
  });

  it('keeps a numbered prompt that merely starts with "A."', () => {
    expect(parseQuestionText('1. A. Smith wrote this. Why?')[0].prompt).toBe('A. Smith wrote this. Why?');
  });

  it('flags a number with nothing after it', () => {
    expect(questionProblem('EXAM', parseQuestionText('1.\n答案: x', true)[0])).toBe('沒有題目內容');
  });
});

describe('排版規範與範例檔', () => {
  it.each(['MULTIPLE_CHOICE', 'SEMANTIC', 'PRAGMATIC', 'READING', 'LISTENING', 'EXAM'] as const)(
    '%s 列出的每種排版和範例檔都讀得進來',
    (type) => {
      const layouts = layoutsFor(type);
      expect(layouts.length).toBeGreaterThan(1);
      const sample = readFileSync(`public${SAMPLE_FILES[type]}.txt`, 'utf8');
      for (const text of [...layouts.map((l) => l.example), sample]) {
        const { article, questions } = type === 'READING' ? splitArticle(text) : { article: '', questions: text };
        const qs = parseQuestionsFor(type, questions);
        expect(qs.map((q) => questionProblem(type, q))).toEqual(qs.map(() => null));
        // 沒有漏掉題目，也沒有把文章當成題目
        expect(qs).toHaveLength(text.match(/^(?:答案|參考答案): |^\( [A-D] \)/gm)!.length);
        expect(qs.every((q) => q.answer && (!q.options || q.options.length === 4))).toBe(true);
        expect(parseQuestionsFor(type, formatQuestionText(qs))).toEqual(qs);
        if (text === sample) {
          expect(qs.reduce((sum, q) => sum + q.points!, 0)).toBe(100);
          expect(article.startsWith('Mia found')).toBe(type === 'READING');
        }
      }
    },
  );

  it.each(['ESSAY', 'GENERAL'] as const)('%s 也有排版方式與範例檔', (type) => {
    expect(layoutsFor(type).length).toBeGreaterThan(0);
    expect(readFileSync(`public${SAMPLE_FILES[type]}.txt`, 'utf8')).toContain('評分標準');
  });

  it('選擇題的題組文章跟著下一題；沒有題號的舊寫法照樣讀得進來', () => {
    const qs = parseQuestionsFor('MULTIPLE_CHOICE', 'Tom __1__ home.\n\n1. (A) go (B) went\n答案: B\n\nPick one\nA) x\nB) y\n答案: A');
    expect(qs.map((q) => [q.passage, q.prompt])).toEqual([
      ['Tom __1__ home.', '選出最適當的答案'],
      [undefined, 'Pick one'],
    ]);
  });

  it('閱讀題檔案：小數開頭的行不算題號；只有文章或只有題目也分得出來', () => {
    expect(splitArticle('About\n3.5 million people live here.\n\n1. Where?\n答案: x')).toEqual({
      article: 'About\n3.5 million people live here.',
      questions: '1. Where?\n答案: x',
    });
    expect(splitArticle('Only a story.\n\nThe end.')).toEqual({ article: 'Only a story.\n\nThe end.', questions: '' });
    expect(splitArticle('Why?\n答案: x')).toEqual({ article: '', questions: 'Why?\n答案: x' });
  });

  it('範例檔讀成 7 題、共 100 分，文章跟著對的題目', () => {
    const qs = parseQuestionText(readFileSync('public/templates/exam-sample.txt', 'utf8'), true);
    expect(qs.map((q) => questionProblem('EXAM', q))).toEqual(Array(7).fill(null));
    expect(qs.map((q) => q.answer?.slice(0, 3))).toEqual(['B', 'B', 'B', 'A', 'B', 'C', 'Any']);
    expect(qs.reduce((sum, q) => sum + q.points!, 0)).toBe(100);
    expect(qs.map((q) => q.passage?.slice(0, 4))).toEqual(
      ['第一部分', undefined, '第二部分', undefined, '第三部分', undefined, '第四部分'],
    );
  });

  it('選項排成兩行兩欄', () => {
    const [q] = parseQuestionText('1. Pick\n(A) go (B) goes\n(C) going (D) gone\n答案: D', true);
    expect(q.options).toEqual(['go', 'goes', 'going', 'gone']);
  });

  it('讀檔常見的情況：沒有空行、答案在題號前、選項是小數', () => {
    const qs = parseQuestionText(
      'Part 1\n( B ) 1. One plus one is ___.\n( A) 1.5\n(B ) 2.0\n(  ) 2. Say hi.\n答案: hi\nRead this.\n3. Why?\n(A) x (B) y\n答案: A',
      true,
    );
    expect(qs.map((q) => [q.passage, q.prompt, q.options, q.answer])).toEqual([
      ['Part 1', 'One plus one is ___.', ['1.5', '2.0'], 'B'],
      [undefined, 'Say hi.', undefined, 'hi'],
      ['Read this.', 'Why?', ['x', 'y'], 'A'],
    ]);
  });
});

describe('questionProblem', () => {
  it('flags missing or out-of-range choice answers only', () => {
    const q = { id: 'q1', prompt: 'p', options: ['a', 'b'] };
    expect(questionProblem('MULTIPLE_CHOICE', { ...q, answer: 'B' })).toBeNull();
    expect(questionProblem('MULTIPLE_CHOICE', { ...q, answer: 'D' })).toContain('不在選項裡');
    expect(questionProblem('MULTIPLE_CHOICE', q)).toContain('沒有答案');
    expect(questionProblem('SEMANTIC', { id: 'q1', prompt: 'p' })).toBeNull();
    expect(questionProblem('EXAM', { id: 'q1', prompt: 'p' })).toBeNull();
    expect(questionProblem('EXAM', q)).toContain('沒有答案');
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

  it('tells questions with the same prompt apart by their options', () => {
    const a = { id: 'q1', prompt: 'same', options: ['a', 'b'] };
    const b = { id: 'q2', prompt: 'same', options: ['c', 'd'] };
    expect(keepQuestionIds([{ ...b, id: 'q1' }], [a, b])[0].id).toBe('q2');
    const edited = [{ ...a, options: ['a!', 'b'] }, { ...b, options: ['c!', 'd'] }];
    expect(keepQuestionIds(edited, [a, b]).map((q) => q.id)).toEqual(['q1', 'q2']);
  });
});

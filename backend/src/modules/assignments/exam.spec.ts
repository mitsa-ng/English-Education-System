import { describe, expect, it } from '@jest/globals';
import { autoGrade, cleanAnswers, examDeadline, objectiveScore, shuffleQuestions } from './exam';

const at = (hhmm: string) => new Date(`2026-12-20T${hhmm}:00.000Z`);

describe('examDeadline', () => {
  it('時限與結束時間取早的，個別延長加在最後', () => {
    const exam = { dueAt: at('10:00'), durationMinutes: 50, extraMinutes: { special: 10 } };
    expect(examDeadline(exam, 's', at('09:00'))).toEqual(at('09:50'));
    expect(examDeadline(exam, 's', at('09:30'))).toEqual(at('10:00'));
    expect(examDeadline(exam, 'special', at('09:30'))).toEqual(at('10:10'));
  });

  it('沒設時限也沒設結束時間 → 不限時', () => {
    expect(examDeadline({ dueAt: null, durationMinutes: null, extraMinutes: null }, 's', at('09:00'))).toBeNull();
  });
});

describe('cleanAnswers', () => {
  it('作文題留到 10000 字，其他開放題截在 2000 字', () => {
    const questions = [{ id: 'essay', essay: true }, { id: 'short' }];
    const long = 'I ran. '.repeat(1286).trim();
    expect(long).toHaveLength(9001);
    const out = cleanAnswers({ essay: long, short: long, other: 1 }, questions);
    expect(out.essay).toBe(long);
    expect(out.short).toHaveLength(2000);
    expect(out).not.toHaveProperty('other');
    expect(cleanAnswers({ essay: 'x'.repeat(12000) }, questions).essay).toHaveLength(10000);
  });
});

describe('計分', () => {
  const mc = [
    { id: 'q1', options: ['a', 'b'], answer: 'B', points: 2 },
    { id: 'q2', options: ['a', 'b'], answer: '(A)' },
  ];

  it('全選擇題換算百分制；沒作答算錯', () => {
    expect(autoGrade(mc, { q1: 'B' })).toBe(66.7);
    expect(autoGrade(mc, { q1: 'b', q2: 'A' })).toBe(100);
    expect(autoGrade(mc, null)).toBe(0);
  });

  it('含開放題或缺答案時不自動給分，只回選擇題小計', () => {
    const mixed = [...mc, { id: 'q3', answer: 'because' }];
    expect(autoGrade(mixed, { q1: 'B' })).toBeNull();
    expect(objectiveScore(mixed, { q1: 'B' })).toEqual({ earned: 2, total: 3, complete: false });
  });
});

describe('shuffleQuestions', () => {
  const qs = [
    ...Array.from({ length: 8 }, (_, i) => ({ id: `s${i}` })),
    { id: 'p1', passage: 'text' },
    { id: 'p2' },
    { id: 'p3' },
  ];

  it('同一位學生順序固定、不同學生不同，題組不拆開也不掉題', () => {
    const mine = shuffleQuestions(qs, 'alice').map((q) => q.id);
    expect(shuffleQuestions(qs, 'alice').map((q) => q.id)).toEqual(mine);
    expect(shuffleQuestions(qs, 'bob').map((q) => q.id)).not.toEqual(mine);
    expect([...mine].sort()).toEqual(qs.map((q) => q.id).sort());
    const p = mine.indexOf('p1');
    expect(mine.slice(p, p + 3)).toEqual(['p1', 'p2', 'p3']);
  });
});

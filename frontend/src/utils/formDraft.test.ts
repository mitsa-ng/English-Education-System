import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DRAFT_TARGETS, parseFormDraft } from './formDraft';
import { parseQuestionsFor, questionProblem } from './questions';

const prompt = readFileSync('../analyzer/app/chat.py', 'utf8');

describe('parseFormDraft', () => {
  it('系統提示列出的名稱和表單一致，範例都讀得進來', () => {
    const listed = /只能寫這些名稱之一：(.+)。/.exec(prompt)?.[1].split('、');
    expect(listed).toEqual(Object.values(DRAFT_TARGETS));

    const [notice, choice, homework, exam] = [...prompt.matchAll(/```\n([\s\S]+?)\n```/g)].map((m) => parseFormDraft(m[1]));
    expect(notice).toMatchObject({ target: 'ANNOUNCEMENT', title: '下週三小考 Unit 3' });
    expect(notice.body).toMatch(/^各位同學：\n/);
    expect(choice).toMatchObject({ target: 'MULTIPLE_CHOICE', title: '現在式練習', dueAt: '' });
    expect(homework).toMatchObject({ target: 'GENERAL', dueAt: '2099-01-07T20:00' });
    expect(parseQuestionsFor('MULTIPLE_CHOICE', choice.body).map((q) => questionProblem('MULTIPLE_CHOICE', q))).toEqual([null, null]);
    expect(exam).toMatchObject({ target: 'EXAM', title: 'Unit 3 小考', opensAt: '2099-01-07T08:10', dueAt: '2099-01-07T09:00', duration: '40' });
    const questions = parseQuestionsFor('EXAM', exam.body);
    expect(questions).toHaveLength(2);
    expect(questions.map((q) => questionProblem('EXAM', q))).toEqual([null, null]);
  });

  it('讀出時間欄位，看不懂的時間留空', () => {
    expect(
      parseFormDraft('放到：考試\n標題：期中考\n開放時間: 2099-01-31 08:10\n截止時間: 2099-01-31 09:00\n作答時間: 50 分鐘\n\n1. Hi'),
    ).toEqual({
      target: 'EXAM',
      title: '期中考',
      body: '1. Hi',
      opensAt: '2099-01-31T08:10',
      dueAt: '2099-01-31T09:00',
      duration: '50',
    });
    expect(parseFormDraft('放到: 英文作文\n截止時間: 下週五\n\nx').dueAt).toBe('');
    expect(parseFormDraft('放到: 英文作文\n截止時間: 2020-01-31 23:59\n\nx').dueAt).toBe('');
    expect(parseFormDraft('放到: 英文作文\n截止時間: 2099-13-40 23:59\n\nx').dueAt).toBe('');
  });

  it('附答案的題目不會放進學生看得到的作業說明', () => {
    const choice = '1. She ___.\nA) go\nB) goes\n答案: B';
    expect(parseFormDraft(`放到: 一般作業\n標題: A\n\n${choice}`).target).toBe('MULTIPLE_CHOICE');
    expect(parseFormDraft(`放到: 一般作業\n標題: A\n\n${choice}\n\n2. Why?\n參考答案: Because.`).target).toBeNull();
    expect(parseFormDraft('放到: 一般作業\n標題: A\n\n1. Why?\n- **答案**: Because.').target).toBeNull();
    expect(parseFormDraft('放到: 一般作業\n標題: A\n\n1. 抄寫單字\n2. 拍照上傳').target).toBe('GENERAL');
  });

  it('欄位之間空一行、日期用斜線也讀得到', () => {
    expect(parseFormDraft('放到: 一般作業\n\n標題: A\n截止時間: 2099/01/31 23:59:00\n\n內容')).toMatchObject({
      title: 'A',
      dueAt: '2099-01-31T23:59',
      body: '內容',
    });
  });

  it('標題後空一行就是內容，內容第一行的「截止時間」不會消失', () => {
    const draft = parseFormDraft('放到: 公告\n標題: 繳交提醒\n\n截止時間：2027-01-20 12:00\n繳交方式：紙本');
    expect(draft).toMatchObject({ dueAt: '', body: '截止時間：2027-01-20 12:00\n繳交方式：紙本' });
  });

  it('作業的時間寫在最後面也讀得到，不會混進最後一題；公告的照樣是內容', () => {
    expect(parseFormDraft('放到: 選擇題\n標題: A\n\n1. She ___.\nA) go\nB) goes\n答案: B\n配分: 5\n\n截止時間: 2099-12-25 23:59')).toMatchObject({
      dueAt: '2099-12-25T23:59',
      body: '1. She ___.\nA) go\nB) goes\n答案: B\n配分: 5',
    });
    expect(parseFormDraft('放到: 公告\n標題: A\n\n請繳交\n截止時間: 2099-12-25 23:59').body).toBe('請繳交\n截止時間: 2099-12-25 23:59');
  });

  it('粗體或清單寫的欄位也讀得到；小時和不存在的日期留空', () => {
    expect(
      parseFormDraft('- **放到:** 考試\n- **標題**: 期中考\n- 作答時間: 1.5 小時\n- 截止時間: 2099-02-30 23:59\n\n1. Hi'),
    ).toMatchObject({ target: 'EXAM', title: '期中考', duration: '', dueAt: '' });
  });

  it.each(['正確答案: B', 'Correct answer: B', '答：B', '【解答】\n1. B', '1. She ___. (答案: goes)'])('看得出「%s」是答案', (line) => {
    expect(parseFormDraft(`放到: 一般作業\n標題: A\n\n1. Why?\n${line}`).target).toBeNull();
  });

  it('沒有欄位或名稱不認得時由老師選，內容裡的「標題:」不會被拿走', () => {
    expect(parseFormDraft('放到: 作業\n標題: A\n\n內容')).toMatchObject({ target: null, title: 'A', body: '內容' });
    expect(parseFormDraft('各位同學\n標題: 不是欄位')).toMatchObject({ target: null, title: '', body: '各位同學\n標題: 不是欄位' });
  });
});

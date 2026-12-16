import { describe, expect, it } from '@jest/globals';
import { calculateGradebook, gradebookToCsv } from './gradebook';

describe('calculateGradebook — 加權成績計算', () => {
  const categories = [
    { id: 'cat-hw', name: '平時作業', weight: 40 },
    { id: 'cat-mid', name: '期中考', weight: 30 },
    { id: 'cat-fin', name: '期末考', weight: 30 },
  ];

  const students = [
    { studentId: 's1', name: '王小明', studentNumber: '01' },
    { studentId: 's2', name: '陳小華', studentNumber: '02' },
    { studentId: 's3', name: '林小美', studentNumber: null },
  ];

  it('類別內多筆先取平均再乘權重，並四捨五入到小數第二位', () => {
    const entries = [
      // s1: 平時 (80+90+100)/3 = 90 → 90*0.4 = 36; 期中 85 → 25.5; 期末 95 → 28.5; 總分 = 90
      { categoryId: 'cat-hw', studentId: 's1', score: 80 },
      { categoryId: 'cat-hw', studentId: 's1', score: 90 },
      { categoryId: 'cat-hw', studentId: 's1', score: 100 },
      { categoryId: 'cat-mid', studentId: 's1', score: 85 },
      { categoryId: 'cat-fin', studentId: 's1', score: 95 },
      // s2: 平時 (70+71)/2 = 70.5 → 28.2; 期中無成績 → null; 期末 83.333 → 25
      { categoryId: 'cat-hw', studentId: 's2', score: 70 },
      { categoryId: 'cat-hw', studentId: 's2', score: 71 },
      { categoryId: 'cat-fin', studentId: 's2', score: 83.333 },
    ];

    const gb = calculateGradebook('class-1', categories, entries, students);

    expect(gb.classId).toBe('class-1');
    expect(gb.rows).toHaveLength(3);

    const row1 = gb.rows[0];
    expect(row1.weightedTotal).toBe(90);
    expect(row1.categories[0]).toMatchObject({
      categoryId: 'cat-hw',
      entryCount: 3,
      average: 90,
      weightedScore: 36,
    });
    expect(row1.categories[1]).toMatchObject({ average: 85, weightedScore: 25.5 });
    expect(row1.categories[2]).toMatchObject({ average: 95, weightedScore: 28.5 });

    const row2 = gb.rows[1];
    expect(row2.categories[0]).toMatchObject({ entryCount: 2, average: 70.5, weightedScore: 28.2 });
    expect(row2.categories[1]).toMatchObject({ entryCount: 0, average: null, weightedScore: null });
    expect(row2.categories[2]).toMatchObject({ entryCount: 1, average: 83.33, weightedScore: 25 });
    expect(row2.weightedTotal).toBe(53.2);

    // s3 無任何成績：每類 average/weightedScore 皆為 null，總分為 0
    const row3 = gb.rows[2];
    expect(row3.studentNumber).toBeNull();
    expect(row3.weightedTotal).toBe(0);
    expect(row3.categories.every((c) => c.average === null && c.weightedScore === null)).toBe(true);
  });

  it('空學生清單與空類別清單時不報錯', () => {
    const gb = calculateGradebook('class-empty', [], [], []);
    expect(gb.rows).toEqual([]);
  });
});

describe('gradebookToCsv — CSV 匯出格式', () => {
  it('包含 UTF-8 BOM、權重表頭、空值空白與 CSV 引號跳脫', () => {
    const gb = calculateGradebook(
      'class-1',
      [{ id: 'c1', name: '作文', weight: 100 }],
      [{ categoryId: 'c1', studentId: 's1', score: 92 }],
      [
        { studentId: 's1', name: 'Wang, "Ming"', studentNumber: '01' },
        { studentId: 's2', name: '無成績生', studentNumber: null },
      ],
    );

    const csv = gradebookToCsv(gb);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).trim().split('\r\n');
    expect(lines[0]).toBe('座號,姓名,作文(100%),加權總分');
    expect(lines[1]).toBe('01,"Wang, ""Ming""",92,92');
    expect(lines[2]).toBe(',無成績生,,0');
  });

  it('CSV：學生姓名不會被 Excel 當成公式', () => {
    const gb = calculateGradebook('c', [], [], [{ studentId: 's', name: '=HYPERLINK("x")', studentNumber: null }]);
    expect(gradebookToCsv(gb)).toContain(`"'=HYPERLINK(""x"")"`);
  });
});

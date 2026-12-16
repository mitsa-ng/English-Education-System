import { describe, expect, it } from '@jest/globals';
import { parseImportedAnalysis } from './import-analysis.util';

describe('parseImportedAnalysis — 網頁訂閱批改結果解析與 offset 計算', () => {
  const essay = 'I go to school every day and I go home late. It is very intresting.';

  it('解析 ```json code fence 包裝的陣列，唯一出現計算 offset、重複出現回 -1', () => {
    const rawOutput = [
      '以下是批改結果：',
      '```json',
      '[',
      '  {"type": "spelling", "original": "intresting", "suggestion": "interesting", "explanation": "拼字錯誤"},',
      '  {"type": "grammar", "original": "go", "suggestion": "went", "explanation": "時態一致"},',
      '  {"type": "semantics", "original": "home late", "suggestion": "home quite late", "explanation": "語意自然度"}',
      ']',
      '```',
    ].join('\n');

    const result = parseImportedAnalysis({ rawOutput }, essay);

    expect(result.errors).toHaveLength(3);
    expect(result.errors[0]).toEqual({
      type: 'spelling',
      original: 'intresting',
      suggestion: 'interesting',
      explanation: '拼字錯誤',
      offset: essay.indexOf('intresting'),
      length: 'intresting'.length,
    });
    // "go" 在文章出現 2 次 → offset 應為 -1
    expect(result.errors[1].offset).toBe(-1);
    expect(result.errors[1].type).toBe('grammar');
    // "semantics" 正規化為 "semantic"
    expect(result.errors[2].type).toBe('semantic');
    expect(result.errors[2].offset).toBe(essay.indexOf('home late'));

    expect(result.summary).toEqual({
      spellingCount: 1,
      grammarCount: 1,
      semanticCount: 1,
      wordCount: 15,
    });
  });

  it('解析夾雜前後說明文字的 { "errors": [...] } 物件', () => {
    const rawOutput =
      '沒問題！JSON 如下： {"errors":[{"type":"spelling","original":"intresting","suggestion":"interesting"}]} 希望有幫助。';
    const result = parseImportedAnalysis({ rawOutput }, essay);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].offset).toBe(essay.indexOf('intresting'));
    expect(result.summary.spellingCount).toBe(1);
  });

  it('無效 JSON 或純文字 → 丟出 400 BadRequest', () => {
    expect(() =>
      parseImportedAnalysis({ rawOutput: '這篇文章寫得很好，沒有 JSON 格式。' }, essay),
    ).toThrow('無法從貼上內容解析出有效的 JSON 錯誤清單');
  });
});

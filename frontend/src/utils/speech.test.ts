import { describe, expect, it } from 'vitest';
import { speechParts } from './speech';

describe('speechParts', () => {
  it('中英文分開，各用自己的發音；Markdown 符號和只有標點的段落不唸', () => {
    expect(speechParts('**例句**：She has *finished* it.\n\n| --- |\n1. 現在完成式')).toEqual([
      { text: '例句 ：', lang: 'zh-TW' },
      { text: 'She has  finished  it.', lang: 'en-US' },
      { text: '1. 現在完成式', lang: 'zh-TW' },
    ]);
  });
});

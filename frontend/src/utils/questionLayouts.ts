import type { AssignmentType } from '../types/api';
import { isMixedType } from './questions';

export interface QuestionLayout {
  name: string;
  note: string;
  example: string;
  /** 只有聽力作業與考試能用（題組文章、混合題型）。 */
  mixedOnly?: boolean;
  /** 選擇題作業不能用的問答題。 */
  open?: boolean;
}

/** 老師可以照著排的格式；每一種都有測試確保讀得進來。 */
export const QUESTION_LAYOUTS: QuestionLayout[] = [
  {
    name: '一般選擇題',
    note: '題號、題目、選項各自一行，最後寫答案和配分。沒寫配分就是 1 分。',
    example: '1. She ___ to school by bus every day.\nA) go\nB) goes\nC) going\nD) gone\n答案: B\n配分: 5',
  },
  {
    name: '選項同一行',
    note: '選項可以排在同一行，從 (A) 開始依序寫。',
    example: '1. I have lived here ___ 2019.\n(A) for (B) since (C) from (D) in\n答案: B\n配分: 5',
  },
  {
    name: '答案在題號前',
    note: '考卷常見的寫法，括號裡填答案。',
    example: '( C ) 1. He apologized ___ being late.\n(A) to (B) about (C) for (D) of',
  },
  {
    name: '克漏字',
    note: '文章放在題目前面，空格標上題號。題目只寫題號和選項。',
    example:
      'Tom missed his bus this morning, so he __1__ to school in the rain. His teacher gave him a cup of tea __2__ he arrived.\n\n1. (A) walk (B) walked (C) walking (D) walks\n答案: B\n2. (A) when (B) which (C) who (D) what\n答案: A',
    mixedOnly: true,
  },
  {
    name: '題組閱讀',
    note: '文章不要加題號，和前後的題目各空一行。大題說明也是這樣寫。',
    example:
      '第二部分：閱讀測驗\n\nThe library opens at nine and closes at six. On Sundays it closes two hours earlier.\n\n1. What time does the library close on Sundays?\nA) Three\nB) Four\nC) Five\nD) Six\n答案: B\n配分: 10',
    mixedOnly: true,
  },
  {
    name: '問答題',
    note: '沒有選項的就是問答題。參考答案寫成一行，只有老師看得到。',
    example: '1. What does "reluctant" mean?\n參考答案: unwilling to do something\n配分: 10',
    open: true,
  },
];

export const layoutsFor = (type: AssignmentType): QuestionLayout[] =>
  QUESTION_LAYOUTS.filter(
    (l) =>
      isMixedType(type) || (!l.mixedOnly && (type === 'MULTIPLE_CHOICE' ? !l.open : type === 'READING' || l.open)),
  );

import type { AssignmentType } from '../types/api';

export interface QuestionLayout {
  name: string;
  note: string;
  example: string;
  types: AssignmentType[];
}

/** 老師可以照著排的格式；每一種都有測試確保讀得進來。 */
export const QUESTION_LAYOUTS: QuestionLayout[] = [
  {
    name: '作文題目與評分標準',
    note: '沒有固定格式，整份文字都會放進題目說明，學生看得到。',
    example:
      '題目：A Person I Admire\n\n請寫一篇 120 到 150 字的英文作文。\n第一段：介紹這個人是誰，以及你怎麼認識對方。\n第二段：舉一個例子，說明你欣賞的原因。\n\n評分標準：\n內容 40 分\n組織 20 分\n文法 20 分\n用字與拼字 20 分',
    types: ['ESSAY'],
  },
  {
    name: '看情境寫信',
    note: '寫清楚情境、收信人和必寫的重點，AI 批改時也會參考。',
    example:
      '情境：你的外國朋友 Amy 下個月要來台灣玩三天。\n\n請寫一封 100 到 120 字的英文電子郵件給 Amy，內容要包含：\n1. 推薦一個景點，並說明原因。\n2. 提醒對方要準備什麼。\n3. 約定見面的時間和地點。',
    types: ['ESSAY'],
  },
  {
    name: '作業說明',
    note: '沒有固定格式，整份文字都會放進題目說明，學生看得到。',
    example:
      '這次作業：Unit 3 單字與口說練習\n\n1. 把 Unit 3 的 20 個單字各抄寫一次，並各造一個句子。\n2. 拍照上傳，字跡要清楚。\n\n評分標準：\n完成度 60 分\n句子正確 40 分',
    types: ['GENERAL'],
  },
  {
    name: '文章加題目',
    note: '文章放最前面，會自動放進「閱讀文章」。從第一個題號開始是題目。',
    example:
      'Mia found an old camera in her grandfather\'s room. It still had film inside. She took it to a shop, and a week later she saw photos of her grandfather as a young sailor.\n\n1. What did Mia find in the camera?\n參考答案: Film with photos of her grandfather as a young sailor.\n配分: 10\n\n2. How do you think Mia felt when she saw the photos? Use evidence from the story.\n參考答案: Surprised, because she learned that her grandfather had been a sailor.\n配分: 20',
    types: ['READING'],
  },
  {
    name: '字詞意思',
    note: '把要解釋的字詞放在句子裡。參考答案寫成一行，只有老師看得到。',
    example:
      '1. What does "reluctant" mean in this sentence?\nShe was reluctant to speak in front of the class.\n參考答案: not willing to do something\n配分: 10',
    types: ['SEMANTIC'],
  },
  {
    name: '換句話說',
    note: '請學生用自己的話重寫句子。意思相同就算對，不必和參考答案一字不差。',
    example:
      '1. Rewrite the sentence in your own words without changing its meaning.\nThe match was called off because of the rain.\n參考答案: The match was cancelled because it rained.\n配分: 10',
    types: ['SEMANTIC'],
  },
  {
    name: '情境回應',
    note: '先寫情境和對象，再問學生會怎麼說。可以有很多種合適的回答。',
    example:
      '1. 情境：你忘了帶作業，想請老師讓你明天再交。\nWhat would you say to your teacher?\n參考答案: I\'m sorry, I left my homework at home. Could I hand it in tomorrow?\n配分: 10',
    types: ['PRAGMATIC'],
  },
  {
    name: '說話者的意思',
    note: '給一小段對話，問說話者真正想表達什麼。對話中間不要空行，說話者寫名字，寫成「A:」會被當成選項。',
    example:
      '1. Read the dialogue.\nTom: Are you coming to the party tonight?\nAnn: I have an exam tomorrow.\nWhat does Ann mean?\n參考答案: She is not going to the party because she needs to study.\n配分: 10',
    types: ['PRAGMATIC'],
  },
  {
    name: '聽力選擇題',
    note: '題號要和音檔裡念的一樣。只有題號和選項、沒有題目也可以。',
    example:
      '第一部分：聽對話，選出最適當的答案。\n\n1. Where are the speakers?\n(A) At a bank (B) At a station (C) At a school (D) At a park\n答案: B\n配分: 5',
    types: ['LISTENING'],
  },
  {
    name: '聽寫',
    note: '沒有選項的題目由學生打字回答。參考答案寫成一行，只有老師看得到。',
    example: '1. Write down the sentence you hear.\n參考答案: The train leaves at half past seven.\n配分: 10',
    types: ['LISTENING'],
  },
  {
    name: '一般選擇題',
    note: '題號、題目、選項各自一行，最後寫答案和配分。沒寫配分就是 1 分。',
    example: '1. She ___ to school by bus every day.\nA) go\nB) goes\nC) going\nD) gone\n答案: B\n配分: 5',
    types: ['MULTIPLE_CHOICE', 'READING', 'LISTENING', 'EXAM'],
  },
  {
    name: '選項同一行',
    note: '選項可以排在同一行，從 (A) 開始依序寫。',
    example: '1. I have lived here ___ 2019.\n(A) for (B) since (C) from (D) in\n答案: B\n配分: 5',
    types: ['MULTIPLE_CHOICE', 'READING', 'LISTENING', 'EXAM'],
  },
  {
    name: '答案在題號前',
    note: '考卷常見的寫法，括號裡填答案。',
    example: '( C ) 1. He apologized ___ being late.\n(A) to (B) about (C) for (D) of',
    types: ['MULTIPLE_CHOICE', 'READING', 'LISTENING', 'EXAM'],
  },
  {
    name: '克漏字',
    note: '文章放在題目前面，空格標上題號。題目只寫題號和選項。',
    example:
      'Tom missed his bus this morning, so he __1__ to school in the rain. His teacher gave him a cup of tea __2__ he arrived.\n\n1. (A) walk (B) walked (C) walking (D) walks\n答案: B\n2. (A) when (B) which (C) who (D) what\n答案: A',
    types: ['MULTIPLE_CHOICE', 'EXAM'],
  },
  {
    name: '題組閱讀',
    note: '文章不要加題號，和前後的題目各空一行。大題說明也是這樣寫。',
    example:
      '第二部分：閱讀測驗\n\nThe library opens at nine and closes at six. On Sundays it closes two hours earlier.\n\n1. What time does the library close on Sundays?\nA) Three\nB) Four\nC) Five\nD) Six\n答案: B\n配分: 10',
    types: ['MULTIPLE_CHOICE', 'EXAM'],
  },
  {
    name: '問答題',
    note: '沒有選項的就是問答題。參考答案寫成一行，只有老師看得到。',
    example: '1. What does "reluctant" mean?\n參考答案: unwilling to do something\n配分: 10',
    types: ['EXAM'],
  },
];

/** 範例檔路徑，後面接 .docx 或 .txt。 */
export const SAMPLE_FILES: Record<AssignmentType, string> = {
  ESSAY: '/templates/essay-sample',
  GENERAL: '/templates/general-sample',
  MULTIPLE_CHOICE: '/templates/multiple_choice-sample',
  SEMANTIC: '/templates/semantic-sample',
  PRAGMATIC: '/templates/pragmatic-sample',
  READING: '/templates/reading-sample',
  LISTENING: '/templates/listening-sample',
  EXAM: '/templates/exam-sample',
};

export const layoutsFor = (type: AssignmentType): QuestionLayout[] =>
  QUESTION_LAYOUTS.filter((l) => l.types.includes(type));

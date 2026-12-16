#!/usr/bin/env node
/**
 * 示範資料：建一個班、12 位學生、5 種題型作業，學生依程度作答後「只提交、不批改」，
 * 讓老師自己走一遍批改流程（AI 輔助 → 自己評分 → 發還）。
 *
 * 用法：node scripts/seed-demo.mjs [API_BASE]   預設 http://localhost:8088/v1
 * 可重跑：每次新建一個班與一組學生帳號（帳號前綴帶執行時間），老師帳號固定。
 */

const BASE = (process.argv[2] ?? process.env.API_BASE ?? 'http://localhost:8088/v1').replace(/\/$/, '');
const TEACHER = { email: 'demo-teacher@example.com', password: 'DemoTeach2026', name: '示範老師' };
const STUDENT_PASSWORD = 'Student2026';
const RUN = new Date().toISOString().slice(5, 16).replace(/\D/g, ''); // MMDDhhmm

async function api(method, path, body, token) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = new Error(`${method} ${path} → ${res.status} ${data?.error?.code ?? ''} ${data?.error?.message ?? text}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function teacherToken() {
  try {
    return (await api('POST', '/auth/login', { email: TEACHER.email, password: TEACHER.password })).accessToken;
  } catch (e) {
    if (e.status !== 401) throw e;
    return (await api('POST', '/auth/register', TEACHER)).accessToken;
  }
}

// ── 題目 ────────────────────────────────────────────────────────────────

const MC = [
  { prompt: 'My brother ___ soccer every Saturday.', options: ['play', 'plays', 'playing', 'played'], answer: 'B', points: 10 },
  { prompt: 'If I ___ more time, I would learn to play the guitar.', options: ['have', 'had', 'will have', 'am having'], answer: 'B', points: 10 },
  { prompt: 'The movie was so ___ that I fell asleep halfway through.', options: ['bored', 'boring', 'bore', 'boredom'], answer: 'B', points: 10 },
  { prompt: 'She has lived in Taipei ___ 2019.', options: ['for', 'since', 'from', 'during'], answer: 'B', points: 10 },
  { prompt: 'Choose the word closest in meaning to "reluctant".', options: ['eager', 'unwilling', 'careless', 'curious'], answer: 'B', points: 15 },
  { prompt: 'Neither the teacher nor the students ___ aware of the change.', options: ['was', 'were', 'is', 'be'], answer: 'B', points: 15 },
  { prompt: 'The report ___ by the committee next week.', options: ['will review', 'will be reviewed', 'reviews', 'is reviewing'], answer: 'B', points: 15 },
  { prompt: 'He apologized ___ being late.', options: ['to', 'for', 'about', 'of'], answer: 'B', points: 15 },
];

const SEMANTIC = [
  { prompt: '"After the storm, the village was left in ruins." What does "in ruins" mean here?', answer: 'Badly damaged or destroyed.', points: 20 },
  { prompt: 'Rewrite in your own words: "She was on cloud nine after hearing the news."', answer: 'She was extremely happy after hearing the news.', points: 20 },
  { prompt: '"The new policy is a double-edged sword." Explain what the speaker means.', answer: 'The policy has both advantages and disadvantages.', points: 20 },
  { prompt: 'What is the difference in meaning between "I stopped to smoke" and "I stopped smoking"?', answer: 'The first means I paused (what I was doing) in order to smoke; the second means I quit the habit of smoking.', points: 20 },
  { prompt: '"Tom is a night owl." Based on context clues, what kind of person is Tom?', answer: 'Someone who likes to stay up late and is active at night.', points: 20 },
];

const PRAGMATIC = [
  { prompt: 'You want to borrow a pen from a classmate you don\'t know well. What would you say?', answer: 'Excuse me, could I borrow a pen, please? / Do you mind if I borrow your pen?', points: 25 },
  { prompt: 'Your teacher says: "It\'s a bit cold in here, isn\'t it?" while looking at the open window. What does the teacher probably want, and how would you respond?', answer: 'The teacher is indirectly asking someone to close the window. Response: "Shall I close the window?" (then close it).', points: 25 },
  { prompt: 'Write an email opening line to a university professor you have never met, asking about a summer program.', answer: 'Dear Professor Lin, I am writing to inquire about the summer program... (formal greeting, polite, introduces purpose)', points: 25 },
  { prompt: 'Your friend invites you to a party, but you can\'t go. Decline politely without hurting their feelings.', answer: 'Thanks so much for inviting me! I\'d love to come, but I already have plans that day. Hope you have a great time — let\'s hang out soon.', points: 25 },
];

const PASSAGE = `The Four-Day School Week

In recent years, a growing number of rural school districts in the United States have switched to a four-day school week. Supporters argue that the change saves money on transportation, heating, and substitute teachers. They also claim that a three-day weekend helps attract teachers to areas where it is hard to hire, and gives families more time together.

However, the evidence is mixed. A 2021 study of districts in Oregon found that students in four-day schools scored slightly lower in math and reading than similar students in five-day schools, especially students from low-income families. Researchers suggested that the extra day off can be a problem for working parents who must find childcare, and for students who depend on school meals.

Some districts have tried to solve these problems by offering optional "Friday programs" with tutoring, sports, and free lunch. Early reports show that students who attend these programs perform as well as those in traditional schedules. Still, critics point out that such programs cost money, which reduces the savings that made the four-day week attractive in the first place.

In the end, whether a four-day week is a good idea may depend less on the number of days and more on how the time is used.`;

const READING = [
  { prompt: 'According to the passage, what are TWO reasons some districts adopt a four-day week?', answer: 'Saves money (transportation/heating/substitutes); helps attract/hire teachers; more family time (any two).', points: 20 },
  { prompt: 'Which group of students was most negatively affected in the Oregon study? Why might this be?', answer: 'Students from low-income families; their parents may struggle with childcare and they may depend on school meals.', points: 25 },
  { prompt: 'Explain the problem critics raise about "Friday programs". Use evidence from the passage.', answer: 'They cost money, which reduces the savings that were the original reason for the four-day week (paragraph 3).', points: 25 },
  { prompt: 'Do you agree with the author\'s final statement? Support your opinion with at least one detail from the passage and one reason of your own.', answer: 'Open answer. A strong response takes a clear position, cites a passage detail (e.g., Friday program results), and adds a personal/logical reason.', points: 30 },
];

const ESSAY_PROMPT = `Topic: Should students be allowed to use smartphones at school?
Write 120–180 words. State your opinion clearly, give at least two reasons with examples, and write a conclusion.`;

const withIds = (qs) => qs.map((q, i) => ({ id: `q${i + 1}`, ...q }));

// ── 學生與作答（依程度）────────────────────────────────────────────────

const STUDENTS = [
  ['王小明', 'strong'], ['林佳穎', 'strong'], ['陳柏宇', 'strong'],
  ['張雅婷', 'mid'], ['李承恩', 'mid'], ['黃詩涵', 'mid'], ['吳冠廷', 'mid'],
  ['劉怡君', 'weak'], ['蔡宗翰', 'weak'], ['楊子晴', 'weak'],
  ['許家豪', 'absent'], ['鄭心怡', 'partial'],
];

const MC_ANSWERS = {
  strong: ['B', 'B', 'B', 'B', 'B', 'B', 'B', 'A'],
  mid: ['B', 'A', 'A', 'B', 'B', 'A', 'A', 'B'],
  weak: ['A', 'A', 'A', 'A', 'A', 'A', 'C', 'A'],
  partial: ['B', 'B', '', '', 'B', '', '', ''],
};

const SEMANTIC_ANSWERS = {
  strong: [
    'It means the village was almost completely destroyed.',
    'She felt extremely happy when she heard the news.',
    'It means the policy brings good results but also causes problems.',
    '"Stopped to smoke" means I stopped doing something so I could smoke. "Stopped smoking" means I quit smoking.',
    'Tom likes to stay up late at night.',
  ],
  mid: [
    'The village is broken.',
    'She was very happy.',
    'The policy is dangerous.',
    'They are the same, both mean not smoke.',
    'Tom is like a bird.',
  ],
  weak: ['village have rain', 'She in the sky', 'sword is sharp', 'I dont know', 'Tom is owl'],
  partial: ['It was destroyed.', 'She was very very happy.', '', '', ''],
};

const PRAGMATIC_ANSWERS = {
  strong: [
    'Excuse me, could I borrow a pen, please? I forgot mine.',
    'She probably wants someone to close the window. I would say, "Would you like me to close the window?"',
    'Dear Professor Chen, my name is Wang Xiao-ming, a high school student from Taipei. I am writing to ask about your summer program.',
    'Thank you so much for the invitation! Unfortunately I have a family dinner that night. Have fun, and let\'s meet up next week!',
  ],
  mid: [
    'Give me your pen.',
    'She is cold. I say "Yes, it is cold."',
    'Hi Professor! I want to know about summer program.',
    'Sorry I can\'t go.',
  ],
  weak: ['pen please', 'yes', 'Hello teacher', 'no'],
  partial: ['Can I use your pen?', '', '', 'I am busy, sorry.'],
};

const READING_ANSWERS = {
  strong: [
    'It saves money on things like buses and heating, and it helps schools attract teachers.',
    'Students from low-income families did worse, maybe because their parents work and cannot find childcare, and they need the free school lunch.',
    'Critics say Friday programs cost money, so the school does not save as much money, which was the main reason for the four-day week.',
    'I agree. The passage says students in Friday programs did as well as those in five-day schools, so what matters is how the time is used. Also, a long weekend is useless if students just play games all day.',
  ],
  mid: [
    'To save money.',
    'Poor students, because they are poor.',
    'Friday programs are expensive.',
    'I agree because four days is good for students. We can rest more.',
  ],
  weak: ['money', 'low students', 'it is bad', 'yes'],
  partial: ['It saves money and teachers like it.', 'Low-income students.', '', ''],
};

const ESSAYS = {
  strong: `I believe students should be allowed to use smartphones at school, but only with clear rules. First, smartphones are powerful learning tools. For example, students can look up new words in an online dictionary or watch a short video that explains a difficult science concept. Second, phones help students stay safe. If there is an emergency, students can contact their parents immediately. However, phones can also be distracting, so schools should ask students to put them away during class unless the teacher allows it. In conclusion, smartphones bring more benefits than problems when they are used responsibly.`,
  mid: `I think students should can use smartphone in school. Because smartphone is very useful. We can search informations on the internet when we dont know something. Also we can call our parents. But some students play games in class and it is not good. So teacher must to check. In conclusion, I agree students use smartphone in school.`,
  weak: `smartphone is good. I like smartphone. in school we use phone to play game and talk with friend. teacher say no phone but I think phone is good becuase it is fun. I want use phone everyday.`,
  partial: `Smartphones can be useful for students, for example to check the dictionary. But they are also distracting.`,
};

// ── 主流程 ─────────────────────────────────────────────────────────────

async function main() {
  console.log(`API：${BASE}`);
  const tToken = await teacherToken();
  const klass = await api('POST', '/classes', { name: `批改流程測試班 ${RUN}`, description: '示範資料（scripts/seed-demo.mjs）' }, tToken);

  const created = await api(
    'POST',
    `/classes/${klass.id}/students`,
    {
      students: STUDENTS.map(([name], i) => ({
        name,
        studentNumber: String(i + 1).padStart(2, '0'),
        username: `s${RUN}_${String(i + 1).padStart(2, '0')}`,
        initialPassword: STUDENT_PASSWORD,
      })),
    },
    tToken,
  );

  const due = new Date(Date.now() + 7 * 86400_000).toISOString();
  const mk = (title, type, description, questions) =>
    api('POST', `/classes/${klass.id}/assignments`, { title, type, description, questions, dueAt: due, publishNow: true }, tToken);

  const assignments = {
    mc: await mk('Unit 5 文法與字彙選擇題', 'MULTIPLE_CHOICE', '請選出最適合的答案。', withIds(MC)),
    semantic: await mk('語意理解：慣用語與上下文', 'SEMANTIC', '請用英文回答，說明字詞或句子在上下文中的意思。', withIds(SEMANTIC)),
    pragmatic: await mk('語用情境：得體的英文回應', 'PRAGMATIC', '想像你在以下情境中，寫出得體的英文回應。', withIds(PRAGMATIC)),
    reading: await mk('閱讀素養：The Four-Day School Week', 'READING', PASSAGE, withIds(READING)),
    essay: await mk('英文作文：Smartphones at School', 'ESSAY', ESSAY_PROMPT, undefined),
  };

  const toAnswers = (list) =>
    Object.fromEntries(list.map((a, i) => [`q${i + 1}`, a]).filter(([, a]) => a));

  let submitted = 0;
  for (const [i, [name, level]] of STUDENTS.entries()) {
    if (level === 'absent') continue; // 留一位完全沒交，測試 PENDING 名單
    const username = created.created[i].username;
    const sToken = (await api('POST', '/auth/login', { username, password: STUDENT_PASSWORD })).accessToken;
    const submit = (a, body) => api('POST', `/assignments/${a.id}/submissions`, body, sToken);

    await submit(assignments.mc, { answers: toAnswers(MC_ANSWERS[level]) });
    await submit(assignments.semantic, { answers: toAnswers(SEMANTIC_ANSWERS[level]) });
    await submit(assignments.pragmatic, { answers: toAnswers(PRAGMATIC_ANSWERS[level]) });
    submitted += 3;
    if (level !== 'partial') {
      await submit(assignments.reading, { answers: toAnswers(READING_ANSWERS[level]) });
      submitted += 1;
    }
    if (level !== 'weak' || i % 2 === 0) {
      await submit(assignments.essay, { content: ESSAYS[level] });
      submitted += 1;
    }
    console.log(`  ${name}（${level}）已提交`);
  }

  console.log(`\n完成：班級「${klass.name}」，${STUDENTS.length} 位學生，5 份作業，${submitted} 份提交（全部未批改）。`);
  console.log(`老師登入：${TEACHER.email} / ${TEACHER.password}`);
  console.log(`學生登入：帳號 s${RUN}_01 ~ s${RUN}_${STUDENTS.length}，密碼 ${STUDENT_PASSWORD}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});

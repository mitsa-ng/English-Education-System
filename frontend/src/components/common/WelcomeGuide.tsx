import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { UserInfo } from '@/context/AuthContext';
import { Button } from './Button';
import { Modal } from './Modal';
import { cn } from './utils';

interface GuideStep {
  title: string;
  detail: string;
  path: string;
}

const TEACHER_STEPS: GuideStep[] = [
  { title: '建立班級', detail: '在「班級管理」開班，系統會產生邀請碼，交給學生，學生用它註冊就會加入班級。', path: '/teacher/classes' },
  { title: '出作業', detail: '在「作業管理」出題，也可以直接上傳考卷檔案出題。', path: '/teacher/assignments' },
  { title: '批改', detail: '學生交了以後，到「批改工作區」打分數、寫評語、發還。', path: '/teacher/grading' },
  { title: '接上 AI 服務', detail: '想用 AI 助教和批改時的「AI 分析」，先在「AI 服務設定」連結你的 AI 服務。', path: '/teacher/ai-settings' },
];

// 助教不能開班、出作業（後端只限 TEACHER），只留助教做得到的事
const ASSISTANT_STEPS: GuideStep[] = [
  { title: '批改', detail: '學生交了以後，到「批改工作區」打分數、寫評語、發還。', path: '/teacher/grading' },
  { title: '登錄成績', detail: '「成績總表」依老師設的評分類別加權算總成績，你可以在這裡登錄分數。', path: '/teacher/gradebook' },
  { title: '接上 AI 服務', detail: '批改時的「AI 分析」先用你在「AI 服務設定」連結的服務，沒設定就用班級老師的。', path: '/teacher/ai-settings' },
];

const STUDENT_STEPS: GuideStep[] = [
  { title: '加入班級', detail: '用邀請碼註冊的已經在班上了。要加入別的班，到「我的作業」輸入老師給的 8 碼邀請碼。', path: '/student/assignments' },
  { title: '寫作業、交出去', detail: '截止前、老師還沒評分前都可以重新提交，以最後一次為準。', path: '/student/assignments' },
  { title: '看批改結果', detail: '老師發還後，到「提交紀錄」看分數和評語。', path: '/student/submissions' },
  { title: '有好幾位老師', detail: '每位老師有自己的網址，在「伺服器設定」加進來就能切換，每個站要各自登入。', path: '/student/servers' },
];

const stepsFor = (role: UserInfo['role']): GuideStep[] =>
  role === 'TEACHER' ? TEACHER_STEPS : role === 'ASSISTANT' ? ASSISTANT_STEPS : STUDENT_STEPS;

// shortcut: 看過與否只記在這台裝置的瀏覽器，換裝置會再看到一次；要跨裝置就改存後端
const storageKey = (userId: string) => `eet_welcome_done:${userId}`;

export function WelcomeGuide({ user }: { user: Pick<UserInfo, 'id' | 'role'> }) {
  const [isOpen, setIsOpen] = useState(() => !localStorage.getItem(storageKey(user.id)));
  const steps = stepsFor(user.role);

  const finish = () => {
    localStorage.setItem(storageKey(user.id), '1');
    setIsOpen(false);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={finish}
      title="第一次使用，照這幾步走"
      description="點任一步會直接帶你過去。之後不會再跳出來。"
      footer={<Button onClick={finish}>知道了</Button>}
    >
      <ol className="flex flex-col gap-[3px]">
        {steps.map((step, index) => (
          <li key={step.title}>
            <Link
              to={step.path}
              onClick={finish}
              className={cn(
                'flex min-h-[44px] items-start gap-3 bg-surface-container px-4 py-3 transition-colors hover:bg-surface-container-highest',
                index === 0 ? 'rounded-t-[24px] rounded-b-[8px]' : 'rounded-[8px]',
                index === steps.length - 1 && 'rounded-t-[8px] rounded-b-[24px]',
              )}
            >
              <span
                aria-hidden="true"
                className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-container text-sm font-bold text-on-primary-container"
              >
                {index + 1}
              </span>
              <span className="min-w-0">
                <span className="block font-semibold text-on-surface">{step.title}</span>
                <span className="mt-0.5 block leading-relaxed text-on-surface-variant">{step.detail}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </Modal>
  );
}

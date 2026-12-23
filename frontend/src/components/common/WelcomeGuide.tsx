import { useState, type ReactNode } from 'react';
import { CircleHelp } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth, type UserInfo } from '@/context/AuthContext';
import { Button } from './Button';
import { Modal } from './Modal';
import { cn } from './utils';

interface GuideStep {
  title: string;
  detail: string;
  path?: string;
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

const TEACHER_EXAM_STEPS: GuideStep[] = [
  { title: '出卷', detail: '按「新增考試」，上傳 Word 或文字檔，或直接貼上整份考卷。系統會讀出題目、選項、答案和配分，請對照原檔檢查。沒有選項的題目可以勾「作文題」，作答框會變大並顯示字數。' },
  { title: '設定時間', detail: '「開放作答時間」和「作答時間」都可以不填。學生按「開始作答」才起算；作答時間用完或考試結束，先到的那個會自動收卷。兩個都不填，就由你按「收卷」。' },
  { title: '發布、個別延長', detail: '發布後學生只看得到考試名稱和時間，按「開始作答」才看得到題目。需要多給時間的學生用「個別延長時間」，考試中也能改，其他學生看不到。' },
  { title: '批改、發還', detail: '選擇題自動計分。問答題和作文到「批改工作區」打分數，作文可以用 AI 分析。改完回到這裡按「全部發還」，學生才看得到成績。' },
  { title: '在電腦教室考', detail: '按「下載考場程式」和「下載考場包」（題目和名單的 .json 檔），在教師電腦打開考場程式、載入考場包，學生只連你的電腦作答。考完把考場程式匯出的答卷用「匯入考場答卷」傳回來。' },
];

const STUDENT_EXAM_STEPS: GuideStep[] = [
  { title: '先看規則', detail: '點進考試會先看到規則和時間。按「開始作答」才開始計時，關掉畫面也不會暫停，準備好再按。' },
  { title: '作答會自動存檔', detail: '斷線或當機時，重新開啟這份考試就能接著寫。' },
  { title: '交卷', detail: '寫完按「交卷」，時間到也會自動交卷。交卷後不能再修改。' },
  { title: '看成績', detail: '老師發還後，到「提交紀錄」看分數和評語。' },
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
      <GuideSteps steps={steps} onPick={finish} />
    </Modal>
  );
}

// 首頁引導的步驟會帶到其他頁；考試教學就在這一頁，沒有 path 只顯示文字
function Row({ step, onPick, className, children }: { step: GuideStep; onPick: () => void; className: string; children: ReactNode }) {
  return step.path ? (
    <Link to={step.path} onClick={onPick} className={className}>
      {children}
    </Link>
  ) : (
    <div className={className}>{children}</div>
  );
}

function GuideSteps({ steps, onPick }: { steps: GuideStep[]; onPick: () => void }) {
  return (
    <ol className="flex flex-col gap-[3px]">
      {steps.map((step, index) => (
        <li key={step.title}>
          <Row
            step={step}
            onPick={onPick}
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
          </Row>
        </li>
      ))}
    </ol>
  );
}

const examKey = (userId: string) => `eet_exam_guide_done:${userId}`;

/** 大型考試頁的「考試怎麼用」按鈕；第一次進來自動打開，但首頁引導還沒看完時先不疊上去。 */
export function ExamGuide() {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const [isOpen, setIsOpen] = useState(
    () => Boolean(userId && localStorage.getItem(storageKey(userId)) && !localStorage.getItem(examKey(userId))),
  );
  const close = () => {
    if (userId) localStorage.setItem(examKey(userId), '1');
    setIsOpen(false);
  };
  const steps = user?.role === 'STUDENT' ? STUDENT_EXAM_STEPS : TEACHER_EXAM_STEPS;

  return (
    <>
      <Button variant="secondary" leftIcon={<CircleHelp className="h-4 w-4" aria-hidden="true" />} onClick={() => setIsOpen(true)}>
        考試怎麼用
      </Button>
      <Modal
        isOpen={isOpen}
        onClose={close}
        title="大型考試怎麼用"
        description="照順序做就好。之後想再看，按「考試怎麼用」。"
        footer={<Button onClick={close}>知道了</Button>}
      >
        <GuideSteps steps={steps} onPick={close} />
      </Modal>
    </>
  );
}

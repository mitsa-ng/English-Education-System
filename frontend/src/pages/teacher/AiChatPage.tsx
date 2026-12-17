import React, { useCallback, useDeferredValue, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  MessageSquarePlus,
  Mic,
  PanelLeftOpen,
  Paperclip,
  Pencil,
  RotateCcw,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { aiChatsApi, aiSettingsApi, assignmentsApi } from '@/api';
import { ApiError } from '@/api/client';
import { Button, Modal, cn, useToast } from '@/components/common';
import { ChatMarkdown, CopyButton } from '@/components/teacher/ChatMarkdown';
import { FormDraftButton } from '@/components/teacher/FormDraftButton';
import { formatDate, getErrorMessage } from '@/components/teacher/teacherUtils';
import type { AiChatMessage, AiChatSummary, AiProviderConfig } from '@/types/api';
import { canSpeak, speak, useDictation } from '@/utils/speech';

const ALLOWED_EXT = ['.docx', '.pptx', '.pdf', '.txt', '.jpg', '.jpeg', '.png'];
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_FILES = 10;
const MAX_TEXT = 20000;
const MAX_FILE_TEXT = 100000;
const LIST_LIMIT = 20;
const TEXT_KEY = 'ai-chat-text';
/** 老師在對話頁選的模型：`供應商 網址|模型`，換了 AI 服務就不再套用。 */
const MODEL_KEY = 'ai-chat-model';
const POLL_MS = 1500;
const SEARCH_DELAY_MS = 300;
/** 新對話還沒有 id，錯誤訊息用這個當 key。 */
const NEW = 'new';

const STARTERS = [
  { label: '備課', prompt: '我要為（年級、程度）的學生備一堂英文課，主題是（主題）。請幫我列出教學目標、課堂流程與時間分配，以及需要準備的教材。' },
  { label: '準備題目', prompt: '請根據（單元或教材內容）出 10 題英文題目，題型是（選擇題、填空題）。請附上答案，整理成可以放進作業的內容。' },
  { label: '審題', prompt: '請幫我檢查下面的題目：有沒有答案不唯一、用字超出學生程度、題意不清楚的地方，並建議怎麼改。\n\n（貼上題目，或附上檔案）' },
  { label: '寫公告', prompt: '請幫我寫一則班級公告，內容是（事項、日期、要準備的東西），語氣（親切、正式）。' },
  { label: '訂定評分標準', prompt: '請為（作業類型，例如 100 字短文）訂一份評分標準，用表格列出評分項目、配分與各等級的描述。' },
  { label: '寫評語', prompt: '請根據下面的作答寫一段給學生的評語，先說做得好的地方，再說一到兩個可以改進的重點。\n\n（貼上作答，不要放學生姓名）' },
];

type Live = { thinking: string; text: string };
const NOT_STARTED: Live = { thinking: '', text: '' };

type Attached = { id: string; name: string; status: 'reading' | 'ready' | 'error'; text?: string; error?: string };

const iconButtonClass =
  'm3-press inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface';
const textActionClass =
  'm3-press inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3 text-xs font-medium text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface';

const serviceOf = (cfg: AiProviderConfig) => `${cfg.provider} ${cfg.baseUrl ?? ''}`;

function providerNotice(cfg: AiProviderConfig | null): { quiet?: string; warn?: string } {
  if (!cfg) return {};
  if (!cfg.isEnabled) return { warn: '還沒有連結 AI 服務，送出的訊息可能得不到回覆。' };
  if (cfg.provider === 'web_subscription') return { warn: '網頁訂閱模式不能用在對話，需要改用 API 連線。' };
  const name = cfg.displayName || cfg.presets?.find((p) => p.provider === cfg.provider)?.label || cfg.provider;
  return { quiet: name };
}

/** 放進這則問題，並拿掉它後面的舊回答。 */
function withQuestion(messages: AiChatMessage[], question: AiChatMessage): AiChatMessage[] {
  const at = messages.findIndex((m) => m.id === question.id);
  return [...(at < 0 ? messages : messages.slice(0, at)), question];
}

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  const rest = { ...record };
  delete rest[key];
  return rest;
}

export function AiChatPage() {
  const { chatId } = useParams<{ chatId: string }>();
  const navigate = useNavigate();
  const toast = useToast();

  const [chats, setChats] = useState<AiChatSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [listError, setListError] = useState('');
  const [search, setSearch] = useState('');
  const searchRef = useRef('');
  const [loadingMore, setLoadingMore] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [deleting, setDeleting] = useState<AiChatSummary | null>(null);
  const [renaming, setRenaming] = useState<AiChatSummary | null>(null);
  const [isSavingChat, setIsSavingChat] = useState(false);

  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [loadError, setLoadError] = useState('');
  const [isLoadingThread, setIsLoadingThread] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [trimmed, setTrimmed] = useState(false);
  // 正在寫的回覆（對話 id → 目前的內容）；可以同時在不同對話等回覆
  const [live, setLive] = useState<Record<string, Live>>({});
  // 剛送出、伺服器還沒建好對話的那一瞬間
  const [starting, setStarting] = useState<{ key: string | null; text: string; fileNames: string[] } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);

  // 按「放進表單」會離開這一頁，還沒送出的文字要留著（只留在這個分頁）
  const [text, setText] = useState(() => sessionStorage.getItem(TEXT_KEY) ?? '');
  useEffect(() => sessionStorage.setItem(TEXT_KEY, text), [text]);
  const [files, setFiles] = useState<Attached[]>([]);
  const [fileNotice, setFileNotice] = useState('');
  const [dragging, setDragging] = useState(false);
  const [provider, setProvider] = useState<AiProviderConfig | null>(null);
  const [models, setModels] = useState<{ id: string; name: string }[]>([]);
  const [model, setModel] = useState('');
  const [speakingId, setSpeakingId] = useState('');
  const dictation = useDictation((spoken) => setText((cur) => cur + spoken), toast.error);
  const [announce, setAnnounce] = useState('');

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const newChatRef = useRef<HTMLAnchorElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const seqRef = useRef(0);
  const hereRef = useRef(chatId ?? null);
  // 這一頁自己在收的串流；別的分頁或重新整理前送出的，改用輪詢看進度
  const ownRef = useRef(new Set<string>());
  // 已經在畫面上的「對話 id:reloadKey」；剛建立的對話換網址時不必再抓一次
  const loadedRef = useRef('');

  useEffect(() => {
    hereRef.current = chatId ?? null;
    const own = ownRef.current;
    return () => {
      // 不再輪詢這則，列表就不能一直寫「正在回覆」
      if (chatId && !own.has(chatId)) setLive((prev) => without(prev, chatId));
      // 換到別則對話或離開這一頁就不再唸
      if (canSpeak) window.speechSynthesis.cancel();
      setSpeakingId('');
    };
  }, [chatId]);

  useEffect(() => {
    if (editing?.id) document.getElementById('chat-edit')?.focus();
  }, [editing?.id]);

  useEffect(() => {
    aiSettingsApi
      .get()
      .then((cfg) => {
        setProvider(cfg);
        const [savedService, savedModel] = (localStorage.getItem(MODEL_KEY) ?? '').split('|');
        if (savedService === serviceOf(cfg) && savedModel) setModel(savedModel);
        if (!cfg.isEnabled || cfg.provider === 'web_subscription') return;
        // 讀不到清單時只是不能換模型，對話照常用設定好的
        aiSettingsApi.listModels().then((res) => setModels(res.models)).catch(() => undefined);
      })
      .catch(() => setProvider(null));
  }, []);

  const chooseModel = (id: string) => {
    setModel(id);
    if (provider) localStorage.setItem(MODEL_KEY, `${serviceOf(provider)}|${id}`);
  };


  const refreshList = useCallback(async (replace = false) => {
    const q = searchRef.current;
    try {
      const res = await aiChatsApi.list({ page: 1, limit: LIST_LIMIT, q: q || undefined });
      if (searchRef.current !== q) return; // 已經在搜尋別的
      const ids = new Set(res.data.map((c) => c.id));
      setChats((prev) => [...res.data, ...(replace ? [] : prev.filter((c) => !ids.has(c.id)))]);
      setTotal(res.pagination.total);
      setListError('');
    } catch (err) {
      setListError(getErrorMessage(err, '讀不到對話紀錄'));
    }
  }, []);

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  const searchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onSearch = (value: string) => {
    setSearch(value);
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      searchRef.current = value.trim();
      void refreshList(true);
    }, SEARCH_DELAY_MS);
  };

  const loadMore = async () => {
    setLoadingMore(true);
    const q = searchRef.current;
    try {
      const res = await aiChatsApi.list({ page: Math.floor(chats.length / LIST_LIMIT) + 1, limit: LIST_LIMIT, q: q || undefined });
      if (searchRef.current !== q) return;
      setChats((prev) => [...prev, ...res.data.filter((c) => !prev.some((p) => p.id === c.id))]);
      setTotal(res.pagination.total);
    } catch (err) {
      toast.error(getErrorMessage(err, '讀不到更多對話'));
    } finally {
      setLoadingMore(false);
    }
  };

  // 把最後一個問題捲到最上面，回覆從下面開始寫，可以從頭讀，畫面不會一直被往下拉
  const [jump, setJump] = useState(0);
  useLayoutEffect(() => {
    const question = [...(threadRef.current?.querySelectorAll<HTMLElement>('[data-role="USER"]') ?? [])].pop();
    if (threadRef.current && question) threadRef.current.scrollTop = question.offsetTop - 16;
  }, [jump]);

  useEffect(() => {
    if (!chatId) {
      loadedRef.current = '';
      setMessages([]);
      setLoadError('');
      setIsLoadingThread(false);
      setTrimmed(false);
      return;
    }
    const key = `${chatId}:${reloadKey}`;
    if (loadedRef.current === key) return;
    const isSwitch = !loadedRef.current.startsWith(`${chatId}:`);
    if (isSwitch) {
      loadedRef.current = '';
      setMessages([]);
      setTrimmed(false);
      setIsLoadingThread(true);
    }
    setLoadError('');
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async (first: boolean) => {
      try {
        const chat = await aiChatsApi.get(chatId);
        if (cancelled) return;
        const { messages: saved, pendingReply } = chat;
        // 重新產生時，舊回答要等新的寫好才會換掉，先不顯示
        setMessages(pendingReply !== null && saved.at(-1)?.role === 'ASSISTANT' ? saved.slice(0, -1) : saved);
        if (first && isSwitch) setJump((n) => n + 1);
        loadedRef.current = key;
        if (ownRef.current.has(chatId)) return;
        setLive((prev) => (pendingReply === null ? without(prev, chatId) : { ...prev, [chatId]: { thinking: '', text: pendingReply } }));
        if (pendingReply !== null) timer = setTimeout(() => void load(false), POLL_MS);
      } catch (err) {
        if (cancelled) return;
        // 已經在看的對話，伺服器重新啟動時等它回來
        const serverDown = err instanceof ApiError && (err.isNetworkError || err.status >= 500);
        if (serverDown && !(first && isSwitch)) timer = setTimeout(() => void load(false), POLL_MS * 2);
        else setLoadError(getErrorMessage(err, '讀不到這則對話'));
      } finally {
        if (!cancelled) setIsLoadingThread(false);
      }
    };
    void load(true);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [chatId, reloadKey]);

  const liveReply = chatId ? live[chatId] : undefined;
  const isStarting = starting !== null && starting.key === (chatId ?? null);
  const waiting = isStarting || liveReply !== undefined;
  const error = errors[chatId ?? NEW];

  const ask = async (question: { text: string; files: Attached[]; replace?: AiChatMessage }) => {
    const { replace } = question;
    let id = chatId ?? null;
    let started = false;
    let stillWriting = false;
    const isHere = () => hereRef.current === id;
    const fileNames = replace ? replace.fileNames : question.files.map((f) => f.name);
    setErrors((prev) => without(prev, id ?? NEW));
    setTrimmed(false);
    const mine = { key: id, text: question.text, fileNames };
    const clearStarting = () => setStarting((cur) => (cur === mine ? null : cur)); // 別則對話可能也剛送出
    setStarting(mine);
    if (replace) setMessages((prev) => prev.slice(0, prev.findIndex((m) => m.id === replace.id)));
    setJump((n) => n + 1);
    setAnnounce('已送出，AI 正在回覆。');
    try {
      const result = await aiChatsApi.sendMessage(
        {
          chatId: id ?? undefined,
          replaceMessageId: replace?.id,
          model: model || undefined,
          text: question.text,
          files: replace ? undefined : question.files.map((f) => ({ name: f.name.slice(0, 200), text: f.text ?? '' })),
        },
        {
          onStart: ({ chatId: createdId, userMessage }) => {
            const stillHere = isHere();
            const isNew = id === null;
            id = createdId;
            started = true;
            ownRef.current.add(createdId);
            clearStarting();
            setLive((prev) => ({ ...prev, [createdId]: NOT_STARTED }));
            if (stillHere) {
              setMessages((prev) => withQuestion(prev, userMessage));
              if (isNew) {
                hereRef.current = createdId;
                loadedRef.current = `${createdId}:${reloadKey}`;
                navigate(`/teacher/chat/${createdId}`, { replace: true });
              }
            }
            void refreshList();
          },
          onUpdate: (update) =>
            setLive((prev) => {
              const now = prev[id!] ?? NOT_STARTED;
              if (update.type === 'restart') return { ...prev, [id!]: NOT_STARTED };
              const field = update.type === 'delta' ? 'text' : 'thinking';
              return { ...prev, [id!]: { ...now, [field]: now[field] + update.text } };
            }),
        },
      );
      const { userMessage, assistantMessage, historyTrimmed } = result;
      if (isHere() && replace && !assistantMessage) {
        // 還沒寫就停止：舊的問答沒有被換掉，改過的問題留在編輯框
        setReloadKey((n) => n + 1);
        if (question.text !== replace.content) setEditing({ id: replace.id, text: question.text });
        setAnnounce('已停止回覆。');
      } else if (isHere()) {
        setMessages((prev) => [...withQuestion(prev, userMessage), ...(assistantMessage ? [assistantMessage] : [])]);
        setTrimmed(historyTrimmed);
        setAnnounce(assistantMessage ? 'AI 已回覆。' : '已停止回覆。');
      } else if (assistantMessage) {
        setAnnounce('另一則對話的 AI 回覆已完成。');
      }
    } catch (err) {
      const message = getErrorMessage(err, '送出失敗，請稍後再試');
      const here = isHere();
      // 對話在等回覆時被老師刪掉了
      if (err instanceof ApiError && err.code === 'AI_CHAT_NOT_FOUND' && !here) return;
      if (!started && !replace) {
        // 伺服器沒有收到，放回輸入框；老師已經在寫下一則就接在前面
        setText((cur) => (cur ? `${question.text}\n\n${cur}` : question.text));
        setFiles((cur) => [...question.files, ...cur]);
      }
      // 寫到一半斷線時伺服器會繼續寫完，重新讀取就會接著顯示
      stillWriting = started && err instanceof ApiError && err.isNetworkError;
      if (!stillWriting) {
        const key = id ?? NEW;
        setErrors((prev) => ({ ...prev, [key]: message }));
        setAnnounce(`沒有得到回覆：${message}`);
        if (!here) toast.error(`另一則對話沒有得到回覆：${message}`);
      }
      if (here && (started || replace)) setReloadKey((n) => n + 1);
      // 改過的問題沒有存到，留在編輯框裡
      if (here && replace && question.text !== replace.content) setEditing({ id: replace.id, text: question.text });
    } finally {
      const key = id;
      clearStarting();
      if (key) {
        ownRef.current.delete(key);
        // 斷線時留著已經寫的，重新讀取成功後會接著更新
        if (!stillWriting) setLive((prev) => without(prev, key));
      }
      void refreshList();
    }
  };

  const addFiles = (list: FileList | File[]) => {
    const incoming = Array.from(list);
    const room = MAX_FILES - files.length;
    if (incoming.length > room) setFileNotice(`一則訊息最多 ${MAX_FILES} 個檔案，多出的 ${incoming.length - Math.max(room, 0)} 個沒有加入。`);
    else setFileNotice('');
    for (const file of incoming.slice(0, Math.max(room, 0))) {
      const id = String((seqRef.current += 1)); // crypto.randomUUID 在 http 的自架站不能用
      const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
      const patch = (p: Partial<Attached>) => setFiles((prev) => prev.map((f) => (f.id === id ? { ...f, ...p } : f)));
      const bad = !ALLOWED_EXT.includes(ext)
        ? '不支援這種檔案，請用 Word、PowerPoint、PDF、純文字或圖片'
        : file.size > MAX_FILE_BYTES
          ? '檔案超過 20 MB'
          : '';
      setFiles((prev) => [...prev, { id, name: file.name, status: bad ? 'error' : 'reading', error: bad || undefined }]);
      if (bad) continue;
      assignmentsApi
        .extractQuestions(file)
        .then(({ text: t }) => {
          if (!t.trim()) patch({ status: 'error', error: '讀不到文字，掃描的圖片請換成文字檔' });
          else if (t.length > MAX_FILE_TEXT) patch({ status: 'error', error: '內容超過 10 萬字，請拆成幾個檔案' });
          else patch({ status: 'ready', text: t });
        })
        .catch((err) => patch({ status: 'error', error: getErrorMessage(err, '讀取失敗') }));
    }
  };

  const trimmedText = text.trim();
  const blockReason = files.some((f) => f.status === 'reading')
    ? '檔案讀取中，讀完才能送出。'
    : files.some((f) => f.status === 'error')
      ? '有檔案讀取失敗，請先移除。'
      : text.length > MAX_TEXT
        ? `訊息超過 ${MAX_TEXT} 字，請縮短。`
        : files.length > MAX_FILES
          ? `一則訊息最多 ${MAX_FILES} 個檔案，請移除幾個。`
          : files.length > 0 && !trimmedText
            ? '附了檔案時要寫幾句話，說明想請 AI 做什麼。'
            : '';
  const canSend = trimmedText.length > 0 && !blockReason && !waiting;

  const send = () => {
    if (!canSend) return;
    setText('');
    setFiles([]);
    setFileNotice('');
    void ask({ text: trimmedText, files });
  };

  const stop = () => {
    if (chatId) aiChatsApi.stop(chatId).catch((err) => toast.error(getErrorMessage(err, '停止失敗，請再按一次')));
  };

  /** Enter 送出，Shift+Enter 換行。 */
  const submitOnEnter = (submit: () => void) => (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey) return;
    // 注音輸入選字時按 Enter 是確認文字，不是送出；Safari 的 isComposing 可能已經是 false，所以再看 keyCode 229
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    submit();
  };

  const onPaste = (e: React.ClipboardEvent) => {
    // 從 Word 複製文字時剪貼簿也會帶一張圖，有文字就照常貼文字
    if (e.clipboardData.files.length === 0 || e.clipboardData.getData('text/plain')) return;
    e.preventDefault();
    addFiles(e.clipboardData.files);
  };

  const switchVersion = async (question: AiChatMessage, version: number) => {
    if (!chatId) return;
    try {
      const { userMessage, assistantMessage } = await aiChatsApi.selectVersion(chatId, question.id, version);
      setMessages((prev) => prev.map((m) => [userMessage, assistantMessage].find((n) => n?.id === m.id) ?? m));
    } catch (err) {
      toast.error(getErrorMessage(err, '切換版本失敗'));
    }
  };

  const toggleSpeak = (m: AiChatMessage) => {
    if (speakingId === m.id) {
      window.speechSynthesis.cancel();
      setSpeakingId('');
      return;
    }
    speak(m.content, () => setSpeakingId((cur) => (cur === m.id ? '' : cur)));
    setSpeakingId(m.id);
  };

  const startStarter = (prompt: string) => {
    // 已經打的字接在前面，只有另一個範本才換掉
    setText((cur) => (cur.trim() && !STARTERS.some((s) => s.prompt === cur) ? `${cur}\n\n${prompt}` : prompt));
    textareaRef.current?.focus();
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setIsSavingChat(true);
    try {
      await aiChatsApi.delete(deleting.id);
      setChats((prev) => prev.filter((c) => c.id !== deleting.id));
      setTotal((t) => Math.max(0, t - 1));
      if (deleting.id === chatId) navigate('/teacher/chat');
      setDeleting(null);
      toast.success('對話已刪除');
      // 被刪的那一列已不存在，Modal 無處還原焦點，所以移到「新對話」
      requestAnimationFrame(() => newChatRef.current?.focus());
    } catch (err) {
      toast.error(getErrorMessage(err, '刪除對話失敗'));
    } finally {
      setIsSavingChat(false);
    }
  };

  const confirmRename = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = renaming?.title.trim();
    if (!renaming || !title) return;
    setIsSavingChat(true);
    try {
      await aiChatsApi.rename(renaming.id, title);
      setChats((prev) => prev.map((c) => (c.id === renaming.id ? { ...c, title } : c)));
      setRenaming(null);
    } catch (err) {
      toast.error(getErrorMessage(err, '改名失敗'));
    } finally {
      setIsSavingChat(false);
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  };

  const notice = providerNotice(provider);
  const isEmpty = !chatId && !isStarting && messages.length === 0;

  const shown: AiChatMessage[] = isStarting
    ? [...messages, { id: 'starting', role: 'USER', content: starting.text, fileNames: starting.fileNames, version: 0, versionCount: 1, createdAt: '' }]
    : messages;
  const lastQuestionAt = shown.map((m) => m.role).lastIndexOf('USER');
  const lastQuestion = shown[lastQuestionAt];
  const unanswered = !waiting && !isLoadingThread && shown.at(-1)?.role === 'USER';
  const askAgain = (newText = lastQuestion.content) => {
    setEditing(null);
    void ask({ text: newText.trim(), files: [], replace: lastQuestion });
  };

  // 回覆超出畫面時，出現「跳到最新內容」
  const [endVisible, setEndVisible] = useState(true);
  useEffect(() => {
    if (!endRef.current) return;
    const observer = new IntersectionObserver(([entry]) => setEndVisible(entry.isIntersecting), { root: threadRef.current });
    observer.observe(endRef.current);
    return () => observer.disconnect();
  }, [isEmpty]);

  const renderMessage = (m: AiChatMessage, _: number, turn: AiChatMessage[]) =>
    m.role === 'ASSISTANT' ? (
      <div key={m.id} className="text-on-surface">
        <ChatMarkdown>{m.content}</ChatMarkdown>
        <div className="-ml-3 mt-1 flex flex-wrap items-center">
          <CopyButton text={m.content} label="複製這則回覆" />
          {m === shown.at(-1) && !waiting && (
            <button type="button" onClick={() => askAgain()} className={textActionClass}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              重新產生
            </button>
          )}
          {canSpeak && (
            <button type="button" onClick={() => toggleSpeak(m)} className={textActionClass}>
              {speakingId === m.id ? <Square className="h-4 w-4" aria-hidden="true" /> : <Volume2 className="h-4 w-4" aria-hidden="true" />}
              {speakingId === m.id ? '停止朗讀' : '朗讀'}
            </button>
          )}
          <VersionSwitch question={turn[turn.indexOf(m) - 1]} disabled={waiting} onSwitch={switchVersion} />
          {/* 有程式碼區塊時，每一塊都有自己的按鈕 */}
          {!m.content.includes('```') && <FormDraftButton text={m.content} label="這則回覆" />}
        </div>
      </div>
    ) : editing?.id === m.id ? (
      <form
        key={m.id}
        data-role="USER"
        onSubmit={(e) => {
          e.preventDefault();
          if (editing.text.trim()) askAgain(editing.text);
        }}
        className="rounded-3xl bg-surface-container-high p-3"
      >
        <label htmlFor="chat-edit" className="sr-only">修改問題</label>
        <textarea
          id="chat-edit"
          rows={2}
          maxLength={MAX_TEXT}
          value={editing.text}
          onChange={(e) => setEditing({ id: m.id, text: e.target.value })}
          onKeyDown={submitOnEnter(() => editing.text.trim() && askAgain(editing.text))}
          className="max-h-[12lh] w-full resize-none rounded-2xl bg-transparent px-2 py-1 text-[15px] leading-7 text-on-surface [field-sizing:content]"
        />
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setEditing(null)}>取消</Button>
          <Button type="submit" disabled={!editing.text.trim()}>重新送出</Button>
        </div>
      </form>
    ) : (
      <div key={m.id} data-role="USER" className="flex flex-col items-end">
        <div className="max-w-[85%] rounded-3xl bg-surface-container-high px-5 py-2.5 text-[15px] leading-7 text-on-surface">
          <p className="whitespace-pre-wrap break-words">{m.content}</p>
          {m.fileNames.length > 0 && (
            <ul className="mt-1 text-xs text-on-surface-variant">
              {m.fileNames.map((n, i) => (
                <li key={i} className="truncate">附件：{n}</li>
              ))}
            </ul>
          )}
        </div>
        {m === lastQuestion && !waiting && (
          <button type="button" onClick={() => setEditing({ id: m.id, text: m.content })} className={textActionClass}>
            <Pencil className="h-4 w-4" aria-hidden="true" />
            修改問題
          </button>
        )}
      </div>
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-3 px-2 py-1 md:px-5 md:py-2">
        <button
          type="button"
          onClick={() => setListOpen((o) => !o)}
          aria-expanded={listOpen}
          aria-controls="chat-list"
          aria-label="對話紀錄"
          className={cn(iconButtonClass, 'md:hidden')}
        >
          <PanelLeftOpen className="h-5 w-5" aria-hidden="true" />
        </button>
        <h1 className="text-base font-semibold text-on-surface">AI 助教</h1>
        {notice.quiet && (
          <p className="min-w-0 truncate text-xs text-on-surface-variant">
            {notice.quiet}，
            <Link to="/teacher/ai-settings" className="text-primary underline underline-offset-2">AI 服務設定</Link>
          </p>
        )}
        {notice.quiet && provider?.model && (
          <select
            aria-label="AI 助教使用的模型"
            title="只影響 AI 助教，批改作業仍用「AI 服務設定」的模型"
            value={model}
            onChange={(e) => chooseModel(e.target.value)}
            className="min-h-[44px] max-w-full rounded-full border border-outline-variant bg-surface-container-low px-3 text-sm text-on-surface md:ml-auto md:max-w-xs"
          >
            <option value="">{provider.model}（預設）</option>
            {/* 清單還沒讀到，或選過的模型已經下架，也要看得到目前用哪一個 */}
            {model && !models.some((m) => m.id === model) && <option value={model}>{model}</option>}
            {models.filter((m) => m.id !== provider.model).map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
        )}
        {notice.warn && (
          <p className="text-sm text-on-surface">
            {notice.warn}
            <Link to="/teacher/ai-settings" className="ml-1 text-primary underline underline-offset-2">前往 AI 服務設定</Link>
          </p>
        )}
      </div>

      <div className="flex min-h-0 flex-1">
        <nav
          id="chat-list"
          aria-label="對話紀錄"
          className={cn(
            'min-h-0 w-full shrink-0 flex-col gap-2 overflow-y-auto overscroll-contain px-3 pb-3 md:w-64',
            listOpen ? 'flex' : 'hidden md:flex',
          )}
        >
          <Link
            ref={newChatRef}
            to="/teacher/chat"
            onClick={() => {
              setListOpen(false);
              requestAnimationFrame(() => textareaRef.current?.focus());
            }}
            className="m3-press inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full bg-secondary-container px-4 text-sm font-medium text-on-secondary-container"
          >
            <MessageSquarePlus className="h-5 w-5" aria-hidden="true" />
            新對話
          </Link>
          <input
            type="search"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            maxLength={100}
            aria-label="搜尋對話"
            placeholder="搜尋對話"
            className="min-h-[44px] w-full shrink-0 rounded-full border border-outline-variant bg-surface-container-low px-4 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          {listError && <p role="alert" className="text-sm text-error">{listError}</p>}
          {!listError && chats.length === 0 && <p className="px-2 text-sm text-on-surface-variant">{search.trim() ? '沒有符合的對話。' : '還沒有對話。'}</p>}
          <ul className="flex flex-col gap-0.5">
            {chats.map((c) => (
              <li
                key={c.id}
                className={cn(
                  'group flex items-center rounded-xl hover:bg-surface-container-high',
                  c.id === chatId && 'bg-surface-container-high',
                )}
              >
                <Link
                  to={`/teacher/chat/${c.id}`}
                  aria-current={c.id === chatId ? 'page' : undefined}
                  onClick={() => setListOpen(false)}
                  className="min-h-[44px] min-w-0 flex-1 rounded-xl px-3 py-1.5"
                >
                  <span className={cn('block truncate text-sm', c.id === chatId && 'font-semibold')}>{c.title}</span>
                  <span className="block text-xs text-on-surface-variant">
                    {live[c.id] !== undefined ? '正在回覆' : formatDate(c.updatedAt)}
                  </span>
                </Link>
                {/* 有滑鼠時移到那一列才出現；觸控裝置一直顯示 */}
                <div className="flex shrink-0 [@media(hover:hover)]:w-0 [@media(hover:hover)]:overflow-hidden [@media(hover:hover)]:group-focus-within:w-auto [@media(hover:hover)]:group-hover:w-auto">
                  <button type="button" onClick={() => setRenaming(c)} aria-label={`重新命名「${c.title}」`} className={iconButtonClass}>
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button type="button" onClick={() => setDeleting(c)} aria-label={`刪除對話「${c.title}」`} className={cn(iconButtonClass, 'hover:text-error')}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {chats.length < total && (
            <Button variant="outline" size="sm" isLoading={loadingMore} loadingText="載入中" onClick={() => void loadMore()}>
              載入更多
            </Button>
          )}
        </nav>

        <section
          aria-label="對話內容"
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
          }}
          onDrop={onDrop}
          className={cn('relative min-h-0 min-w-0 flex-1 flex-col', listOpen ? 'hidden md:flex' : 'flex')}
        >
          {isEmpty ? (
            <div className="flex min-h-0 flex-1 flex-col justify-end overflow-y-auto px-4 pb-4 md:justify-center">
              <div className="mx-auto w-full max-w-3xl">
                <h2 className="text-2xl font-semibold text-on-surface">今天要準備什麼？</h2>
                <p className="mt-2 text-sm leading-6 text-on-surface-variant">
                  可以直接附上教材或題目檔案。AI 寫好的作業、公告、教材、評語可以放進表單，檢查後由你發布。
                </p>
                <ul className="mt-4 flex flex-wrap gap-2">
                  {STARTERS.map((s) => (
                    <li key={s.label}>
                      <Button variant="outline" onClick={() => startStarter(s.prompt)}>{s.label}</Button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            // container-type：讓最後一輪問答至少和這個區域一樣高，問題才捲得到最上面
            <div ref={threadRef} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain [container-type:size]">
              <div className="mx-auto max-w-3xl space-y-6 px-4 py-4">
                {isLoadingThread && <p className="text-sm text-on-surface-variant">載入對話中</p>}
                {loadError && (
                  <p role="alert" className="text-sm text-error">
                    {loadError}。<Link to="/teacher/chat" className="text-primary underline">開新對話</Link>
                  </p>
                )}
                {shown.slice(0, Math.max(lastQuestionAt, 0)).map(renderMessage)}
                <div className="min-h-[calc(100cqh-2rem)]">
                  <div className="space-y-6">
                    {shown.slice(Math.max(lastQuestionAt, 0)).map(renderMessage)}
                    {waiting && <LiveReply key={chatId} reply={liveReply ?? NOT_STARTED} />}
                    {trimmed && !waiting && (
                      <p className="rounded-xl bg-surface-container-high px-3.5 py-2.5 text-sm text-on-surface-variant">
                        這次最早的幾則訊息沒有送給 AI。如果需要它們，請開新對話，或重新上傳檔案。
                      </p>
                    )}
                    {!waiting && (error || unanswered) && (
                      <div className="flex flex-wrap items-center gap-3">
                        <p role={error ? 'alert' : undefined} className={cn('text-sm', error ? 'text-error' : 'text-on-surface-variant')}>
                          {error ?? '這個問題還沒有得到回答。'}
                        </p>
                        {unanswered && (
                          <Button variant="outline" onClick={() => askAgain()} leftIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}>
                            再試一次
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                  <div ref={endRef} className="h-px" />
                </div>
              </div>
            </div>
          )}

          <div className="relative mx-auto w-full max-w-3xl px-3 pb-2 md:px-4 md:pb-3">
            {!isEmpty && !endVisible && (
              <button
                type="button"
                onClick={() => endRef.current?.scrollIntoView({ block: 'end' })}
                aria-label="跳到最新內容"
                className="m3-press absolute -top-14 left-1/2 inline-flex min-h-[44px] min-w-[44px] -translate-x-1/2 items-center justify-center rounded-full border border-outline-variant bg-surface text-on-surface shadow-md hover:bg-surface-container-high"
              >
                <ArrowDown className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
            {isEmpty && error && <p role="alert" className="mb-2 text-sm text-error">{error}</p>}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send();
              }}
              className={cn(
                'rounded-[28px] border border-outline-variant bg-surface-container-low p-2 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20',
                dragging && 'border-primary ring-2 ring-primary/30',
              )}
            >
              {files.length > 0 && (
                <ul className="mb-1 flex flex-wrap gap-2">
                  {files.map((f) => (
                    <li key={f.id} className="flex min-h-[44px] max-w-full items-center gap-1 rounded-full border border-outline-variant bg-surface pl-3 text-sm">
                      <span className="min-w-0 truncate">{f.name}</span>
                      <span className={cn('shrink-0 text-xs', f.status === 'error' ? 'text-error' : 'text-on-surface-variant')}>
                        {f.status === 'reading' ? '讀取中' : f.status === 'ready' ? '已讀取' : f.error}
                      </span>
                      <button
                        type="button"
                        onClick={() => setFiles((prev) => prev.filter((x) => x.id !== f.id))}
                        aria-label={`移除 ${f.name}`}
                        className={iconButtonClass}
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <label htmlFor="chat-input" className="sr-only">給 AI 助教的訊息</label>
              <textarea
                id="chat-input"
                ref={textareaRef}
                rows={1}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={submitOnEnter(send)}
                onPaste={onPaste}
                placeholder={dragging ? '放開滑鼠，加入檔案' : '問 AI 助教'}
                aria-describedby="chat-hint"
                className="block max-h-[10lh] min-h-[44px] w-full resize-none bg-transparent px-3 py-2 text-[15px] leading-7 text-on-surface placeholder:text-on-surface-variant focus:outline-none [field-sizing:content]"
              />
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ALLOWED_EXT.join(',')}
                  className="sr-only"
                  tabIndex={-1}
                  aria-label="選擇要附上的檔案"
                  onChange={(e) => {
                    if (e.target.files) addFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="附加檔案"
                  title={`Word、PowerPoint、PDF、純文字或圖片，每個 20 MB 以內，最多 ${MAX_FILES} 個`}
                  className={iconButtonClass}
                >
                  <Paperclip className="h-5 w-5" aria-hidden="true" />
                </button>
                {dictation.supported && (
                  <button
                    type="button"
                    onClick={dictation.toggle}
                    aria-pressed={dictation.listening}
                    aria-label="語音輸入"
                    title="說話轉成文字，聲音由你的瀏覽器處理"
                    className={cn(iconButtonClass, dictation.listening && 'bg-error-container text-on-error-container hover:bg-error-container hover:text-on-error-container')}
                  >
                    <Mic className="h-5 w-5" aria-hidden="true" />
                  </button>
                )}
                <p className="min-w-0 flex-1 text-xs text-on-surface-variant">{dictation.listening ? '正在聽，說完再按一次麥克風。' : fileNotice || blockReason}</p>
                {waiting ? (
                  <Button onClick={stop} disabled={isStarting} aria-label="停止回覆" className="min-w-[44px] px-0">
                    <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                  </Button>
                ) : (
                  <Button type="submit" disabled={!canSend} aria-label="送出" className="min-w-[44px] px-0">
                    <ArrowUp className="h-5 w-5" aria-hidden="true" />
                  </Button>
                )}
              </div>
            </form>
            <p id="chat-hint" className="mt-1.5 text-center text-xs text-on-surface-variant">
              AI 可能出錯，使用前請檢查。內容會送到你連結的 AI 服務，請不要放學生個資。
            </p>
          </div>
        </section>
      </div>

      <div role="status" aria-live="polite" className="sr-only">{announce}</div>

      <Modal
        isOpen={Boolean(renaming)}
        onClose={() => !isSavingChat && setRenaming(null)}
        title="重新命名對話"
        size="sm"
      >
        <form onSubmit={(e) => void confirmRename(e)}>
          <label htmlFor="chat-title" className="mb-1.5 block text-sm font-medium text-on-surface-variant">名稱</label>
          <input
            id="chat-title"
            required
            maxLength={100}
            value={renaming?.title ?? ''}
            onChange={(e) => setRenaming((c) => c && { ...c, title: e.target.value })}
            className="min-h-[44px] w-full rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          <div className="mt-4 flex justify-end gap-3">
            <Button variant="outline" disabled={isSavingChat} onClick={() => setRenaming(null)}>取消</Button>
            <Button type="submit" isLoading={isSavingChat} loadingText="儲存中">儲存</Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(deleting)}
        onClose={() => !isSavingChat && setDeleting(null)}
        title="刪除對話"
        size="sm"
        footer={
          <>
            <Button variant="outline" disabled={isSavingChat} onClick={() => setDeleting(null)}>取消</Button>
            <Button variant="danger" isLoading={isSavingChat} loadingText="刪除中" onClick={() => void confirmDelete()}>刪除對話</Button>
          </>
        }
      >
        <p>「{deleting?.title}」和裡面所有的訊息會一起刪除，無法復原。</p>
      </Modal>
    </div>
  );
}

/** 重新產生或修改過的問答，切換看哪一版。 */
function VersionSwitch({
  question,
  disabled,
  onSwitch,
}: {
  question?: AiChatMessage;
  disabled: boolean;
  onSwitch: (question: AiChatMessage, version: number) => Promise<void>;
}) {
  if (!question || question.versionCount < 2) return null;
  const { version, versionCount } = question;
  return (
    <div role="group" aria-label="回答的版本" className="flex items-center text-xs text-on-surface-variant">
      <button
        type="button"
        disabled={disabled || version === 0}
        onClick={() => void onSwitch(question, version - 1)}
        aria-label="上一個版本"
        className={cn(iconButtonClass, 'disabled:opacity-45')}
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </button>
      <span>{version + 1} / {versionCount}</span>
      <button
        type="button"
        disabled={disabled || version === versionCount - 1}
        onClick={() => void onSwitch(question, version + 1)}
        aria-label="下一個版本"
        className={cn(iconButtonClass, 'disabled:opacity-45')}
      >
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/** 正在寫的回覆。延後重算 Markdown，長回覆一直進來時打字和捲動才不會卡。 */
function LiveReply({ reply }: { reply: Live }) {
  const { thinking, text } = useDeferredValue(reply);
  const [seconds, setSeconds] = useState(0);
  const isThinking = !text;
  useEffect(() => {
    if (!isThinking) return;
    const timer = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [isThinking]);

  const label = isThinking ? `正在思考${seconds >= 3 ? `（${seconds} 秒）` : '…'}` : `思考了 ${seconds} 秒`;
  return (
    <div className="space-y-3">
      {thinking ? (
        <details className="text-sm text-on-surface-variant">
          <summary className="inline-flex min-h-[44px] cursor-pointer items-center">{label}</summary>
          <p className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words border-l border-outline-variant pl-4 leading-6">{thinking}</p>
        </details>
      ) : (
        isThinking && <p className="text-[15px] leading-7 text-on-surface-variant">{label}</p>
      )}
      {text && <ChatMarkdown writing>{text}</ChatMarkdown>}
    </div>
  );
}

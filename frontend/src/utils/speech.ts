import { useEffect, useRef, useState } from 'react';

interface Recognition {
  lang: string;
  continuous: boolean;
  onresult: (e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onerror: (e: { error: string }) => void;
  onend: () => void;
  start: () => void;
  abort: () => void;
  stop: () => void;
}
type RecognitionWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

/** 語音輸入。瀏覽器不支援，或不是 https／localhost（不給用麥克風）時 supported 是 false。 */
export function useDictation(onText: (text: string) => void, onError: (message: string) => void) {
  const [listening, setListening] = useState(false);
  const active = useRef<Recognition | null>(null);
  const w = window as RecognitionWindow;
  const Engine = window.isSecureContext ? (w.SpeechRecognition ?? w.webkitSpeechRecognition) : undefined;

  useEffect(() => () => active.current?.abort(), []);

  const toggle = () => {
    if (active.current) {
      active.current.stop();
      return;
    }
    if (!Engine) return;
    const recognition = new Engine();
    recognition.lang = 'zh-TW';
    recognition.continuous = true;
    recognition.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i += 1) onText(e.results[i][0].transcript);
    };
    recognition.onerror = ({ error }) => {
      if (error === 'not-allowed' || error === 'service-not-allowed') onError('沒有麥克風權限，請在瀏覽器的網站設定允許使用麥克風。');
      else if (error !== 'aborted' && error !== 'no-speech') onError('語音輸入沒有成功，請再試一次，或改用打字。');
    };
    recognition.onend = () => {
      active.current = null;
      setListening(false);
    };
    active.current = recognition;
    recognition.start();
    setListening(true);
  };

  return { supported: Boolean(Engine), listening, toggle };
}

/** 拆成中文和英文的段落，各用自己的發音；不唸 Markdown 符號。 */
export function speechParts(markdown: string): { text: string; lang: 'en-US' | 'zh-TW' }[] {
  return (markdown.replace(/[*_`#>|~]+/g, ' ').match(/[A-Za-z][^\u3000-\u9fff\uff00-\uffef\n]*|[^A-Za-z\n]+/g) ?? [])
    .map((text) => ({ text: text.trim(), lang: /^[A-Za-z]/.test(text) ? ('en-US' as const) : ('zh-TW' as const) }))
    .filter(({ text }) => /[\p{L}\p{N}]/u.test(text));
}

export const canSpeak = 'speechSynthesis' in window;

/** 唸出來；唸完或被停掉時呼叫 onEnd。 */
export function speak(markdown: string, onEnd: () => void): void {
  window.speechSynthesis.cancel();
  const parts = speechParts(markdown);
  if (parts.length === 0) return onEnd();
  parts.forEach(({ text, lang }, i) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    if (i === parts.length - 1) utterance.onend = onEnd;
    utterance.onerror = onEnd;
    window.speechSynthesis.speak(utterance);
  });
}

'use client';
import { Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Sheet, TextArea } from '@/ui';
import { useI18n } from './LanguageProvider';

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onerror: (e: { error: string }) => void;
  onend: () => void;
};
type RecognitionConstructor = new () => Recognition;
function speech() {
  const browser = window as Window & {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return browser.SpeechRecognition || browser.webkitSpeechRecognition;
}
export function VoiceEntry({ onText, disabled }: { onText: (value: string) => void; disabled: boolean }) {
  const { t, locale } = useI18n();
  const [open, show] = useState(false),
    [listening, listen] = useState(false),
    [draft, setDraft] = useState(''),
    [error, fail] = useState('');
  const current = useRef<Recognition | null>(null);
  useEffect(
    () => () => {
      const r = current.current;
      current.current = null;
      r?.abort();
    },
    [],
  );
  function close() {
    const r = current.current;
    current.current = null;
    r?.abort();
    listen(false);
    show(false);
    fail('');
  }
  function start() {
    const Voice = speech();
    if (!Voice) return;
    fail('');
    try {
      const r = new Voice();
      current.current = r;
      r.lang = locale === 'en' ? 'en-US' : 'zh-CN';
      r.interimResults = true;
      r.continuous = false;
      r.onresult = e => {
        if (current.current === r) setDraft(Array.from(e.results, item => item[0].transcript).join(''));
      };
      r.onerror = e => {
        if (current.current !== r) return;
        fail(e.error === 'not-allowed' ? '麦克风权限未开启' : '没有识别成功，请重试或直接输入');
      };
      r.onend = () => {
        if (current.current === r) {
          listen(false);
          current.current = null;
        }
      };
      r.start();
      listen(true);
    } catch {
      listen(false);
      fail('无法启动语音识别');
    }
  }
  return (
    <>
      <Button variant="ghost" size="sm" disabled={disabled} onClick={() => show(true)}>
        <Mic size={17} />
        {t('语音记账')}
      </Button>
      {open && (
        <Sheet
          open
          title={t('语音记账')}
          onClose={close}
          footer={
            <Button
              variant="primary"
              disabled={!draft.trim() || listening || disabled}
              onClick={() => {
                onText(draft.trim());
                setDraft('');
                close();
              }}
            >
              {t('填入记账栏')}
            </Button>
          }
        >
          {speech() ? (
            <>
              <p>{t('浏览器可能将音频发给语音识别服务。文字填入后仍需你确认。')}</p>
              <Button onClick={() => (listening ? current.current?.stop() : start())}>
                {listening ? <Square size={16} /> : <Mic size={16} />}
                {t(listening ? '停止听写' : '开始听写')}
              </Button>
            </>
          ) : (
            <p role="status">{t('该浏览器不支持语音识别，可用系统键盘听写。')}</p>
          )}
          {error && <p role="alert">{t(error)}</p>}
          <TextArea
            aria-label={t('听写文字')}
            value={draft}
            readOnly={listening}
            rows={4}
            onChange={e => setDraft(e.target.value)}
          />
        </Sheet>
      )}
    </>
  );
}

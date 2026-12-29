'use client';
import { BearScene } from '@/ui/BearScene';
import { Sparkles, Upload } from 'lucide-react';
import { Button, TextArea } from '@/ui';
import { ProfileLocation } from './ProfileLocation';
import { VoiceEntry } from './VoiceEntry';
import type { ProfileContext } from '@/lib/personal-profile';
import { useI18n } from './LanguageProvider';
import entryStyles from './WorkspaceEntry.module.css';

type Image = { name: string; data: string };
type Props = {
  count: number;
  text: string;
  images: Image[];
  busy: boolean;
  intakeOpen: boolean;
  aiRunning: boolean;
  aiCharacters: number;
  aiProgress: string;
  history: boolean;
  profileContext?: ProfileContext;
  setText: (v: string) => void;
  setHistory: (v: boolean) => void;
  setImages: (change: (items: Image[]) => Image[]) => void;
  setProfileContext: (v: ProfileContext | undefined) => void;
  setIntakeOpen: (v: boolean) => void;
  loadImages: (files: FileList | null) => Promise<void>;
  requestAI: () => Promise<void>;
  onChat: () => void;
  onImport: () => void;
  onBackground: () => void;
};
export function EntryCapture({
  count,
  text,
  images,
  busy,
  intakeOpen,
  aiRunning,
  aiCharacters,
  aiProgress,
  history,
  profileContext,
  setText,
  setHistory,
  setImages,
  setProfileContext,
  setIntakeOpen,
  loadImages,
  requestAI,
  onChat,
  onImport,
  onBackground,
}: Props) {
  const { t: tr } = useI18n();
  return count > 0 && !intakeOpen && !aiRunning ? (
    <div className={entryStyles.compactBar}>
      <div className={entryStyles.compactSummary}>
        <Sparkles size={18} />
        <div>
          <strong>{tr('已生成 {0} 笔待核对草稿', [count])}</strong>
          <small>
            {text.trim()
              ? text.trim().slice(0, 36)
              : images.length
                ? tr('含 {0} 张待识别图片', [images.length])
                : tr('下方列表可逐笔核对或一键入账')}
          </small>
        </div>
      </div>
      <div className={entryStyles.row}>
        <Button variant="secondary" size="sm" onClick={() => setIntakeOpen(true)}>
          {tr('继续识别 / 添加图片')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => onChat()}>
          {tr('智能对话')}
        </Button>
      </div>
    </div>
  ) : (
    <>
      <div className={entryStyles.heading}>
        <h2>
          <Sparkles size={20} />
          {tr('快速账单识别')}
        </h2>
        <div className={entryStyles.row}>
          {count > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setIntakeOpen(false)}>
              {tr('收起识别区')}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => onChat()}>
            {tr('打开智能对话 →')}
          </Button>
        </div>
      </div>
      <div className={entryStyles.capture}>
        <TextArea
          rows={2}
          onPaste={e => {
            if (e.clipboardData.files.length) {
              e.preventDefault();
              const files = e.clipboardData.files;
              void loadImages(files);
            }
          }}
          aria-label={tr('用一句话记账')}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (!busy && (text.trim() || images.length)) void requestAI();
            }
          }}
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={tr('例如：今天用微信在盒马买菜86.5元，支付宝买咖啡18元')}
        />
        <div className={entryStyles.row}>
          <label className={entryStyles.upload}>
            <Upload size={18} />
            {tr('添加订单 / 流水图片')}
            <input
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp"
              disabled={busy}
              onChange={e => {
                const files = e.target.files;
                loadImages(files);
                e.target.value = '';
              }}
            />
          </label>
          <Button variant="secondary" onClick={onImport}>
            {tr('微信／支付宝账单')}
          </Button>
        </div>
      </div>
      <div className={entryStyles.row}>
        <VoiceEntry disabled={busy} onText={v => setText([text, v].filter(Boolean).join('\n'))} />
      </div>
      <div className={entryStyles.images}>
        {images.map((img, i) => (
          <figure key={i}>
            <img
              loading="lazy"
              src={img.data.startsWith('/api/receipts/') ? img.data + '?preview=1' : img.data}
              alt={tr('待识别图片{0}', [i + 1])}
            />
            <figcaption>
              {tr('图片')}
              {i + 1} · {img.name}
            </figcaption>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => setImages(a => a.filter((_, j) => i !== j))}
            >
              {tr('移除')}
            </Button>
          </figure>
        ))}
      </div>
      <div className={entryStyles.row}>
        <label className={entryStyles.check}>
          <input type="checkbox" checked={history} onChange={e => setHistory(e.target.checked)} />
          {tr('使用我的记账偏好')}
        </label>
        {history && <ProfileLocation value={profileContext} onChange={setProfileContext} disabled={busy} />}
      </div>
      {aiRunning && (
        <div className={entryStyles.progress} role="status">
          <div className={entryStyles.row}>
            <BearScene scene="recognition" />
            <strong>{tr('正在处理')}</strong>
            <span className={entryStyles.muted}>
              {aiCharacters ? tr('已接收 {0} 字符', [aiCharacters]) : tr('等待模型响应')}
            </span>
          </div>
          <p>{tr(aiProgress)}</p>
          <Button variant="secondary" onClick={() => onBackground()}>
            {tr('转到后台继续')}
          </Button>
        </div>
      )}
      <Button
        className={entryStyles.captureSubmit}
        variant="primary"
        disabled={busy || (!text.trim() && !images.length)}
        onClick={() => requestAI()}
      >
        {aiRunning ? tr('正在生成…') : tr('识别并生成草稿')}
      </Button>
    </>
  );
}

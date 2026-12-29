'use client';
import { HomeDashboard } from '@/features/home/HomeDashboard';
import { HomeTaskCenter } from './HomeTaskCenter';
import { QuickActions } from '@/features/records/QuickActions';
import { EntryArchive } from '@/features/records/EntryRecords';
import { EntryDetailContext, EntryMenuContext } from './EntryDetailContext';
import { copyEntryDraft, resolveEntryDetail } from '@/lib/entry-detail';
import { ExpenseClaimsSent, ExpenseClaimsInbox, ExpenseClaimDetail } from './ExpenseClaims';
import type { ProfileContext } from '@/lib/personal-profile';
import { DiscussionInbox } from './DiscussionInbox';
import { HomeFamilyInbox } from './HomeFamilyInbox';
import { deviceDateTime } from '@/lib/entry-time';
import { DateField } from './DateField';
import { deployment, formatMoney, currencySymbol } from '@/lib/deployment';
import { getLocale } from '@/lib/i18n';
import { useI18n } from './LanguageProvider';
import { FormSelect } from './FormSelect';

import { GlobalSearch } from './GlobalSearch';
import { JobPanel } from './JobPanel';
import { useTheme } from './ThemeProvider';
import { themes, validTheme } from '@/lib/themes';
import { uploadReceipt } from '@/lib/upload-receipt';
import type { ManagedBook, ManagedUser } from './ManagementPages';
import { BookSwitcher } from './BookIdentity';
import { CategoryIcons } from './VisualSelect';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ReportView } from '@/lib/report-view';
import { usePathname, useRouter } from 'next/navigation';
import {
  pageForPath,
  pathForPage,
  pagePaths,
  sectionOf,
  sections,
  subPages,
  type PageKey,
} from '@/lib/routes';
import { WorkspaceTools } from '@/features/shell/WorkspaceTools';
import { Sidebar } from '@/features/shell/Sidebar';
import { MobileTabBar } from '@/features/shell/MobileTabBar';
import { AccountMenu } from '@/features/shell/AccountMenu';
import { SubNav } from '@/features/shell/SubNav';
import { CaptureCard } from '@/features/home/CaptureCard';
import homeStyles from '@/features/home/home.module.css';
import pageStyles from './Workspace.module.css';
import shellStyles from '@/features/shell/shell.module.css';
import { ArrowLeft, Plus, Upload, FolderHeart } from 'lucide-react';
import { api, ApiError } from '@/lib/client-api';
import { newId } from '@/lib/client-id';
import type { StatementInput } from '@/lib/bill-import';
import { lazy, Suspense } from 'react';

const ReconciliationCenter = lazy(() => import('@/features/reconcile/ReconciliationCenter'));
import { useWorkspaceSync } from '@/hooks/useWorkspaceSync';
import { useSavedDraft } from '@/hooks/useSavedDraft';
import type { Schedule } from './SchedulesPanel';

import { ReportEvidence } from './ReportEvidence';
import { TransactionList } from './TransactionList';
import { monthRange, type LedgerReport, type LedgerRow as Row } from '@/lib/ledger-types';
import type { Category } from './CategoryPanel';
import type { Template } from './TemplatesPanel';
import type { Account } from './AccountsPanel';
import planStyles from './WorkspacePlans.module.css';
import entryStyles from './WorkspaceEntry.module.css';
import { DraftSync } from './DraftSync';
import { EntrySaveFeedback } from './EntrySaveFeedback';
import { Bear, Button, Segmented, Sheet } from '@/ui';
import { invalidateActivityOptions, type Activity } from './ActivitySelect';
import detailStyles from './LedgerEntryDetail.module.css';
import { appendDraftBatch } from '@/lib/draft-batch';
import { askAssistant } from '@/lib/assistant-client';
import type { Draft as Entry } from './DraftReview';
import { amountToCents } from '@/server/model';
import dynamic from 'next/dynamic';
import { LoadingRows, ReadFailure } from '@/ui/LoadState';
function panelLoading({ error, retry }: { error?: Error | null; retry?: () => void }) {
  return error && retry ? <ReadFailure retry={retry} /> : <LoadingRows />;
}
const BookSettings = dynamic(() => import('./BookSettings'), { loading: panelLoading });
const SpendingAnalysis = dynamic(() => import('./SpendingAnalysis').then(m => m.SpendingAnalysis), {
  loading: panelLoading,
});
const ProductPrices = dynamic(() => import('./ProductPrices').then(m => m.ProductPrices), {
  loading: panelLoading,
});
const FinanceChat = dynamic(() => import('./FinanceChat').then(m => m.FinanceChat), {
  loading: panelLoading,
});
const FamiliesPage = dynamic(() => import('./FamiliesPage').then(m => m.FamiliesPage), {
  loading: panelLoading,
});
const HelpPage = dynamic(() => import('./HelpPage').then(m => m.HelpPage), { loading: panelLoading });
const AccountsPanel = dynamic(() => import('./AccountsPanel').then(m => m.AccountsPanel), {
  loading: panelLoading,
});
const ActivitiesPage = dynamic(() => import('./ActivitiesPage').then(m => m.ActivitiesPage), {
  loading: panelLoading,
});
const BudgetPanel = dynamic(() => import('./BudgetPanel').then(m => m.BudgetPanel), {
  loading: panelLoading,
});
const PeriodPlans = dynamic(() => import('@/features/planning/PeriodPlans').then(m => m.PeriodPlans), {
  loading: panelLoading,
});
const SchedulesPanel = dynamic(() => import('./SchedulesPanel').then(m => m.SchedulesPanel), {
  loading: panelLoading,
});
const InstallmentsPanel = dynamic(() => import('./InstallmentsPanel').then(m => m.InstallmentsPanel), {
  loading: panelLoading,
});
const AllocationPanel = dynamic(() => import('./AllocationPanel').then(m => m.AllocationPanel), {
  loading: panelLoading,
});
const CostProjects = dynamic(() => import('./CostProjects').then(m => m.CostProjects), {
  loading: panelLoading,
});
const QuickEntry = dynamic(() => import('./QuickEntry').then(m => m.QuickEntry), { loading: panelLoading });
const DraftReview = dynamic(() => import('./DraftReview').then(m => m.DraftReview), {
  loading: panelLoading,
});
const TemplatesPanel = dynamic(() => import('./TemplatesPanel').then(m => m.TemplatesPanel), {
  loading: panelLoading,
});
const FamilyFinanceEntry = dynamic(() => import('./FamilyFinanceEntry').then(m => m.FamilyFinanceEntry), {
  loading: panelLoading,
});
const DraftCenter = dynamic(() => import('./DraftCenter').then(m => m.DraftCenter), {
  loading: panelLoading,
});
const EntryCapture = dynamic(() => import('./EntryCapture').then(m => m.EntryCapture), {
  loading: panelLoading,
});
const LedgerEntryDetail = dynamic(() => import('./LedgerEntryDetail').then(m => m.LedgerEntryDetail), {
  loading: panelLoading,
});
const ChartTransactionDetail = dynamic(
  () => import('./ChartTransactionDetail').then(m => m.ChartTransactionDetail),
  { loading: panelLoading },
);
const FamilyMovementDetails = dynamic(
  () => import('./FamilyMovementDetails').then(m => m.FamilyMovementDetails),
  { loading: panelLoading },
);
const Discussion = dynamic(() => import('./Discussion').then(m => m.Discussion), { loading: panelLoading });
const ProfilePage = dynamic(() => import('./ManagementPages').then(m => m.ProfilePage), {
  loading: panelLoading,
});
const BooksPage = dynamic(() => import('./ManagementPages').then(m => m.BooksPage), {
  loading: panelLoading,
});
const UsersPage = dynamic(() => import('./ManagementPages').then(m => m.UsersPage), {
  loading: panelLoading,
});

type User = ManagedUser;
type Book = ManagedBook;

type Budget = { category: string; amount: number };

const yuan = (n: number) =>
  new Intl.NumberFormat(getLocale(), { style: 'currency', currency: deployment().currency }).format(n / 100);
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
function fields(e: React.FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget));
}
export default function Workspace({ children }: { children?: ReactNode }) {
  const { t: tr, locale } = useI18n();
  const [reportViews] = useState(() => new Map<string, ReportView>());
  const [costTarget, setCostTarget] = useState<string | undefined>();
  const [settingsTab, setSettingsTab] = useState('categories');
  const [planTab, setPlanTab] = useState('renewal');
  const [installmentSeed, setInstallmentSeed] = useState<Row | null>(null);
  const { theme, setTheme } = useTheme();
  const pathname = usePathname();
  const router = useRouter();
  const page: PageKey = pageForPath(pathname) ?? 'home';
  const setPage = (key: string) => router.push(pathForPage(key), { scroll: false });
  const pageTitle = (key: PageKey) =>
    key === 'chat'
      ? themes[theme].assistant
      : (subPages[key]?.find(p => p.key === key)?.label ??
        sections.find(s => s.key === key)?.label ??
        { entry: '记一笔', profile: '个人资料与画像', help: '使用说明' }[key as string] ??
        '');
  const [startup, showStartupError] = useState(''),
    [readFailure, showReadError] = useState('');
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(''),
    [error, setError] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [memoryRequest, setMemoryRequest] = useState<{ id: string; key: number } | null>(null);
  useEffect(() => {
    const open = (event: Event) => {
      setMemoryRequest({ id: (event as CustomEvent<string>).detail, key: Date.now() });
      setPage('profile');
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('tallybear:memory', open);
    return () => window.removeEventListener('tallybear:memory', open);
  }, []);
  const detailRequest = useRef(0);
  const [openingDetail, setOpeningDetail] = useState<{ row: Row; error?: string } | null>(null);
  const [claimDetail, setClaimDetail] = useState(''),
    [claimEditable, setClaimEditable] = useState(false);
  const [scheduleDiscussionTarget, setScheduleDiscussionTarget] = useState<
    { id: string; scope: string } | undefined
  >();
  const [searchNavigation, setSearchNavigation] = useState<{
    book: string;
    id: string;
    entity: string;
  } | null>(null);
  const [actionRow, actions] = useState<Row | null>(null);
  const [selected, setSelected] = useState<Row | null>(null);
  const [searchTarget, setSearchTarget] = useState<{ book: string; row: Row; edit?: boolean } | null>(null);
  const [refundReview, setRefundReview] = useState(false);
  const [draftCenter, showDraftCenter] = useState(false);
  const [sideChat, showChat] = useState(false);
  const [chatPrefill, setChatPrefill] = useState<{
    id: string;
    text: string;
    source?: 'help' | 'context';
    focus?: import('@/lib/finance-query').FollowQuery;
  } | null>(null);
  const [aiProgress, setAIProgress] = useState(''),
    [aiCharacters, setAICharacters] = useState(0),
    [aiRunning, setAIRunning] = useState(false);
  const aiAbort = useRef<AbortController | null>(null);
  useEffect(() => {
    if (searchNavigation?.entity === 'cost_project') {
      setCostTarget(searchNavigation.id);
      setPlanTab('cost');
      setSearchNavigation(null);
    }
  }, [searchNavigation]);
  const [monthlyReport, setMonthlyReport] = useState<LedgerReport | null>(null),
    [revision, setRevision] = useState(0);
  const [dataLoading, setDataLoading] = useState(false);
  const [books, setBooks] = useState<Book[]>([]),
    [book, setBook] = useState(''),
    [month, setMonth] = useState(today().slice(0, 7));
  const [activities, setActivities] = useState<Activity[]>([]);
  const [entryActivityId, setEntryActivityId] = useState('');
  const launchActivity = useRef<string | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]),
    [budgets, setBudgets] = useState<Budget[]>([]);
  const intent = 'record';
  const [profileContext, setProfileContext] = useState<ProfileContext>();
  const intake = useSavedDraft(book, user?.id || '', 'intake', {
    text: '',
    entries: [] as Entry[],
    sources: [] as { ids: string[]; text: string; images: string[] }[],
    history: true,
  });
  const photos = useSavedDraft(book, user?.id || '', 'images', [] as { name: string; data: string }[]);
  const manual = useSavedDraft(book, user?.id || '', 'manual', {} as Partial<Entry>);
  const drafts = intake.value.entries,
    text = intake.value.text,
    history = intake.value.history,
    images = photos.value;
  const setDrafts = (value: React.SetStateAction<Entry[]>) =>
    intake.setValue(old => ({ ...old, entries: typeof value === 'function' ? value(old.entries) : value }));
  const setText = (value: string) => intake.setValue(old => ({ ...old, text: value }));
  const setHistory = (value: boolean) => intake.setValue(old => ({ ...old, history: value }));
  const setImages = photos.setValue;
  const [statement, setStatement] = useState<{ book: string; data: StatementInput } | null>(null);
  const [entryMode, setEntryMode] = useState('ai');
  useEffect(() => {
    if (page === 'entry' && new URLSearchParams(location.search).get('mode') === 'manual')
      setEntryMode('manual');
  }, [page]);
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [reviewFocus, setReviewFocus] = useState<{ id: string; key: number }>(),
    [incomingDrafts, setIncomingDrafts] = useState<{
      book: string;
      items: Entry[];
      source?: { text: string; images: string[] };
    } | null>(null);
  function openDrafts(items: Entry[], targetBook = book, source?: { text: string; images: string[] }) {
    if (!books.some(b => b.id === targetBook && b.role !== 'viewer'))
      throw new Error('没有任务所属账本的记账权限');
    setIncomingDrafts({ book: targetBook, items, source });
    setBook(targetBook);
    setEntryMode('ai');
    switchPage('entry');
  }
  useEffect(() => {
    if (!incomingDrafts || incomingDrafts.book !== book || !intake.ready) return;
    intake.setValue(old => ({
      ...old,
      entries: appendDraftBatch(old.entries, incomingDrafts.items),
      ...(incomingDrafts.source
        ? {
            sources: [
              ...(old.sources || []),
              { ...incomingDrafts.source, ids: incomingDrafts.items.map(d => d.id) },
            ],
          }
        : {}),
    }));
    if (incomingDrafts.items[0]) setReviewFocus({ id: incomingDrafts.items[0].id, key: Date.now() });
    setIncomingDrafts(null);
  }, [incomingDrafts, book, intake.ready]);
  const [costSeed, setCostSeed] = useState<{ id: string; amount: number; date: string } | undefined>();
  useEffect(() => {
    const open = (event: Event) => {
      setCostSeed((event as CustomEvent).detail);
      setSelected(null);
      setPage('schedules');
      setPlanTab('cost');
    };
    window.addEventListener('open-cost-project', open);
    return () => window.removeEventListener('open-cost-project', open);
  }, []);

  const [scheduleItems, setScheduleItems] = useState<Schedule[]>([]);
  const [categoryItems, setCategoryItems] = useState<Category[]>([]),
    [templateItems, setTemplateItems] = useState<Template[]>([]);
  const [editing, setEditing] = useState<Row | null>(null);
  const [undo, setUndo] = useState<{ id: string; version: number } | null>(null);
  const availableAccounts = accounts.filter(a => !a.archived && a.usable !== false);
  const current = books.find(b => b.id === book),
    canWrite = current?.role !== 'viewer';
  const activeBook = useRef(book);
  activeBook.current = book;
  const activeView = useRef(book + '|' + month);
  activeView.current = book + '|' + month;
  const latestRefresh = useRef(0);
  async function refresh(bookId = book, blocking = false) {
    if (!bookId) return;
    const key = bookId + '|' + month;
    if (activeView.current !== key) return;
    const sequence = ++latestRefresh.current;
    if (blocking) {
      setDataLoading(true);
      showReadError('');
    }
    try {
      const [a, t, b, c, templates, schedules, activityList] = await Promise.all([
        api(`books/${bookId}/accounts`),
        api(
          'books/' +
            bookId +
            '/report?' +
            new URLSearchParams({ ...monthRange(month), sort: 'date_desc', limit: '8' }),
        ),
        api(`books/${bookId}/budgets?month=${month}`),
        api(`books/${bookId}/categories`),
        api(`books/${bookId}/templates`),
        api(`books/${bookId}/schedules`),
        api('activities'),
      ]);
      if (activeView.current !== key || sequence !== latestRefresh.current) return;
      showReadError('');
      setAccounts(a);
      setMonthlyReport(t);
      setRevision(n => n + 1);
      setBudgets(b);
      setCategoryItems(c);
      setTemplateItems(templates);
      setScheduleItems(schedules);
      setActivities(activityList);
    } catch (e) {
      if (activeView.current !== key || sequence !== latestRefresh.current) return;
      if (blocking) showReadError((e as Error).message);
      else throw e;
    } finally {
      if (activeView.current === key && sequence === latestRefresh.current) setDataLoading(false);
    }
  }
  async function init() {
    const u = await api('me');
    const b = await api('books');
    setUser(u);
    setTheme(validTheme(u.theme));
    setBooks(b);
    setBook(old => (b.some((x: Book) => x.id === old) ? old : b[0]?.id || ''));
  }
  const [remoteRevision, bumpRemote] = useState(0);
  useWorkspaceSync(
    user ? book : '',
    async permissions => {
      if (permissions) {
        const accessible: Book[] = await api('books');
        setBooks(accessible);
        if (!accessible.some(b => b.id === book)) {
          setBook(accessible[0]?.id || '');
          return;
        }
      }
      await refresh();
      bumpRemote(n => n + 1);
      window.dispatchEvent(new Event('tallybear:records'));
    },
    { intake, images: photos, manual },
  );
  function start() {
    setLoading(true);
    showStartupError('');
    init()
      .catch(e => {
        if (e instanceof ApiError && e.status === 401) setUser(null);
        else showStartupError(e.message);
      })
      .finally(() => setLoading(false));
  }
  useEffect(start, []);
  useEffect(() => {
    if (page === 'entry' && !editing && manual.ready) setEntryActivityId(manual.value.activityId || '');
  }, [page, editing, manual.ready, manual.value.activityId]);
  useEffect(() => {
    if (page === 'entry' && manual.ready && launchActivity.current) {
      const id = launchActivity.current;
      launchActivity.current = null;
      manual.setValue(old => ({ ...old, activityId: id }));
    }
  }, [book, page, manual.ready]);
  useEffect(() => {
    aiAbort.current?.abort();
    setSelected(null);
    setMonthlyReport(null);
    actions(null);
    setAccounts([]);
    setBudgets([]);
    setUndo(null);
    setEditing(null);
    setCategoryItems([]);
    setTemplateItems([]);
    setScheduleItems([]);
    setActivities([]);
    refresh(book, true).catch(e => setError(e.message));
  }, [book, month]);
  useEffect(() => {
    const update = () => {
      void refresh().catch(e => setError(e.message));
    };
    window.addEventListener('cost-payment-recorded', update);
    return () => window.removeEventListener('cost-payment-recorded', update);
  }, [book, month]);

  useEffect(() => () => aiAbort.current?.abort(), []);
  useEffect(() => {
    if (searchTarget && book === searchTarget.book) {
      if (searchTarget.edit) {
        setEditing(searchTarget.row);
        setEntryMode('manual');
        switchPage('entry');
      } else setSelected(searchTarget.row);
      setSearchTarget(null);
    }
  }, [book, accounts, searchTarget]);
  async function requestAI(input = text) {
    const requestedBook = book;
    aiAbort.current?.abort();
    const controller = new AbortController();
    aiAbort.current = controller;
    setAIRunning(true);
    setAIProgress('正在连接模型…');
    setAICharacters(0);
    try {
      const result = await askAssistant(
        `books/${book}/assistant`,
        {
          profileContext: history ? profileContext : undefined,
          deviceTime: deviceDateTime(),
          text: input,
          trackIntake: true,
          images: intent === 'record' ? images.map(i => i.data) : undefined,
          useHistory: history,
          intent,
          month,
        },
        controller.signal,
        (message, count) => {
          if (activeBook.current === requestedBook) {
            setAIProgress(message);
            setAICharacters(count);
          }
        },
      );
      if (activeBook.current !== requestedBook) return;
      setProfileContext(undefined);
      if (intent === 'record') {
        if (result.entries.length) {
          const items = result.entries.map((item: Entry) => ({
            ...item,
            activityId: item.activityId || entryActivityId || null,
          }));
          intake.setValue(old => ({
            ...old,
            entries: appendDraftBatch(old.entries, items),
            sources: [
              ...(old.sources || []),
              { ids: items.map((d: Entry) => d.id), text: input, images: images.map(i => i.data) },
            ],
          }));
        }
        if (result.entries[0]) setReviewFocus({ id: result.entries[0].id, key: Date.now() });
      }
      setNotice(result.message);
    } catch (e) {
      if (controller.signal.aborted) {
        setNotice('任务继续在后台处理，可在“后台任务”查看结果。');
        return;
      }
      throw e;
    } finally {
      setAIRunning(false);
    }
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }
  function openDraftCenter() {
    void run(async () => {
      await Promise.all([intake.flush(), manual.flush(), photos.flush()]);
      showDraftCenter(true);
    });
  }
  function askAbout(text: string, focus?: import('@/lib/finance-query').FollowQuery) {
    setChatPrefill({ id: newId(), text, source: 'context', focus });
    showChat(true);
  }
  function switchPage(p: string) {
    setPage(p);
  }
  // Reports restore scroll after loading their previous page of rows.
  useEffect(() => {
    showChat(false);
    actions(null);
    window.scrollTo({ top: 0, behavior: 'instant' });
    setError('');
    setNotice('');
    setMenuOpen(false);
  }, [page]);
  function recordToActivity(id: string) {
    const writable =
      books.find(b => b.id === book && b.role !== 'viewer') || books.find(b => b.role !== 'viewer');
    if (!writable) return;
    launchActivity.current = id;
    if (writable.id !== book) setBook(writable.id);
    setEntryActivityId(id);
    setEntryMode('manual');
    switchPage('entry');
  }
  const spending = monthlyReport?.categories || [];
  async function reviewDrafts() {
    const key = book;
    const result = await api(`books/${book}/review`, 'POST', { entries: drafts });
    if (activeBook.current === key) setDrafts(result.entries);
  }
  async function finishSavedDrafts(saved: Entry[]) {
    if (activeBook.current !== book) return;
    const ids = new Set(saved.map(d => d.id));
    const removedImages = new Set<string>();
    intake.setValue(old => {
      const entries = old.entries.filter(d => !ids.has(d.id));
      const remaining = new Set(entries.map(d => d.id));
      const sources = old.sources || [];
      const pending = sources.filter(s => s.ids.some(id => remaining.has(id)));
      const completed = sources.filter(s => !pending.includes(s) && s.ids.some(id => ids.has(id)));
      for (const source of completed) {
        for (const image of source.images) {
          if (!pending.some(s => s.images.includes(image))) removedImages.add(image);
        }
      }
      const legacy = !old.sources && !entries.length;
      if (legacy) images.forEach(i => removedImages.add(i.data));
      const clearText = legacy
        ? old.text === text
        : completed.some(s => s.text === old.text) && !pending.some(s => s.text === old.text);
      return {
        ...old,
        entries,
        ...(old.sources ? { sources: pending } : {}),
        text: clearText ? '' : old.text,
      };
    });
    if (removedImages.size) setImages(old => old.filter(i => !removedImages.has(i.data)));
    await Promise.all([intake.flush(), photos.flush()]);
  }
  async function saveDrafts(selected = drafts) {
    const result = await api(`books/${book}/transactions`, 'POST', { entries: selected });
    if (activeBook.current !== book) return;
    await finishSavedDrafts(selected);
    await refresh();
    setNotice(tr('已入账{0}笔，补充{1}笔，跳过{2}笔。', [result.added, result.merged || 0, result.skipped]));
  }
  async function loadImages(files: FileList | null) {
    if (!files) return;
    const selected = Array.from(files);
    if (selected.some(f => !['image/png', 'image/jpeg', 'image/webp'].includes(f.type)))
      throw new Error('请选择PNG、JPEG或WebP图片');
    for (const file of selected) {
      const added = await uploadReceipt(book, file);
      setImages(old => [...old, added]);
    }
  }
  async function importCSV(file?: File) {
    if (!file) return;
    const { readStatementFile } = await import('@/lib/bill-import');
    const data = await readStatementFile(file, availableAccounts, newId);
    if (activeBook.current !== book) return;
    setStatement({ book, data });
    switchPage('reconcile');
  }
  useEffect(() => {
    const receive = (event: Event) => {
      const data = (event as CustomEvent<StatementInput>).detail;
      setStatement({ book, data });
      showChat(false);
      switchPage('reconcile');
    };
    window.addEventListener('tallybear:reconcile', receive);
    return () => window.removeEventListener('tallybear:reconcile', receive);
  }, [book]);

  const deepLink = useRef(false);
  useEffect(() => {
    if (!book || !books.length || page !== 'entries' || deepLink.current) return;
    const params = new URLSearchParams(location.search);
    const id = params.get('transaction'),
      target = params.get('book');
    if (!target || !id || !books.some(b => b.id === target)) return;
    if (target !== book) {
      setBook(target);
      return;
    }
    if (!dataLoading && monthlyReport) {
      deepLink.current = true;
      void loadRecord(book, id);
    }
  }, [page, book, books, monthlyReport, dataLoading]);
  function loadRecord(target: string, id: string, edit = false) {
    const request = ++detailRequest.current;
    return run(async () => {
      const rows: Row[] = await api('books/' + target + '/transactions?' + new URLSearchParams({ id }));
      const item = rows.find(r => r.id === id);
      if (!item) throw Error(tr('记录不存在或已删除'));
      if (request !== detailRequest.current || book !== activeBook.current) return;
      setSelected(null);
      setClaimEditable(false);
      if (edit) {
        setEditing(item);
        setBook(target);
        setEntryMode('manual');
        switchPage('entry');
        if (target !== book) setSearchTarget({ book: target, row: item, edit: true });
      } else if (item.claim_id) setClaimDetail(item.claim_id);
      else setSelected({ ...item, book_id: target });
    });
  }
  if (loading)
    return (
      <main className="login">
        <Bear size={100} />
        <p>{tr('正在打开账本…')}</p>
      </main>
    );
  if (startup)
    return (
      <main className="login">
        <ReadFailure error={startup} retry={start} />
      </main>
    );
  if (!user)
    return (
      <main className="login">
        <div className="login-card">
          <Bear pose="hello" size={160} />
          <h1>
            {tr('欢迎回到')}
            {tr(themes[theme].name)}
          </h1>
          <p>{tr('管理个人收支，也照顾家庭计划。')}</p>
          <form
            onSubmit={e => {
              const f = fields(e);
              run(async () => {
                await api('login', 'POST', f);
                await init();
              });
            }}
          >
            <label>
              {tr('账号')}
              <input name="username" autoComplete="username" required />
            </label>
            <label>
              {tr('密码')}
              <input name="password" type="password" autoComplete="current-password" required />
            </label>
            <Button type="submit" variant="primary" disabled={busy}>
              {tr('登录')}
            </Button>
          </form>
          {error && (
            <p role="alert" className="error">
              {tr(error)}
            </p>
          )}
        </div>
      </main>
    );
  function openEntry(row: Row, options?: { edit?: boolean }) {
    const request = ++detailRequest.current;
    setSelected(null);
    setClaimEditable(false);
    setError('');
    setOpeningDetail({ row });
    void resolveEntryDetail(row, book, (target, id) =>
      api('books/' + target + '/transactions?' + new URLSearchParams({ id })),
    )
      .then(source => {
        if (request !== detailRequest.current) return;
        setOpeningDetail(null);
        if (options?.edit) {
          if (source.book_id && source.book_id !== book) {
            setBook(source.book_id);
            setSearchTarget({ book: source.book_id, row: source, edit: true });
          } else {
            setEditing(source);
            setEntryMode('manual');
            switchPage('entry');
          }
          return;
        }
        if (source.claim_id) {
          setClaimDetail(source.claim_id);
          return;
        }
        setSelected(source);
      })
      .catch(e => {
        if (request === detailRequest.current) setOpeningDetail({ row, error: e.message });
      });
  }
  const detailBook = books.find(b => b.id === (selected?.book_id || book));
  const list = (limit = 6) =>
    monthlyReport?.rows.length ? (
      <TransactionList
        rows={monthlyReport.rows.slice(0, limit)}
        daily={monthlyReport.daily}
        shared={current?.kind === 'shared'}
        grouped
        onSelect={openEntry}
      />
    ) : (
      <div className="empty">
        <Bear pose="quiet" size={100} />
        <p>{tr('本月还没有记录')}</p>
        {canWrite && <Button onClick={() => switchPage('entry')}>{tr('记一笔')}</Button>}
      </div>
    );
  function templatesFor(confirm: (title: string, detail: string) => Promise<boolean>) {
    return (
      <TemplatesPanel
        items={templateItems}
        current={manual.value}
        accounts={availableAccounts}
        onSave={async (value, method) => {
          await api('books/' + book + '/templates', method, value);
          await refresh();
        }}
        onDelete={async id => {
          if (
            !(await confirm(
              tr('删除常用'),
              templateItems.find(item => item.id === id)?.name || tr('删除常用'),
            ))
          )
            throw Error('');
          await api('books/' + book + '/templates', 'DELETE', { id });
          await refresh();
        }}
        onUse={async value => {
          setEntryMode('manual');
          manual.setValue({ ...value, id: newId(), date: today() });
          await manual.flush();
          await manual.reload();
          if (page !== 'entry') router.push(pathForPage('entry'));
          else
            requestAnimationFrame(() =>
              document.getElementById('entry-editor')?.scrollIntoView({ block: 'start' }),
            );
        }}
      />
    );
  }
  const chat =
    page === 'chat' || sideChat ? (
      <FinanceChat
        onNavigate={target => {
          showChat(false);
          if (target in pagePaths || target === 'records')
            router.push(pathForPage(target), { scroll: false });
        }}
        books={books}
        onChanged={async () => {
          await init();
          await refresh();
        }}
        initialTarget={page === 'chat' ? searchNavigation || undefined : undefined}
        onTargetOpened={() => setSearchNavigation(null)}
        initialPrompt={chatPrefill || undefined}
        onPromptOpened={() => setChatPrefill(null)}
        book={book}
        month={month}
        canWrite={books.some(b => b.role !== 'viewer')}
        onDrafts={incoming => {
          showChat(false);
          openDrafts(incoming);
        }}
      />
    ) : null;
  return (
    <CategoryIcons.Provider value={categoryItems}>
      <EntryMenuContext.Provider value={actions}>
        <EntryDetailContext.Provider value={openEntry}>
          {actionRow && (
            <QuickActions
              key={actionRow.id}
              row={actionRow}
              books={books}
              book={actionRow.book_id || book}
              categories={categoryItems}
              onClose={() => actions(null)}
              onChanged={() => void refresh().catch(e => setError(e.message))}
              onOpen={(id, edit) => {
                actions(null);
                void loadRecord(actionRow.book_id || book, id, edit);
              }}
              onDraft={value => {
                actions(null);
                openDrafts([value], actionRow.book_id || book);
              }}
            />
          )}
          <div className={`app${page === 'chat' ? ' chat-page' : ''}`}>
            <AccountMenu
              open={menuOpen}
              onClose={() => setMenuOpen(false)}
              user={user}
              busy={busy}
              onLogout={() =>
                run(async () => {
                  await Promise.all([intake.flush(), photos.flush(), manual.flush()]);
                  await api('logout', 'POST', {});
                  setMenuOpen(false);
                  reportViews.clear();
                  setUser(null);
                  setBooks([]);
                  setBook('');
                })
              }
            />
            {claimDetail && (
              <ExpenseClaimDetail
                id={claimDetail}
                onClose={() => setClaimDetail('')}
                onChanged={() => {
                  void refresh();
                }}
              />
            )}
            {openingDetail && (
              <Sheet
                open
                wide
                closeLabel={tr('关闭弹窗')}
                title={tr('账单明细')}
                onClose={() => {
                  detailRequest.current++;
                  setOpeningDetail(null);
                }}
              >
                {openingDetail.error ? (
                  <>
                    <p role="alert" className={detailStyles.error}>
                      {tr(openingDetail.error)}
                    </p>
                    <Button onClick={() => openEntry(openingDetail.row)}>{tr('重试')}</Button>
                  </>
                ) : (
                  <p role="status">{tr('正在读取账单…')}</p>
                )}
              </Sheet>
            )}
            {selected?.family_movement_id && (
              <FamilyMovementDetails row={selected} onClose={() => setSelected(null)} onChanged={refresh} />
            )}
            {selected?.cost_row_key && (
              <Sheet
                open
                wide
                closeLabel={tr('关闭弹窗')}
                title={selected.title || selected.category}
                onClose={() => setSelected(null)}
              >
                <ChartTransactionDetail
                  row={selected}
                  money={n => yuan(n * 100)}
                  onOpenSource={() =>
                    openEntry({
                      ...selected,
                      id: selected.source_transaction_id!,
                      cost_row_key: undefined,
                      cost_project_id: undefined,
                    })
                  }
                  onOpenProject={() => {
                    setCostTarget(selected.cost_project_id);
                    setSelected(null);
                    setPlanTab('cost');
                    switchPage('schedules');
                  }}
                  onOpenSchedule={() => {
                    setCostTarget(undefined);
                    setScheduleDiscussionTarget({ id: selected.source_schedule_id!, scope: '' });
                    setSelected(null);
                    setPlanTab('cost');
                    switchPage('schedules');
                  }}
                />
              </Sheet>
            )}
            {selected && !selected.family_movement_id && !selected.cost_row_key && (
              <LedgerEntryDetail
                key={selected.id}
                row={selected}
                activityName={activities.find(a => a.id === selected.activity_id)?.name}
                detailBook={detailBook}
                books={books}
                accounts={accounts}
                canWrite={!!detailBook && detailBook.role !== 'viewer'}
                busy={busy}
                error={error}
                claimEditable={claimEditable}
                setClaimEditable={setClaimEditable}
                onClose={() => setSelected(null)}
                onChanged={() => {
                  setSelected(null);
                  void refresh().catch(e => setError(e.message));
                }}
                onOrganized={() => {
                  setSelected(null);
                  void refresh().catch(e => setError(e.message));
                  setNotice('账单已整理');
                }}
                onInstallment={() => {
                  if (selected.book_id && selected.book_id !== book) setBook(selected.book_id);
                  setInstallmentSeed(selected);
                  setSelected(null);
                  setPlanTab('installments');
                  switchPage('schedules');
                }}
                onDelete={() =>
                  run(async () => {
                    const r = selected;
                    const v = await api(`books/${r.book_id || book}/transactions`, 'DELETE', {
                      id: r.id,
                      version: r.version,
                    });
                    setSelected(null);
                    setUndo({ id: r.id, version: v.version });
                    await refresh();
                    setNotice('已删除，可撤销。');
                  })
                }
                onAsk={
                  page === 'chat' || sideChat
                    ? undefined
                    : () => {
                        const name = books.find(b => b.id === (selected.book_id || book))?.name || '';
                        setSelected(null);
                        askAbout(
                          tr('请在账本「{0}」核对 {1} 的交易 {2}，解释分类和金额，并列出可核对的依据。', [
                            name,
                            selected.date,
                            selected.id,
                          ]),
                        );
                      }
                }
                onRelated={id => void loadRecord(selected.book_id || book, id)}
                onCopy={() => {
                  openDrafts([copyEntryDraft(selected, today(), newId)], selected.book_id || book);
                  setSelected(null);
                }}
                onEdit={() => openEntry(selected, { edit: true })}
              />
            )}
            {sideChat && page !== 'chat' && (
              <Sheet side open title={tr('侧边助手')} onClose={() => showChat(false)}>
                {chat}
              </Sheet>
            )}
            {refundReview && (
              <ReportEvidence
                book={book}
                title={tr('待关联退款')}
                query={new URLSearchParams({
                  from: '1000-01-01',
                  to: '9999-12-31',
                  kind: 'refund',
                  unlinked: 'yes',
                  basis: 'cashflow',
                }).toString()}
                onSelect={row => {
                  setRefundReview(false);
                  openEntry(row);
                }}
                onClose={() => setRefundReview(false)}
              />
            )}
            {draftCenter && (
              <DraftCenter
                onClose={() => showDraftCenter(false)}
                onOpen={(target, mode) => {
                  setBook(target);
                  setEditing(null);
                  setEntryMode(mode);
                  setIntakeOpen(false);
                  switchPage('entry');
                  showDraftCenter(false);
                }}
              />
            )}
            <Sidebar
              page={page}
              user={user}
              canWrite={books.some(b => b.role !== 'viewer')}
              onAccount={() => setMenuOpen(true)}
              bookSwitcher={
                page !== 'accounts' && (
                  <BookSwitcher
                    books={books}
                    current={book}
                    onSelect={setBook}
                    onManage={() => switchPage('books')}
                  />
                )
              }
            />
            <div className="workspace">
              <header>
                <div className={shellStyles.headerTitle}>
                  <strong>
                    {tr(sections.find(x => x.key === sectionOf(page))?.label || pageTitle(page))}
                  </strong>
                </div>
                <div className="header-tools">
                  <WorkspaceTools
                    onDrafts={openDraftCenter}
                    page={page}
                    canWrite={canWrite && !!book}
                    onNavigate={switchPage}
                    onManual={() => {
                      setEntryMode('manual');
                      switchPage('entry');
                    }}
                    onAssistant={() => showChat(true)}
                  />
                  <GlobalSearch
                    book={book}
                    books={books}
                    onOpen={(b, row) => openEntry({ ...row, book_id: b })}
                    onNavigate={(b, page, target) => {
                      if (b) setBook(b);
                      if (target) setSearchNavigation({ book: b, ...target });
                      if (page === 'schedules') setPlanTab('renewal');
                      switchPage(page);
                    }}
                  />
                  <JobPanel book={book} onDrafts={openDrafts} />
                  <span className={shellStyles.mobileBook}>
                    {page === 'accounts' ? (
                      <strong className={shellStyles.mobilePageTitle}>{tr(pageTitle(page))}</strong>
                    ) : (
                      <BookSwitcher
                        books={books}
                        current={book}
                        onSelect={setBook}
                        onManage={() => switchPage('books')}
                      />
                    )}
                  </span>
                </div>
              </header>
              <main
                className={
                  page === 'entry' ? 'entry-workspace' : page === 'home' ? 'home-workspace' : undefined
                }
              >
                <SubNav page={page} admin={!!user.admin} />
                {children}
                {error && (
                  <div className="error" role="alert">
                    {tr(error)}
                  </div>
                )}
                {notice && (
                  <div className="notice" role="status">
                    {tr(notice)}
                    {undo && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            await api(`books/${book}/transactions`, 'PATCH', { ...undo, deleted: false });
                            setUndo(null);
                            await refresh();
                            setNotice('已恢复记录。');
                          })
                        }
                      >
                        {tr('撤销删除')}
                      </Button>
                    )}
                  </div>
                )}
                {['accounts', 'books', 'families', 'profile', 'users', 'help'].includes(page) ? (
                  <>
                    {page === 'help' && (
                      <HelpPage
                        canAsk={!!book}
                        onNavigate={target => {
                          const [destination, mode] = target.split(':');
                          if (destination === 'entry' && mode) setEntryMode(mode);
                          if (target === 'profile:memory') setMemoryRequest({ id: '', key: Date.now() });
                          router.push(pathForPage(destination), { scroll: false });
                        }}
                        onAsk={text => {
                          setChatPrefill({ id: newId(), text, source: 'help' });
                          router.push(pathForPage('chat'), { scroll: false });
                        }}
                      />
                    )}
                    {page === 'accounts' && (
                      <AccountsPanel
                        remoteRevision={remoteRevision}
                        books={books}
                        onSelect={openEntry}
                        book={book}
                        month={month}
                        onChanged={() => refresh()}
                      />
                    )}{' '}
                    {page === 'families' && (
                      <FamiliesPage
                        userId={user.id}
                        onChanged={init}
                        onManageBooks={() => router.push(pathForPage('books'))}
                        onOpenBook={id => {
                          setBook(id);
                          router.push(pathForPage('home'));
                        }}
                      />
                    )}
                    {page === 'profile' && (
                      <ProfilePage key={user.id} user={user} onSaved={init} memoryRequest={memoryRequest} />
                    )}{' '}
                    {page === 'users' && user.admin && <UsersPage />}
                    {page === 'books' && (
                      <BooksPage
                        books={books}
                        onSaved={async () => {
                          await init();
                          await refresh();
                        }}
                        onSelect={id => {
                          setBook(id);
                          router.push(pathForPage('home'), { scroll: false });
                        }}
                      />
                    )}
                  </>
                ) : !book ? (
                  <section className="panel empty">
                    <Bear pose="hello" size={180} />
                    <h1>{tr('给生活准备一本小账本')}</h1>
                    <></>
                    <form
                      className="inline"
                      onSubmit={e => {
                        const f = fields(e);
                        run(async () => {
                          const b = await api('books', 'POST', f);
                          await init();
                          setBook(b.id);
                        });
                      }}
                    >
                      <input name="name" placeholder={tr('例如：我的日常')} required />
                      <FormSelect name="kind">
                        <option value="private">{tr('私人账本')}</option>
                        <option value="shared">{tr('共享账本')}</option>
                      </FormSelect>
                      <Button type="submit" variant="primary" disabled={busy}>
                        {tr('创建账本')}
                      </Button>
                    </form>
                  </section>
                ) : readFailure ? (
                  <ReadFailure error={readFailure} retry={() => void refresh(book, true)} />
                ) : dataLoading ? (
                  <section aria-busy="true" role="status" className={homeStyles.loading}>
                    <span>{tr('正在读取账本…')}</span>
                    <div />
                    <div />
                    <div />
                  </section>
                ) : (
                  <>
                    {![
                      'chat',
                      'activities',
                      'home',
                      'insights',
                      'products',
                      'archive',
                      'entries',
                      'reconcile',
                    ].includes(page) && (
                      <div className="page-heading">
                        <div>
                          <h1>{tr(pageTitle(page))}</h1>
                          {current?.role === 'viewer' && <p>{tr('只读权限')}</p>}
                        </div>
                        <div className="inline">
                          {['budget', 'schedules'].includes(page) && (
                            <DateField
                              required
                              type="month"
                              aria-label={tr('统计月份')}
                              value={month}
                              onChange={value => setMonth(value)}
                            />
                          )}{' '}
                          {page === 'entry' && (
                            <Button variant="ghost" onClick={openDraftCenter}>
                              {tr('草稿中心')}
                            </Button>
                          )}{' '}
                          {canWrite && page !== 'entry' && (
                            <Button
                              variant="primary"
                              className={pageStyles.headerEntry}
                              onClick={() => router.push(pathForPage('entry'), { scroll: false })}
                            >
                              <Plus size={17} />
                              {tr('记一笔')}
                            </Button>
                          )}
                        </div>
                      </div>
                    )}
                    {page === 'products' && (
                      <ProductPrices
                        canWrite={canWrite}
                        key={book}
                        book={book}
                        month={month}
                        revision={revision}
                        onOpen={id => void loadRecord(book, id)}
                      />
                    )}
                    {page === 'activities' && (
                      <ActivitiesPage
                        books={books}
                        activities={activities}
                        userId={user.id}
                        initialId={searchNavigation?.entity === 'activity' ? searchNavigation.id : undefined}
                        onRecord={recordToActivity}
                        onChanged={async () => {
                          setActivities(await api('activities'));
                          invalidateActivityOptions();
                        }}
                      />
                    )}
                    {page === 'entry' && entryActivityId && (
                      <div className="entry-activity-context" role="status">
                        <FolderHeart size={19} />
                        <span>
                          {tr('正在记入活动：')}
                          <strong>
                            {activities.find(a => a.id === entryActivityId)?.name || tr('已选活动')}
                          </strong>
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setEntryActivityId('');
                            manual.setValue(old => ({ ...old, activityId: null }));
                          }}
                        >
                          {tr('取消活动归属')}
                        </Button>
                      </div>
                    )}
                    {page === 'home' && (
                      <HomeDashboard
                        user={user}
                        book={book}
                        bookName={current?.name}
                        readOnly={current?.role === 'viewer'}
                        month={month}
                        today={today()}
                        revision={revision}
                        monthlyReport={monthlyReport}
                        budgets={budgets}
                        activities={activities}
                        scheduled={scheduleItems}
                        entries={drafts.length}
                        canRecord={books.some(b => b.role !== 'viewer')}
                        onMonth={setMonth}
                        onInsights={() => switchPage('insights')}
                        onEntries={() => switchPage('entries')}
                        onActivities={() => switchPage('activities')}
                        onRecord={recordToActivity}
                        recent={list(8)}
                        capture={
                          canWrite && (
                            <CaptureCard
                              disabled={busy || aiRunning}
                              onSay={value => {
                                setText(value);
                                setEntryMode('ai');
                                switchPage('entry');
                                void run(() => requestAI(value));
                              }}
                              onImages={files => {
                                setEntryMode('ai');
                                switchPage('entry');
                                void run(() => loadImages(files));
                              }}
                              onManual={() => {
                                setEntryMode('manual');
                                switchPage('entry');
                              }}
                            />
                          )
                        }
                        family={
                          <>
                            <HomeFamilyInbox revision={revision} onChanged={refresh} />
                            <HomeTaskCenter
                              onChanged={() => {
                                void refresh();
                              }}
                              revision={revision}
                              onOpenSource={async r => {
                                if (r.kind === 'claim') {
                                  setClaimDetail(r.target_id);
                                } else if (r.kind === 'movement') {
                                  const d = await api('family-finance/' + r.family_id);
                                  const m = d.movements.find((v: any) => v.id === r.target_id);
                                  if (!m) throw Error(tr('往来记录不存在'));
                                  setSelected({
                                    ...m,
                                    family_movement_id: m.id,
                                    movement_family_id: r.family_id,
                                  });
                                } else if (r.kind === 'project') {
                                  setCostTarget(r.target_id);
                                  setPlanTab('cost');
                                  switchPage('schedules');
                                } else if (r.kind === 'schedule') {
                                  setCostTarget(undefined);
                                  setScheduleDiscussionTarget({ id: r.target_id, scope: r.scope });
                                  setPlanTab('cost');
                                  switchPage('schedules');
                                } else {
                                  const d = await api(
                                    'books/' +
                                      r.book_id +
                                      '/transactions?' +
                                      new URLSearchParams({ id: r.target_id }),
                                  );
                                  const row = d.find((v: any) => v.id === r.target_id);
                                  if (!row) throw Error(tr('记录不存在或已删除'));
                                  setBook(r.book_id);
                                  switchPage('records');
                                  setSearchTarget({ book: r.book_id, row });
                                }
                              }}
                            />
                          </>
                        }
                        onOpen={destination => {
                          if (destination === 'drafts') return openDraftCenter();
                          if (destination === 'jobs')
                            return window.dispatchEvent(new Event('tallybear:show-jobs'));
                          if (destination === 'renewal' || destination === 'installments') {
                            setPlanTab(destination);
                            switchPage('schedules');
                            return;
                          }
                          if (destination === 'refunds') {
                            switchPage('entries');
                            setRefundReview(true);
                            return;
                          }
                          switchPage(destination);
                        }}
                      />
                    )}
                    {page === 'archive' && (
                      <EntryArchive key={book} book={book} onOpen={id => void loadRecord(book, id)} />
                    )}
                    {page === 'reconcile' && (
                      <Suspense fallback={<LoadingRows />}>
                        <ReconciliationCenter
                          key={book}
                          book={book}
                          books={books}
                          canWrite={canWrite}
                          accounts={availableAccounts}
                          categories={categoryItems}
                          initial={statement?.book === book ? statement.data : undefined}
                          onStarted={() => setStatement(null)}
                          onChanged={() => void refresh().catch(e => setError(e.message))}
                          onAssistant={() => {
                            setChatPrefill({
                              id: newId(),
                              text:
                                locale === 'en'
                                  ? 'Please reconcile my attached payment screenshots against my records.'
                                  : '请读取我附上的支付账单截图，按流水号、订单号、时间和前后顺序智能核对漏记。',
                            });
                            router.push(pathForPage('chat'), { scroll: false });
                          }}
                        />
                      </Suspense>
                    )}
                    {(page === 'insights' || page === 'entries') && (
                      <SpendingAnalysis
                        userId={user.id}
                        memory={reportViews}
                        key={page + book + month}
                        onAsk={askAbout}
                        initialView={page === 'entries' ? 'entries' : 'overview'}
                        book={book}
                        books={books}
                        month={month}
                        revision={revision}
                        accounts={accounts}
                        categories={categoryItems}
                        shared={current?.kind === 'shared'}
                        canWrite={canWrite}
                        onChanged={() => {
                          void refresh().catch(e => setError(e.message));
                        }}
                        onPlans={() => {
                          setPlanTab('cost');
                          router.push(pathForPage('schedules'), { scroll: false });
                        }}
                        onReconcile={() => switchPage('reconcile')}
                        onSelect={openEntry}
                      />
                    )}
                    {page === 'entry' && (
                      <EntrySaveFeedback>
                        {(notifySaved, confirmEntryAction) => {
                          const recordOne = async (item: Entry) => {
                            const destination = item.targetBook || book;
                            const result = await api(`books/${book}/transactions`, 'POST', {
                              entries: [item],
                              targetBook: item.targetBook,
                            });
                            if (result.added !== 1) {
                              setNotice(
                                tr('已入账{0}笔，补充{1}笔，跳过{2}笔。', [
                                  result.added,
                                  result.merged,
                                  result.skipped,
                                ]),
                              );
                              return;
                            }
                            let version: number;
                            try {
                              const rows: Row[] = await api(
                                `books/${destination}/transactions?` + new URLSearchParams({ id: item.id }),
                              );
                              const row = rows.find(r => r.id === item.id);
                              if (!row) throw new Error('记录不存在或已删除');
                              version = row.version;
                            } catch (error) {
                              notifySaved();
                              setError((error as Error).message);
                              return;
                            }
                            notifySaved(async () => {
                              await api(`books/${destination}/transactions`, 'DELETE', {
                                id: item.id,
                                version,
                              });
                              await refresh();
                            });
                          };
                          return (
                            <>
                              <Segmented
                                className={entryStyles.modes}
                                value={entryMode === 'import' ? 'ai' : entryMode}
                                onChange={setEntryMode}
                                label={tr('录入方式')}
                                options={[
                                  { value: 'ai', label: tr('交给小熊') },
                                  { value: 'manual', label: tr('手动填写') },
                                  { value: 'family', label: tr('家庭往来') },
                                ]}
                              />
                              {entryMode !== 'family' && (
                                <DraftSync
                                  drafts={[intake, photos, manual]}
                                  setError={setError}
                                  confirmEntryAction={confirmEntryAction}
                                />
                              )}
                              <section
                                id="entry-editor"
                                className={entryMode === 'family' ? undefined : entryStyles.editor}
                              >
                                {entryMode === 'family' ? (
                                  <FamilyFinanceEntry
                                    onAssistant={() => router.push(pathForPage('chat'))}
                                    userId={user.id}
                                    onChanged={refresh}
                                    onManage={() => router.push(pathForPage('families'))}
                                  />
                                ) : !canWrite ? (
                                  <p>{tr('此账本为只读，不能添加交易。')}</p>
                                ) : !intake.ready || !photos.ready || !manual.ready ? (
                                  <div className={entryStyles.status}>
                                    <p>
                                      {intake.error ||
                                        photos.error ||
                                        manual.error ||
                                        tr('正在恢复未完成的记录…')}
                                    </p>
                                    <Button
                                      variant="secondary"
                                      onClick={() =>
                                        Promise.all([intake.reload(), photos.reload(), manual.reload()])
                                      }
                                    >
                                      {tr('重新读取草稿')}
                                    </Button>
                                  </div>
                                ) : entryMode === 'ai' ? (
                                  <EntryCapture
                                    count={drafts.length}
                                    text={text}
                                    images={images}
                                    history={history}
                                    intakeOpen={intakeOpen}
                                    setIntakeOpen={setIntakeOpen}
                                    busy={busy}
                                    aiRunning={aiRunning}
                                    aiCharacters={aiCharacters}
                                    aiProgress={aiProgress}
                                    profileContext={profileContext}
                                    setProfileContext={setProfileContext}
                                    setText={setText}
                                    setImages={setImages}
                                    setHistory={setHistory}
                                    loadImages={files => run(() => loadImages(files))}
                                    requestAI={() => run(requestAI)}
                                    onImport={() => setEntryMode('import')}
                                    onChat={() => router.push(pathForPage('chat'))}
                                    onBackground={() => aiAbort.current?.abort()}
                                  />
                                ) : entryMode === 'manual' ? (
                                  <>
                                    <QuickEntry
                                      book={book}
                                      books={books}
                                      categories={categoryItems}
                                      key={editing?.id || book + ':' + manual.restoreKey}
                                      savedDraft={manual.value}
                                      onDraftChange={value => {
                                        if (!editing) manual.setValue(value);
                                      }}
                                      initial={
                                        editing
                                          ? {
                                              id: editing.id,
                                              scene: editing.scene,
                                              title: editing.title,
                                              kind: editing.kind,
                                              amount: editing.amount,
                                              date: editing.date,
                                              accountId: editing.account_id,
                                              targetId: editing.target_id,
                                              payee: editing.payee,
                                              category: editing.category,
                                              note: editing.note,
                                              product: editing.product,
                                              lineItems: editing.line_items,
                                              verificationReason: editing.verification_reason,
                                              platform: editing.platform,
                                              orderId: editing.order_id,
                                              occurredAt: editing.occurred_at,
                                              externalId: editing.external_id || undefined,
                                              refundOf: editing.refund_of,
                                            }
                                          : undefined
                                      }
                                      accounts={accounts.filter(
                                        a =>
                                          (!a.archived && a.usable !== false) ||
                                          a.id === editing?.account_id ||
                                          a.id === editing?.target_id,
                                      )}
                                      recentRows={monthlyReport?.rows}
                                      recentCategories={monthlyReport?.rows.map(r => r.category)}
                                      onCancel={() => {
                                        if (editing) {
                                          setEditing(null);
                                          router.push(pathForPage('records'));
                                        } else {
                                          manual.setValue({});
                                          setEntryMode('ai');
                                        }
                                      }}
                                      onSave={async item => {
                                        const requestedBook = book;
                                        if (editing)
                                          await api(`books/${book}/transactions`, 'PUT', {
                                            ...item,
                                            version: editing.version,
                                          });
                                        else {
                                          await recordOne(item);
                                          manual.setValue(
                                            item.activityId ? { activityId: item.activityId } : {},
                                          );
                                          await manual.flush();
                                        }
                                        if (activeBook.current !== requestedBook) return;
                                        await refresh();
                                        if (editing) {
                                          setEditing(null);
                                          router.push(pathForPage('records'));
                                        }
                                        if (editing && item.targetBook && item.targetBook !== book) {
                                          setBook(item.targetBook);
                                          router.push(pathForPage('records'));
                                        }
                                        if (editing) setNotice('交易已更新');
                                      }}
                                    />
                                  </>
                                ) : (
                                  <>
                                    <Button
                                      variant="ghost"
                                      className={entryStyles.back}
                                      onClick={() => setEntryMode('ai')}
                                    >
                                      <ArrowLeft size={18} />
                                      {tr('返回交给小熊')}
                                    </Button>
                                    <h2>{tr('导入已有账单')}</h2>
                                    <small>
                                      {tr(
                                        '选择从微信或支付宝导出的 CSV 账单（5MB 以内），逐笔生成草稿，核对后再入账。',
                                      )}
                                    </small>
                                    <div className={entryStyles.row}>
                                      <label className={entryStyles.upload}>
                                        <Upload size={18} />
                                        {tr('选择 CSV 账单文件')}
                                        <input
                                          type="file"
                                          accept=".csv"
                                          disabled={busy}
                                          onChange={e => {
                                            const file = e.target.files?.[0];
                                            run(() => importCSV(file));
                                            e.target.value = '';
                                          }}
                                        />
                                      </label>
                                    </div>
                                  </>
                                )}
                              </section>
                              {entryMode !== 'family' && drafts.length > 0 && (
                                <DraftReview
                                  focusRequest={reviewFocus}
                                  book={book}
                                  books={books}
                                  drafts={drafts}
                                  setDrafts={setDrafts}
                                  accounts={availableAccounts}
                                  recentCategories={monthlyReport?.rows.map(r => r.category)}
                                  busy={busy || !canWrite}
                                  onSaveSelected={items => run(() => saveDrafts(items))}
                                  onSaveOne={item =>
                                    run(async () => {
                                      await recordOne(item);
                                      if (activeBook.current === book) {
                                        await finishSavedDrafts([item]);
                                        await refresh();
                                      }
                                    })
                                  }
                                  onReview={() => run(reviewDrafts)}
                                  onSave={() =>
                                    run(async () => {
                                      if (
                                        drafts.length !== 1 ||
                                        drafts[0].action === 'skip' ||
                                        drafts[0].action === 'merge'
                                      )
                                        return saveDrafts();
                                      await recordOne(drafts[0]);
                                      await finishSavedDrafts(drafts);
                                      await refresh();
                                    })
                                  }
                                />
                              )}
                              {entryMode !== 'family' &&
                                !drafts.length &&
                                !editing &&
                                canWrite &&
                                manual.ready &&
                                templatesFor(confirmEntryAction)}
                            </>
                          );
                        }}
                      </EntrySaveFeedback>
                    )}
                    {page === 'schedules' && (
                      <>
                        <Segmented
                          tabs
                          className={planStyles.tabs}
                          label={tr('计划与分摊')}
                          value={planTab === 'cost' ? 'allocation' : planTab}
                          onChange={setPlanTab}
                          options={[
                            ['renewal', '周期收支'],
                            ['installments', '分期与还款'],
                            ['allocation', '费用分摊'],
                            ['templates', '模板'],
                          ].map(([value, label]) => ({ value, label: tr(label) }))}
                        />
                        {(planTab === 'cost' || planTab === 'allocation') && (
                          <Segmented
                            tabs
                            className={planStyles.tabs}
                            label={tr('费用分摊')}
                            value={planTab}
                            onChange={setPlanTab}
                            options={[
                              { value: 'cost', label: tr('费用归属与分担') },
                              { value: 'allocation', label: tr('按月看费用') },
                            ]}
                          />
                        )}
                        {planTab === 'templates' &&
                          (canWrite && manual.ready ? (
                            <EntrySaveFeedback>{(_, confirm) => templatesFor(confirm)}</EntrySaveFeedback>
                          ) : (
                            <p>{canWrite ? tr('正在读取…') : tr('只读账本')}</p>
                          ))}
                        {planTab === 'cost' && (
                          <CostProjects
                            scheduleTarget={scheduleDiscussionTarget}
                            onClearScheduleTarget={() => setScheduleDiscussionTarget(undefined)}
                            initialId={costTarget}
                            onClearTarget={() => setCostTarget(undefined)}
                            month={month}
                            seed={costSeed}
                            onClearSeed={() => setCostSeed(undefined)}
                          />
                        )}
                        {planTab === 'allocation' && (
                          <AllocationPanel
                            book={book}
                            month={month}
                            revision={revision}
                            canWrite={canWrite}
                            onSaved={() => {
                              refresh().catch(e => setError(e.message));
                            }}
                          />
                        )}
                        {planTab === 'installments' && (
                          <InstallmentsPanel
                            key={installmentSeed?.id || 'plans'}
                            book={book}
                            books={books}
                            accounts={availableAccounts}
                            categories={categoryItems}
                            seed={installmentSeed}
                            onClearSeed={() => setInstallmentSeed(null)}
                            onChanged={refresh}
                            onAccounts={() => router.push(pathForPage('accounts'))}
                          />
                        )}
                      </>
                    )}
                    {page === 'schedules' && planTab === 'renewal' && (
                      <SchedulesPanel
                        key={book}
                        book={book}
                        items={scheduleItems}
                        accounts={availableAccounts}
                        categories={categoryItems}
                        canWrite={canWrite}
                        onChange={async body => {
                          const result = await api('books/' + book + '/schedules', 'POST', body);
                          await refresh();
                          setNotice(
                            result.alreadyProcessed ? '这个账期已处理，没有重复入账' : '周期账单已更新',
                          );
                        }}
                      />
                    )}
                    {page === 'budget' && (
                      <BudgetPanel
                        key={book + month}
                        revision={revision}
                        book={book}
                        month={month}
                        budgets={budgets}
                        spending={spending}
                        categories={categoryItems.filter(c => !c.archived).map(c => c.name)}
                        canWrite={canWrite}
                        onSave={async b => {
                          await api('books/' + book + '/budgets', 'PUT', { month, ...b });
                          await refresh();
                          setNotice('预算已更新');
                        }}
                        onDelete={async category => {
                          await api('books/' + book + '/budgets', 'DELETE', { month, category });
                          await refresh();
                          setNotice('预算已删除，消费记录保留');
                        }}
                      />
                    )}
                    {page === 'budget' && (
                      <PeriodPlans
                        key={book + month}
                        book={book}
                        month={month}
                        categories={categoryItems.filter(c => !c.archived).map(c => c.name)}
                        revision={revision}
                        canWrite={canWrite}
                      />
                    )}
                    {page === 'chat' && chat}
                    {page === 'settings' && (
                      <BookSettings
                        book={book}
                        admin={!!user.admin}
                        categories={categoryItems}
                        value={settingsTab}
                        onChange={setSettingsTab}
                        refresh={refresh}
                        notify={setNotice}
                      />
                    )}
                  </>
                )}
              </main>
              <MobileTabBar page={page} onMenu={() => setMenuOpen(true)} />
            </div>
          </div>
        </EntryDetailContext.Provider>
      </EntryMenuContext.Provider>
    </CategoryIcons.Provider>
  );
}

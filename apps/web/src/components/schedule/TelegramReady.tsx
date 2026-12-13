import {
  useCallback,
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  createTelegramLink,
  getTelegramStatus,
  sendScheduleToTelegram,
  type TelegramStatus,
  unlinkTelegram,
} from '../../api/telegram';
import { ApiError } from '../../api/request';
import { useAuth } from '../../auth/useAuth';
import { BADGE_TOOLTIPS } from '../../i18n/badge-tooltips';
import {
  initialLinkState,
  linkReducer,
  linkStatusText,
  POLL_INTERVAL_MS,
  readyButtonState,
  emptyDaysText,
  sendFailure,
  shouldPoll,
  tripReadiness,
} from '../../utils/telegram';
import { BadgeTooltip } from '../BadgeTooltip';
import { CheckIcon, CloseIcon, InfoIcon, SendIcon } from '../icons/Icons';
import { useSchedule } from './schedule-context';
import '../PlaceDetailsDialog.css';
import './TelegramReady.css';

type SendState = 'idle' | 'sending' | 'sent' | 'failed';

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The bot's status and the send, shared by the desktop button and the phone's "יוני" tab
 * (the same requests: status once, save, send; the link dialog polls while open).
 */
function useTelegramReady(tripId: string) {
  const { token, logout } = useAuth();
  const { saveNow, notify } = useSchedule();
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [sendState, setSendState] = useState<SendState>('idle');
  const [dialogOpen, setDialogOpen] = useState(false);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    getTelegramStatus(token, { signal: controller.signal })
      .then(setStatus)
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) logout();
        // Unknown: keep the "בקרוב" button rather than offer something that may not work.
        setStatus({ enabled: false, linked: false, botUsername: null });
      });
    return () => controller.abort();
  }, [token, logout]);

  const send = useCallback(async () => {
    if (!token) return;
    setSendState('sending');
    try {
      if (!(await saveNow())) {
        notify('השמירה נכשלה, נסו שוב');
        setSendState('failed');
        return;
      }
      await sendScheduleToTelegram(token, tripId);
      notify('הלוז נשלח לטלגרם');
      setSendState('sent');
    } catch (err) {
      setSendState('failed');
      if (err instanceof ApiError && err.status === 401) {
        logout();
        return;
      }
      const failure = sendFailure(
        err instanceof ApiError ? err.status : undefined,
        err instanceof ApiError ? err.data : undefined,
      );
      const data =
        err instanceof ApiError ? (err.data as { unlinked?: boolean } | undefined) : undefined;
      if (failure.action === 'link' || data?.unlinked) {
        setStatus((current) => (current ? { ...current, linked: false } : current));
      }
      if (failure.action === 'link') setDialogOpen(true);
      else notify(failure.text);
    }
  }, [token, tripId, saveNow, notify, logout]);

  const state = readyButtonState({ enabled: status?.enabled, sending: sendState === 'sending' });
  const setLinked = (linked: boolean) =>
    setStatus((current) => (current ? { ...current, linked } : current));

  return {
    status,
    state,
    sendState,
    setSendState,
    dialogOpen,
    setDialogOpen,
    send,
    setLinked,
    notify,
  };
}

/**
 * "הטיול מוכן": sends the schedule to the Telegram bot. Not linked yet: opens the link
 * dialog first, then sends by itself once linked. With the bot off on the server it stays
 * the disabled "בקרוב" button.
 */
export function TelegramReadyButton({ tripId }: { tripId: string }) {
  const ready = useTelegramReady(tripId);
  const { status, state, sendState, setSendState, dialogOpen, setDialogOpen, send } = ready;

  if (state === 'soon') {
    return (
      <BadgeTooltip className="btn btn-primary sp-ready" text={BADGE_TOOLTIPS.tripReady}>
        <SendIcon size={16} />
        הטיול מוכן
        <span className="sr-only"> (עוד לא זמין)</span>
      </BadgeTooltip>
    );
  }

  return (
    <>
      <button
        type="button"
        className="btn btn-primary sp-send"
        disabled={state !== 'ready'}
        aria-busy={state === 'sending' || state === 'loading'}
        onClick={() => {
          setSendState('idle');
          if (status?.linked) void send();
          else setDialogOpen(true);
        }}
      >
        <SendIcon size={16} />
        {state === 'sending' ? 'שולח…' : 'הטיול מוכן'}
      </button>
      {dialogOpen && (
        <TelegramLinkDialog
          sendState={sendState}
          onLinked={() => {
            ready.setLinked(true);
            void send();
          }}
          onUnlinked={() => {
            ready.setLinked(false);
            setDialogOpen(false);
            ready.notify('החיבור לטלגרם נותק');
          }}
          onClose={() => setDialogOpen(false)}
        />
      )}
    </>
  );
}

/**
 * The phone's "יוני" tab: two steps. 1: connect Telegram (once per account, a check when
 * done). 2: "הטיול מוכן, שלח ליוני", with how ready the schedule is and a warning for
 * empty days.
 */
export function TelegramReadyTab({ tripId }: { tripId: string }) {
  const ready = useTelegramReady(tripId);
  const { status, state, sendState, setSendState, dialogOpen, setDialogOpen, send } = ready;
  const { items, days } = useSchedule();
  // The dialog was opened by "שלח": send once linked. From step 1: only connect.
  const [sendAfterLink, setSendAfterLink] = useState(false);
  const readiness = tripReadiness(items, days.length);
  const warning = emptyDaysText(readiness.emptyDays);
  const linked = Boolean(status?.linked);
  const soon = state === 'soon';

  function openDialog(thenSend: boolean) {
    setSendState('idle');
    setSendAfterLink(thenSend);
    setDialogOpen(true);
  }

  return (
    <div className="tg-tab">
      <header className="tg-tab-header">
        <h2 className="tg-tab-title">יוני, מדריך הטיולים</h2>
        <p className="tg-tab-lead">עוזר בטלגרם שמכיר את הלוז שלך ועונה בזמן הטיול.</p>
        {soon && <p className="tg-tab-soon">{BADGE_TOOLTIPS.tripReady}</p>}
      </header>

      <section className={`tg-step${linked ? ' is-done' : ''}`} aria-labelledby="tg-step-1">
        <span className="tg-step-icon" aria-hidden="true">
          <SendIcon size={22} />
        </span>
        <div className="tg-step-text">
          <h3 id="tg-step-1" className="tg-step-title">
            שלב 1 · מחברים את טלגרם
          </h3>
          <p className="tg-step-sub">{linked ? 'מחובר' : 'פעם אחת לכל החשבון'}</p>
        </div>
        {linked ? (
          <span className="tg-step-check">
            <CheckIcon size={20} />
            <span className="sr-only">הושלם</span>
          </span>
        ) : (
          <button
            type="button"
            className="btn btn-secondary btn-sm tg-step-action"
            disabled={state !== 'ready'}
            onClick={() => openDialog(false)}
          >
            חבר
          </button>
        )}
      </section>

      <section className="tg-step is-main" aria-labelledby="tg-step-2">
        <div className="tg-step-text">
          <h3 id="tg-step-2" className="tg-step-title">
            שלב 2 · הטיול מוכן
          </h3>
          <p className="tg-step-sub">
            יוני ישלח לך כל בוקר את הלוז של היום, ויענה על שאלות כמו &quot;מה פתוח עכשיו ליד
            המלון?&quot;
          </p>
        </div>
        <ul className="tg-ready-chips" aria-label="מצב הלוז">
          <li className="tg-ready-chip">
            <CheckIcon size={14} />
            {readiness.daysWithStops === 1 ? 'יום אחד' : `${readiness.daysWithStops} ימים`} בלוז
          </li>
          <li className="tg-ready-chip">
            <CheckIcon size={14} />
            {readiness.stops === 1 ? 'תחנה אחת' : `${readiness.stops} תחנות`}
          </li>
          {warning && (
            <li className="tg-ready-chip is-warning">
              <InfoIcon size={14} />
              {warning}
            </li>
          )}
        </ul>
        <button
          type="button"
          className="btn btn-primary tg-tab-send"
          disabled={state !== 'ready'}
          aria-busy={state === 'sending' || state === 'loading'}
          onClick={() => {
            setSendState('idle');
            if (linked) void send();
            else openDialog(true);
          }}
        >
          <SendIcon size={18} />
          {state === 'sending'
            ? 'שולח…'
            : sendState === 'sent'
              ? 'נשלח. לשלוח שוב?'
              : 'הטיול מוכן, שלח ליוני'}
        </button>
      </section>

      {dialogOpen && (
        <TelegramLinkDialog
          sendState={sendState}
          onLinked={() => {
            ready.setLinked(true);
            if (sendAfterLink) void send();
          }}
          onUnlinked={() => {
            ready.setLinked(false);
            setDialogOpen(false);
            ready.notify('החיבור לטלגרם נותק');
          }}
          onClose={() => setDialogOpen(false)}
        />
      )}
    </div>
  );
}

type DialogProps = {
  sendState: SendState;
  /** Called once, when the status says the account is linked. */
  onLinked: () => void;
  onUnlinked: () => void;
  onClose: () => void;
};

/**
 * "חיבור לטלגרם": two steps, a button that opens the bot with a one-time link, and polling
 * of the status every 3 seconds (paused in a hidden tab, stopped after 10 minutes or on
 * close) until the account is linked.
 */
function TelegramLinkDialog({ sendState, onLinked, onUnlinked, onClose }: DialogProps) {
  const { token, logout } = useAuth();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [state, dispatch] = useReducer(linkReducer, undefined, () =>
    initialLinkState(Date.now(), document.visibilityState === 'hidden'),
  );
  const stateRef = useRef(state);
  const onLinkedRef = useRef(onLinked);
  useEffect(() => {
    stateRef.current = state;
    onLinkedRef.current = onLinked;
  });
  const [unlinking, setUnlinking] = useState(false);

  // Poll the status while waiting; once now, then every 3 seconds.
  useEffect(() => {
    if (!token) return;
    let active = true;
    let busy = false;
    const poll = () => {
      const now = Date.now();
      dispatch({ type: 'TICK', now });
      if (busy || !shouldPoll(stateRef.current, now)) return;
      busy = true;
      getTelegramStatus(token)
        .then((result) => {
          if (active) dispatch({ type: 'STATUS', linked: result.linked, now: Date.now() });
        })
        .catch((err: unknown) => {
          if (active && err instanceof ApiError && err.status === 401) logout();
        })
        .finally(() => {
          busy = false;
        });
    };
    poll();
    const timer = setInterval(poll, POLL_INTERVAL_MS);
    const onVisibility = () => {
      const hidden = document.visibilityState === 'hidden';
      dispatch({ type: 'VISIBILITY', hidden });
      if (!hidden) setTimeout(poll, 0);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [token, logout]);

  // Linked: go on to send (once).
  useEffect(() => {
    if (state.phase === 'linked') onLinkedRef.current();
  }, [state.phase]);

  // Focus in, page scroll locked; on close, focus back to the button.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, []);

  async function openBot() {
    if (!token) return;
    // Open the tab now, in the click (a tab opened after the request would be blocked).
    const tab = window.open('', '_blank');
    dispatch({ type: 'OPEN_BOT' });
    try {
      const { url } = await createTelegramLink(token);
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      }
      dispatch({ type: 'TOKEN_OK', url, now: Date.now() });
    } catch (err) {
      tab?.close();
      if (err instanceof ApiError && err.status === 401) {
        logout();
        return;
      }
      dispatch({ type: 'TOKEN_FAILED' });
    }
  }

  async function unlink() {
    if (!token) return;
    setUnlinking(true);
    try {
      await unlinkTelegram(token);
      onUnlinked();
    } catch {
      setUnlinking(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Keys stay in this dialog (the schedule drawer behind it has its own handlers).
    event.stopPropagation();
    if (event.key === 'Escape') {
      onClose();
      return;
    }
    if (event.key !== 'Tab' || !panelRef.current) return;
    const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => el.offsetParent !== null,
    );
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (
      event.shiftKey &&
      (document.activeElement === first || document.activeElement === panelRef.current)
    ) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const linked = state.phase === 'linked';
  const statusText = linked
    ? sendState === 'sending'
      ? 'מחובר. שולח את הלוז…'
      : sendState === 'sent'
        ? 'מחובר. הלוז נשלח לטלגרם.'
        : sendState === 'failed'
          ? 'מחובר, אבל השליחה לא הצליחה. אפשר לנסות שוב מהכפתור ״הטיול מוכן״.'
          : 'מחובר'
    : linkStatusText(state);

  return createPortal(
    <div
      className="pd-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="pd-panel tg-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        dir="rtl"
        onKeyDown={handleKeyDown}
      >
        <button type="button" className="pd-close" aria-label="סגירה" onClick={onClose}>
          <CloseIcon size={20} />
        </button>
        <div className="tg-content">
          <h2 id={titleId} className="tg-title">
            חיבור לטלגרם
          </h2>
          <ol className="tg-steps">
            <li>לוחצים על הכפתור, והבוט ״יוני מדריך הטיולים״ נפתח בטלגרם.</li>
            <li>בטלגרם לוחצים ״Start״ (״התחל״). זהו, הלוז יישלח לבד.</li>
          </ol>

          {!linked && (
            <button
              type="button"
              className="btn btn-primary tg-open"
              disabled={state.phase === 'opening'}
              onClick={() => void openBot()}
            >
              פתח את הבוט בטלגרם
            </button>
          )}

          <p className={`tg-status${linked ? ' is-linked' : ''}`} role="status" aria-live="polite">
            {linked && <span className="tg-dot" aria-hidden="true" />}
            {statusText}
          </p>

          {!linked && state.url && (
            <p className="tg-fallback">
              הטלגרם לא נפתח?{' '}
              <a href={state.url} target="_blank" rel="noopener noreferrer">
                פתחו את הקישור
              </a>
            </p>
          )}

          {linked && (
            <div className="tg-linked-actions">
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                סגירה
              </button>
              <button
                type="button"
                className="tg-unlink"
                disabled={unlinking || sendState === 'sending'}
                onClick={() => void unlink()}
              >
                נתק טלגרם
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

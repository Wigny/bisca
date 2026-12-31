// @ts-check
/** @file Text chat between the people at a table: a button beside the microphone's, and a dialog with what was written. */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { MAX_MESSAGES, MAX_MESSAGE_LENGTH, readText } from '../online/chat.js';
import { t } from './i18n.js';
import { CloseButton } from './icons.jsx';

/** @typedef {import('../online/net.js').Connection} Connection */
/** @typedef {import('../online/chat.js').Message & { id: number, own: boolean }} Entry id: counts them, in order. */
/** @typedef {ReturnType<typeof useChat>} ChatState */

/** How long a new message shows while the chat is closed. After that, the button still counts it. */
const PREVIEW_MS = 6000;

/** Where there is room for the chat beside the table, which is then still played at. */
const BESIDE = matchMedia('(min-width: 60rem) and (min-height: 30rem)');

/** In pixels: how wide the chat is beside the table at first, at least, and how much more with each key. */
const WIDTH = { first: 320, least: 256, step: 16 };

/**
 * Holds the chat, for its messages to stay through the games of a table.
 * @param {string} name Of this person.
 */
export function useChat(name) {
  const [entries, setEntries] = useState(/** @type {Entry[]} */ ([]));
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [draft, setDraft] = useState('');
  const [width, setWidth] = useState(WIDTH.first);
  const count = useRef(0);
  /**
   * @param {import('../online/chat.js').Message} message
   * @param {boolean} own
   */
  const add = (message, own) => {
    const entry = { ...message, own, id: ++count.current };
    setEntries((before) => [...before, entry].slice(-MAX_MESSAGES));
  };
  return {
    entries,
    open,
    /** Of the messages that came while closed. */
    unread: open ? 0 : unread,
    /** What this person is writing, kept while closed. */
    draft,
    setDraft,
    /** Beside the table. */
    width,
    /** @param {number} next */
    setWidth: (next) => setWidth(Math.round(Math.max(WIDTH.least, Math.min(next, innerWidth * 0.4)))),
    /** @param {boolean} next */
    setOpen: (next) => {
      setOpen(next);
      setUnread(0);
    },
    /** @param {string} text */
    write: (text) => add({ name, text }, true),
    /**
     * @param {string} from The name of who sent it.
     * @param {string} sent
     */
    onSaid: (from, sent) => {
      try {
        add({ name: from, text: readText(sent) }, false);
        setUnread((n) => n + 1);
      } catch (error) {
        console.warn('Refused a message:', error);
      }
    },
    clear: () => {
      setEntries([]);
      setOpen(false);
      setUnread(0);
      setDraft('');
    },
  };
}

/**
 * @param {{ connection: Connection, chat: ChatState, alone: boolean }} props
 *   alone: whether nobody else is there to read, as what is written is not kept for who comes later.
 */
export function Chat({ connection, chat, alone }) {
  const { entries, open, unread, draft, width, setOpen, setDraft, setWidth } = chat;
  const beside = useBeside();
  const dialog = useRef(/** @type {HTMLDialogElement | null} */ (null));
  const input = useRef(/** @type {HTMLTextAreaElement | null} */ (null));
  const last = entries.at(-1);
  /** The latest message whose preview is over, or was not needed. */
  const [previewed, setPreviewed] = useState(last?.id ?? 0);
  const preview = !open && last && !last.own && last.id > previewed ? last : null;

  useEffect(() => {
    if (!last) return;
    if (open || last.own) return setPreviewed(last.id);
    const timer = setTimeout(() => setPreviewed(last.id), PREVIEW_MS);
    return () => clearTimeout(timer);
  }, [last?.id, open]);

  useLayoutEffect(() => {
    const opened = dialog.current;
    if (!open || !opened) return;
    if (beside) opened.show();
    else opened.showModal();
    // Not on a phone, whose keyboard would come up even for who only wants to read.
    if (matchMedia('(hover: hover) and (pointer: fine)').matches) input.current?.focus();
    return () => opened.close();
  }, [open, beside]);
  // On the whole page, as the table has the rest of it.
  useLayoutEffect(() => document.documentElement.style.setProperty('--chat-size', `${width}px`), [width]);

  const close = () => dialog.current?.close();
  // The dialog's content fills it, so a click on the dialog itself is on the backdrop.
  const closeOutside = (/** @type {MouseEvent} */ event) => event.target === dialog.current && close();
  // Browsers do so only for a dialog over the page.
  const closeOnEscape = (/** @type {KeyboardEvent} */ event) => event.key === 'Escape' && !event.isComposing && close();

  /** @param {Event} event */
  const submit = (event) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || alone) return;
    connection.say(text);
    chat.write(text);
    setDraft('');
  };

  const label = unread > 0 ? t('chatUnread', { count: unread }) : t('chat');
  return (
    <>
      <button class="chat-button" aria-label={label} title={label} aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 5h16v11h-9l-4 4v-4H4z" />
        </svg>
        {unread > 0 && <span class="unread">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {/* Always there, for screen readers to say what comes into it. */}
      <div role="status">
        {preview && (
          <button class="chat-preview" onClick={() => setOpen(true)}>
            <span dir="auto">
              <strong>{preview.name}</strong> {preview.text}
            </span>
          </button>
        )}
      </div>
      <dialog
        ref={dialog}
        class={`chat ${beside ? 'beside' : ''}`}
        aria-label={t('chat')}
        // Not when it only moved beside the table, or from there, as the window changed.
        onClose={() => dialog.current?.open || setOpen(false)}
        onClick={closeOutside}
        onKeyDown={closeOnEscape}
      >
        {beside && <Edge width={width} onResize={setWidth} />}
        <header>
          <h2>{t('chat')}</h2>
          <CloseButton onClick={close} />
        </header>
        {/* Laid out from its end, so that browsers keep the latest message in view, unless scrolled away from it. */}
        <div class="chat-log" role="log">
          <ol>
            {entries.map(({ id, name, text, own }) => (
              <li key={id} class={own ? 'own' : ''} dir="auto">
                {own ? <span class="sr-only">{t('you')}: </span> : <strong>{name}</strong>} {text}
              </li>
            ))}
          </ol>
          {(alone || entries.length === 0) && <p>{t(alone ? 'chatAlone' : 'chatEmpty')}</p>}
        </div>
        <form onSubmit={submit}>
          {/* Not an input, over whose keyboard Chrome on Android offers passwords, cards and addresses, even with autocomplete off. */}
          <textarea
            ref={input}
            rows={1}
            aria-label={t('message')}
            placeholder={t('message')}
            autocomplete="off"
            enterkeyhint="send"
            maxlength={MAX_MESSAGE_LENGTH}
            value={draft}
            onInput={(/** @type {{ currentTarget: HTMLTextAreaElement }} */ event) => setDraft(event.currentTarget.value)}
            onBeforeInput={(/** @type {InputEvent} */ event) => event.inputType === 'insertLineBreak' && submit(event)}
          />
          {/* It does not take the focus, which would close a phone's keyboard after each message. */}
          <button
            aria-label={t('send')}
            title={t('send')}
            disabled={!draft.trim() || alone}
            onMouseDown={(/** @type {MouseEvent} */ event) => event.preventDefault()}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 12L20 4l-5 16-3-7z" />
            </svg>
          </button>
        </form>
      </dialog>
    </>
  );
}

/** @returns {boolean} Whether the chat goes beside the table. */
function useBeside() {
  const [beside, setBeside] = useState(BESIDE.matches);
  useEffect(() => {
    const update = () => setBeside(BESIDE.matches);
    update();
    BESIDE.addEventListener('change', update);
    return () => BESIDE.removeEventListener('change', update);
  }, []);
  return beside;
}

/**
 * The edge between the table and the chat, to drag, or to move with the arrow keys.
 * @param {{ width: number, onResize: (width: number) => void }} props
 */
function Edge({ width, onResize }) {
  /** @param {KeyboardEvent} event */
  const onKeyDown = (event) => {
    const steps = { ArrowLeft: 1, ArrowRight: -1 }[event.key];
    if (steps) onResize(width + steps * WIDTH.step);
  };
  return (
    <div
      class="chat-edge"
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={t('chatWidth')}
      aria-valuenow={width}
      aria-valuemin={WIDTH.least}
      aria-valuemax={Math.round(innerWidth * 0.4)}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
      onPointerMove={(event) => event.currentTarget.hasPointerCapture(event.pointerId) && onResize(innerWidth - event.clientX)}
    />
  );
}

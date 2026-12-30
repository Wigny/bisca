// @ts-check
/** @file Text chat between the people in a room: a button beside the microphone's, and a panel at the top of the screen. */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { MAX_MESSAGES, MAX_MESSAGE_LENGTH, readMessage } from '../online/chat.js';
import { t } from './i18n.js';

/** @typedef {import('../online/net.js').Connection} Connection */
/** @typedef {import('../online/chat.js').Message & { id: number, own: boolean }} Entry id: counts them, in order. */
/** @typedef {ReturnType<typeof useChat>} ChatState */

/** How much of the page's height is hidden, in pixels, only by a keyboard: the bars of a browser are smaller. */
const KEYBOARD_MIN_H = 120;

/** How long a new message shows while the chat is closed. After that, the button still counts it. */
const PREVIEW_MS = 6000;

/**
 * Holds the chat above whoever runs the table, so that it stays when a guest takes over the room.
 * @param {string} name Of this person.
 */
export function useChat(name) {
  const [entries, setEntries] = useState(/** @type {Entry[]} */ ([]));
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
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
    name,
    entries,
    open,
    /** Of the messages that came while closed. */
    unread: open ? 0 : unread,
    /** @param {boolean} next */
    setOpen: (next) => {
      setOpen(next);
      setUnread(0);
    },
    /** @param {string} text */
    write: (text) => add({ name, text }, true),
    /**
     * @param {string} _id Of who sent it.
     * @param {string} sent
     */
    onSaid: (_id, sent) => {
      try {
        add(readMessage(sent), false);
        setUnread((n) => n + 1);
      } catch (error) {
        console.warn('Refused a message:', error);
      }
    },
    clear: () => {
      setEntries([]);
      setOpen(false);
      setUnread(0);
    },
  };
}

/**
 * @param {{ connection: Connection | null, chat: ChatState, alone: boolean }} props
 *   alone: whether nobody else is there to read, as what is written is not kept for who comes later.
 */
export function Chat({ connection, chat, alone }) {
  const { entries, open, unread, setOpen } = chat;
  const button = useRef(/** @type {HTMLButtonElement | null} */ (null));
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

  if (!connection || (alone && entries.length === 0)) return null;
  if (open) {
    const close = () => {
      setOpen(false);
      // Once the button is back.
      setTimeout(() => button.current?.focus());
    };
    return <Panel connection={connection} chat={chat} alone={alone} onClose={close} />;
  }
  const label = unread > 0 ? t('chatUnread', { count: unread }) : t('chat');
  return (
    <>
      <button ref={button} class="chat-button" aria-label={label} title={label} onClick={() => setOpen(true)}>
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
    </>
  );
}

/**
 * Not modal: the game goes on beside it. It is at the top so that neither the viewer's
 * hand nor a phone's keyboard, both at the bottom, meet it.
 * @param {{ connection: Connection, chat: ChatState, alone: boolean, onClose: () => void }} props
 */
function Panel({ connection, chat, alone, onClose }) {
  const [draft, setDraft] = useState('');
  const panel = useRef(/** @type {HTMLElement | null} */ (null));
  const input = useRef(/** @type {HTMLInputElement | null} */ (null));
  const keyboard = useAboveKeyboard(panel);

  // Not on a phone, whose keyboard would come up even for who only wants to read.
  useEffect(() => {
    if (matchMedia('(hover: hover) and (pointer: fine)').matches) input.current?.focus();
  }, []);

  /** @param {Event} event */
  const submit = (event) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || alone) return;
    connection.say(JSON.stringify({ name: chat.name, text }));
    chat.write(text);
    setDraft('');
  };

  return (
    <section
      ref={panel}
      class={`chat ${keyboard ? 'typing' : ''}`}
      role="dialog"
      aria-label={t('chat')}
      onKeyDown={(/** @type {KeyboardEvent} */ event) => event.key === 'Escape' && onClose()}
    >
      <header>
        <h2>{t('chat')}</h2>
        <button class="chat-close" aria-label={t('close')} title={t('close')} onClick={onClose}>
          ✕
        </button>
      </header>
      {/* Laid out from its end, so that browsers keep the latest message in view, unless scrolled away from it. */}
      <div class="chat-log" role="log">
        <ol>
          {chat.entries.map(({ id, name, text, own }) => (
            <li key={id} class={own ? 'own' : ''} dir="auto">
              {own ? <span class="sr-only">{t('you')}: </span> : <strong>{name}</strong>} {text}
            </li>
          ))}
        </ol>
        {(alone || chat.entries.length === 0) && <p>{t(alone ? 'chatAlone' : 'chatEmpty')}</p>}
      </div>
      <form onSubmit={submit}>
        <input
          ref={input}
          aria-label={t('message')}
          placeholder={t('message')}
          autocomplete="off"
          enterkeyhint="send"
          maxlength={MAX_MESSAGE_LENGTH}
          value={draft}
          onInput={(/** @type {{ currentTarget: HTMLInputElement }} */ event) => setDraft(event.currentTarget.value)}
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
    </section>
  );
}

/**
 * Fits an element in what a phone's keyboard leaves in view. Browsers lay the page
 * out as if the keyboard were not there, and only tell where it is here.
 * @param {{ current: HTMLElement | null }} ref
 * @returns {boolean} Whether there is a keyboard.
 */
function useAboveKeyboard(ref) {
  const [keyboard, setKeyboard] = useState(false);
  useLayoutEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const fit = () => {
      // Someone who zoomed in sees less of the page too, but with no keyboard over it.
      const zoomed = view.scale > 1;
      const height = view.height * view.scale;
      setKeyboard(document.documentElement.clientHeight - height > KEYBOARD_MIN_H);
      ref.current?.style.setProperty('--view-h', `${height}px`);
      ref.current?.style.setProperty('--view-top', `${zoomed ? 0 : view.offsetTop}px`);
    };
    fit();
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    return () => {
      view.removeEventListener('resize', fit);
      view.removeEventListener('scroll', fit);
    };
  }, []);
  return keyboard;
}

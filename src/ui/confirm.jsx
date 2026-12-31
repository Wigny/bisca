// @ts-check
/** @file Asks before something that cannot be undone. */
import { useEffect, useRef } from 'preact/hooks';

/**
 * @param {object} props
 * @param {number} props.asked Counts the times to ask: it opens whenever this changes.
 * @param {string} props.title
 * @param {string} props.text What it means for the others.
 * @param {string} props.no
 * @param {string} props.yes
 * @param {() => void} props.onYes
 */
export function Confirm({ asked, title, text, no, yes, onYes }) {
  const dialog = useRef(/** @type {HTMLDialogElement | null} */ (null));
  const before = useRef(asked);
  useEffect(() => {
    if (asked !== before.current && !dialog.current?.open) dialog.current?.showModal();
    before.current = asked;
  }, [asked]);
  const close = () => dialog.current?.close();
  const choose = () => {
    // It may stay on the page, for another time.
    close();
    onYes();
  };
  return (
    <dialog ref={dialog} class="quit" aria-label={title}>
      <h2>{title}</h2>
      <p>{text}</p>
      <button onClick={close}>{no}</button>
      <button class="secondary" onClick={choose}>
        {yes}
      </button>
    </dialog>
  );
}

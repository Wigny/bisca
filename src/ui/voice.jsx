// @ts-check
/** @file Voice chat between the people at a table: a button for one's own microphone, and the others' voices. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from './i18n.js';

/** @typedef {import('../online/net.js').Connection} Connection */
/** @typedef {Readonly<Record<string, MediaStream>>} Voices By the id of each person. */

/**
 * Keeps the voices that arrive.
 * @returns {[Voices, (id: string, stream: MediaStream) => void]} The voices, and what to call with a new one.
 */
export function useVoices() {
  const [voices, setVoices] = useState(/** @type {Voices} */ ({}));
  return [voices, (id, stream) => setVoices((others) => ({ ...others, [id]: stream }))];
}

/**
 * The microphone is asked for only when first turned on. Turning it off mutes it,
 * so that it can be turned on again at once; leaving the table releases it.
 * @param {{ connection: Connection | null, voices: Voices }} props
 */
export function Voice({ connection, voices }) {
  const microphone = useRef(/** @type {MediaStream | null} */ (null));
  const left = useRef(false);
  const connected = useRef(connection);
  connected.current = connection;
  const [on, setOn] = useState(false);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(
    () => () => {
      left.current = true;
      connected.current?.talk(null);
      release(microphone.current);
    },
    [],
  );

  const turnOn = async () => {
    setAsking(true);
    setFailed(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (left.current) return release(stream);
      microphone.current = stream;
      connection?.talk(stream);
      setOn(true);
    } catch {
      setFailed(true);
    }
    setAsking(false);
  };

  const toggle = () => {
    if (!microphone.current) return turnOn();
    for (const track of microphone.current.getAudioTracks()) track.enabled = !on;
    setOn(!on);
  };

  const label = t(on ? 'microphoneOff' : 'microphoneOn');
  return (
    <>
      {Object.entries(voices).map(([id, stream]) => (
        <Speaker key={id} stream={stream} />
      ))}
      {connection && (
        <button
          class={`voice-button ${on ? 'on' : ''}`}
          disabled={asking}
          aria-label={label}
          title={label}
          onClick={toggle}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
            {!on && <path d="M4 4l16 16" />}
          </svg>
        </button>
      )}
      {failed && (
        <p class="voice-failed" role="alert">
          {t('microphoneFailed')}
        </p>
      )}
    </>
  );
}

/** @param {MediaStream | null} stream */
const release = (stream) => stream?.getTracks().forEach((track) => track.stop());

/**
 * Plays a voice. Browsers may refuse to until the person clicks on the page.
 * @param {{ stream: MediaStream }} props
 */
function Speaker({ stream }) {
  const ref = useRef(/** @type {HTMLAudioElement | null} */ (null));
  useEffect(() => {
    const audio = ref.current;
    if (!audio) return;
    const play = () => audio.play().then(() => removeEventListener('click', play), () => {});
    audio.srcObject = stream;
    addEventListener('click', play);
    play();
    return () => removeEventListener('click', play);
  }, [stream]);
  return <audio ref={ref}></audio>;
}

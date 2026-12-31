// @ts-check
/** @file The small drawings on buttons, all in the same line. Whatever they say is also in words. */
import { t } from './i18n.js';

const PATHS = {
  back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6L6 18',
  edit: 'M4 20l1-5L16 4l4 4L9 19zM13.5 6.5l4 4',
  friends: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.5c2.2.9 3.5 2.9 3.5 5.5',
  computer: 'M4 5h16v11H4zM9 20h6M12 16v4',
  learn: 'M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14',
  open: 'M12 5v14M5 12h14',
  next: 'M9 5l7 7-7 7',
  share: 'M12 15V4M8 7.5L12 3.5l4 4M5 12v8h14v-8',
  swap: 'M4 8h15l-4-4M20 16H5l4 4',
  ready: 'M5 12.5l4.5 4.5L19 7.5',
};

/** @param {{ name: keyof typeof PATHS }} props */
export function Icon({ name }) {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Closes what is on paper. @param {{ onClick: () => void }} props */
export const CloseButton = ({ onClick }) => (
  <button class="close" aria-label={t('close')} title={t('close')} onClick={onClick}>
    <Icon name="close" />
  </button>
);

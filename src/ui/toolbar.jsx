// @ts-check
/** @file The row of buttons in the top left corner, on every screen: the rules first, and then what the screen adds. */
import { Help } from './help.jsx';

/** @param {{ children?: import('preact').ComponentChildren }} props children: more buttons, with whatever each opens. */
export function Toolbar({ children }) {
  return (
    <div class="toolbar">
      <Help />
      {children}
    </div>
  );
}

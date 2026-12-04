import type { ReactNode } from 'react';

/**
 * The top-edge stack of the World screen (Req 58.4): the Portrait_Bar, then the
 * notification letters directly below it, then other notices. The stack is one flex
 * column, so letters and portrait frames never overlap. The stack itself takes no clicks;
 * the frames and the letters do.
 */
export function WorldTop({
  portraits,
  letters,
  notices,
}: {
  portraits: ReactNode;
  letters: ReactNode;
  notices: ReactNode;
}) {
  return (
    <div className="world-top">
      {portraits}
      {letters}
      {notices}
    </div>
  );
}

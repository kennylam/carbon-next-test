/**
 * Copyright notice that must survive.
 */

import { useFeatureFlag } from '@carbon/react';

/**
 * Doc comment. Its many ` * ` lines once made recast guess an indent of 1
 * for the reprinted function body:
 *
 * an explicit autoAlign wins,
 * else the enable-v12-autoalign flag,
 * which v12 turns on.
 */
export const useAutoAlign = (autoAlign?: boolean): boolean => {
  const enableAutoAlign = useFeatureFlag('enable-v12-autoalign');

  return autoAlign ?? enableAutoAlign;
};

export function Menu({ items }) {
  const v12 = useFeatureFlag('enable-v12-overflowmenu');
  return (
    <ul>
      {v12 ? (
        <li className="v12">{items.length}</li>
      ) : (
        <li className="v11">{items.length}</li>
      )}
    </ul>
  );
}

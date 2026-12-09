/**
 * Copyright notice that must survive.
 */

/**
 * Doc comment. Its many ` * ` lines once made recast guess an indent of 1
 * for the reprinted function body:
 *
 * an explicit autoAlign wins,
 * else the enable-v12-autoalign flag,
 * which v12 turns on.
 */
export const useAutoAlign = (autoAlign?: boolean): boolean => {
  return autoAlign ?? true;
};

export function Menu({ items }) {
  return (
    <ul>
      <li className="v12">{items.length}</li>
    </ul>
  );
}

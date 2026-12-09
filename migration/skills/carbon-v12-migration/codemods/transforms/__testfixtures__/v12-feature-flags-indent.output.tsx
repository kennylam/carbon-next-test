/**
 * Licence header that must survive.
 *
 * It is long, so most indented lines in this file are comment lines, and
 * recast would guess an indent of 1 for the reprinted function body.
 */

/**
 * An explicit autoAlign wins; else the enable-v12-autoalign flag, which v12
 * turns on.
 */
export const useAutoAlign = (autoAlign?: boolean): boolean => {
  return autoAlign ?? true;
};

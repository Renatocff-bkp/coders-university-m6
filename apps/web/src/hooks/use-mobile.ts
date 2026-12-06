import { useMediaQuery } from './use-media-query';

const MOBILE_BREAKPOINT = 768;

/** Abaixo de 768px a sidebar vira `Sheet`. */
export function useIsMobile(): boolean {
  return useMediaQuery(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);
}

/** The subset of the design-kit bridge (`window.trek`) this plugin uses. */
export interface TrekHostContext {
  /** The host sends ids as strings (or null outside a trip). */
  tripId?: string | number | null;
  userId?: string | number | null;
  locale?: string;
  dir?: 'ltr' | 'rtl';
  viewport?: {
    /** TREK sends `'phone'` or `'desktop'`. */
    formFactor?: string;
    [key: string]: unknown;
  };
  formats?: {
    locale?: string;
    currency?: string;
    /** TREK sends `'metric'` or `'imperial'`. */
    distanceUnit?: string;
    [key: string]: unknown;
  };
}

export interface TrekBridge {
  onContext(cb: (ctx: TrekHostContext) => void): () => void;
  invoke(sub: string, opts?: { method?: string; body?: unknown }): Promise<unknown>;
  /** Whether the frame is on screen (another TREK tab or the app in the background hides it). */
  isVisible?(): boolean;
  onVisibility?(cb: (visible: boolean) => void): () => void;
  session: {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<unknown>;
    remove(key: string): Promise<unknown>;
  };
}

declare global {
  interface Window {
    trek: TrekBridge;
  }
  var trek: TrekBridge;
}

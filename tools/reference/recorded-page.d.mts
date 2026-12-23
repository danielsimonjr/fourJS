/** The JSON file that a page imports from `recorded/`. */
export interface PageRecording {
  page: string;
  source: string;
  values: object;
}

/** One value on its way to the recorder. */
export interface RecordedEntry {
  page: string;
  name: string;
  label?: string;
  index?: number;
  data: unknown;
}

/**
 * Read a named value. In a recording run, `live` supplies it. The result is a
 * promise only when `live` returns one.
 */
export interface ReadPage {
  <T>(name: string, live: () => Promise<T>): Promise<T>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  <T = any>(name: string, live?: () => T): T;
}

/** Open the recording that a page imported. */
export function recordedPage(
  data: PageRecording,
  send?: (entry: RecordedEntry) => void,
): ReadPage & {
  /** Open one named group whose labels return their values in recorded order. */
  inOrder(name: string): ReadPage;
};

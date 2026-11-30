/**
 * Wraps text of unknown direction (an Arabic name inside an English sentence, or the other way
 * round) in Unicode first-strong isolates, so the words and numbers around it keep their order:
 * without it "Added احمد الراشد (04529)." shows as "Added (04529) احمد الراشد.".
 */
export function isolate(text: string): string {
  return `\u2068${text}\u2069`;
}

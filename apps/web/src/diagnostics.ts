/**
 * The two facts a report can carry that a drummer cannot type: which screen
 * they were on before they opened the report, and the last error the crash
 * screen caught. Kept in this module, in memory, for the life of the page;
 * nothing here is stored or sent anywhere except inside a report the person
 * chose to send. Screen names are words, never a private chart's contents:
 * a catalogue chart is named by its title, a chart of your own is "one of
 * your own charts". An error message is kept as the engraver wrote it, and
 * the engraver's messages name a drum id or a duration string from the chart
 * that failed, never a title or a note; a future throw that interpolates
 * more than that belongs in review before it lands here.
 */
let lastScreen = "";
let lastChart = "";
let lastError = "";

export function noteScreen(screen: string, chart = ""): void {
  lastScreen = screen;
  lastChart = chart;
}

export function noteError(error: unknown): void {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  lastError = text.slice(0, 600);
}

export function diagnostics(): { screen: string; chart: string; error: string } {
  return { screen: lastScreen, chart: lastChart, error: lastError };
}

/** For tests. */
export function resetDiagnostics(): void {
  lastScreen = lastChart = lastError = "";
}

/**
 * Saves data as a JSON file through a temporary link, the only way a web page
 * can offer a download. Used by Download my data on the account screen and by
 * the one offer to keep a copy in the library (M3-22).
 */
export function saveJson(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The file's name, the same from either place, so a student keeps one kind of file. */
export const DATA_FILE_NAME = "barline-data.json";

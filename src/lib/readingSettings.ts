export function readSetting<T>(key: string): T | undefined {
  try {
    const value = localStorage.getItem(`md-studio:${key}`);
    return value ? JSON.parse(value) as T : undefined;
  } catch {
    return undefined;
  }
}

export function writeSetting(key: string, value: unknown) {
  try {
    localStorage.setItem(`md-studio:${key}`, JSON.stringify(value));
  } catch {
    // Reading still works when storage is unavailable.
  }
}

export function documentFingerprint(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  }
  return (hash >>> 0).toString(36);
}

export interface ReadingPosition {
  heading?: string;
  offset: number;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value.trim());
}

export function toDeterministicUuid(seed: string): string {
  const fnv = (str: string, init: number) => {
    let h = init >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  };
  const h1 = fnv(seed, 2166136261);
  const h2 = fnv(`a:${seed}`, 2166136261);
  const h3 = fnv(`b:${seed}`, 2166136261);
  const h4 = fnv(`c:${seed}`, 2166136261);
  const hex = `${h1}${h2}${h3}${h4}`;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function createRandomUuid(fallbackSeed?: string): string {
  if (
    typeof globalThis !== 'undefined' &&
    typeof globalThis.crypto?.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  return toDeterministicUuid(
    fallbackSeed || `qalam-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
}

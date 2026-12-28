const read = new WeakMap<File, Promise<Uint8Array>>();

/** One import looks at the same file several times; every look shares one copy, and so one decoded backup. */
export function backupFileBytes(file: File): Promise<Uint8Array> {
  const known = read.get(file);
  if (known) return known;
  const bytes = file.arrayBuffer().then((buffer) => new Uint8Array(buffer));
  read.set(file, bytes);
  bytes.catch(() => read.delete(file));
  return bytes;
}

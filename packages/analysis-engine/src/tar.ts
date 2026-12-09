/**
 * Minimal streaming tar reader (ustar, pax and GNU long names) for repository archives.
 *
 * It reads from any async byte source, never touches the file system and never materializes the
 * archive: an entry's content is buffered only when the caller asks for it and it fits the caller's
 * size limit; everything else is skipped block by block. Symbolic and hard links are reported as
 * entries without content and are never followed.
 */

export type TarEntryType = 'file' | 'directory' | 'symlink' | 'hardlink' | 'other';

export type TarHeader = {
  /** Path exactly as stored in the archive — untrusted. */
  path: string;
  type: TarEntryType;
  size: number;
};

export type TarEntry = TarHeader & {
  /** Present only when `select` returned true and the entry is a file within `maxContentBytes`. */
  content: Buffer | null;
};

export type TarReadOptions = {
  /** Which file entries to read into memory. Others are skipped without buffering. */
  select?: (header: TarHeader) => boolean;
  /** Upper bound of a buffered entry. Larger selected entries are yielded with `content: null`. */
  maxContentBytes: number;
  /** Upper bound of all bytes read from the (decompressed) stream. */
  maxTotalBytes: number;
  maxEntries: number;
};

export type ArchiveLimit = 'ARCHIVE_TOO_LARGE' | 'TOO_MANY_ENTRIES';

export class ArchiveLimitError extends Error {
  constructor(public readonly limit: ArchiveLimit) {
    super(`Archive limit exceeded: ${limit}`);
    this.name = 'ArchiveLimitError';
  }
}

export class ArchiveFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArchiveFormatError';
  }
}

const BLOCK = 512;
/** Extended headers (pax records, GNU long names) are small; anything bigger is hostile. */
const MAX_EXTENSION_BYTES = 1024 * 1024;

/** Pull-based reader over an async chunk source with a hard cap on consumed bytes. */
class ByteReader {
  private chunks: Buffer[] = [];
  private buffered = 0;
  private consumed = 0;
  private done = false;
  private readonly iterator: AsyncIterator<Uint8Array>;

  constructor(
    source: AsyncIterable<Uint8Array>,
    private readonly maxTotalBytes: number,
  ) {
    this.iterator = source[Symbol.asyncIterator]();
  }

  private async fill(): Promise<boolean> {
    if (this.done) return false;
    const next = await this.iterator.next();
    if (next.done) {
      this.done = true;
      return false;
    }
    const chunk = Buffer.isBuffer(next.value) ? next.value : Buffer.from(next.value.buffer, next.value.byteOffset, next.value.byteLength);
    if (chunk.length > 0) {
      this.chunks.push(chunk);
      this.buffered += chunk.length;
    }
    return true;
  }

  private account(bytes: number): void {
    this.consumed += bytes;
    if (this.consumed > this.maxTotalBytes) throw new ArchiveLimitError('ARCHIVE_TOO_LARGE');
  }

  /** Exactly `length` bytes, or null when the stream ended first. */
  async read(length: number): Promise<Buffer | null> {
    while (this.buffered < length) {
      if (!(await this.fill())) return null;
    }
    this.account(length);
    const first = this.chunks[0];
    if (first && first.length >= length) {
      const out = first.subarray(0, length);
      if (first.length === length) this.chunks.shift();
      else this.chunks[0] = first.subarray(length);
      this.buffered -= length;
      return out;
    }
    const all = Buffer.concat(this.chunks, this.buffered);
    this.chunks = all.length > length ? [all.subarray(length)] : [];
    this.buffered -= length;
    return all.subarray(0, length);
  }

  /** Discards `length` bytes without keeping them. Returns false when the stream ended first. */
  async skip(length: number): Promise<boolean> {
    let remaining = length;
    while (remaining > 0) {
      if (this.buffered === 0 && !(await this.fill())) return false;
      const first = this.chunks[0];
      if (!first) continue;
      const take = Math.min(first.length, remaining);
      this.account(take);
      if (take === first.length) this.chunks.shift();
      else this.chunks[0] = first.subarray(take);
      this.buffered -= take;
      remaining -= take;
    }
    return true;
  }

  async close(): Promise<void> {
    this.done = true;
    await this.iterator.return?.();
  }
}

function text(block: Buffer, start: number, length: number): string {
  let end = start;
  const limit = start + length;
  while (end < limit && block[end] !== 0) end += 1;
  return block.toString('utf8', start, end);
}

function numeric(block: Buffer, start: number, length: number): number {
  const first = block[start] ?? 0;
  // GNU base-256 encoding for values that do not fit the octal field.
  if (first & 0x80) {
    let value = first & 0x7f;
    for (let i = start + 1; i < start + length; i += 1) value = value * 256 + (block[i] ?? 0);
    return value;
  }
  const raw = text(block, start, length).trim();
  if (raw === '') return 0;
  if (!/^[0-7]+$/.test(raw)) throw new ArchiveFormatError('Invalid numeric field in a tar header.');
  return Number.parseInt(raw, 8);
}

function verifyChecksum(block: Buffer): void {
  const expected = numeric(block, 148, 8);
  let sum = 0;
  for (let i = 0; i < BLOCK; i += 1) sum += i >= 148 && i < 156 ? 32 : (block[i] ?? 0);
  if (sum !== expected) throw new ArchiveFormatError('Tar header checksum mismatch.');
}

function entryType(flag: number): TarEntryType {
  switch (flag) {
    case 0:
    case 48: // '0'
    case 55: // '7' contiguous file
      return 'file';
    case 53: // '5'
      return 'directory';
    case 50: // '2'
      return 'symlink';
    case 49: // '1'
      return 'hardlink';
    default:
      return 'other';
  }
}

/** Parses pax extended header records: `<length> <key>=<value>\n`. */
function parsePax(data: Buffer): Map<string, string> {
  const records = new Map<string, string>();
  let offset = 0;
  while (offset < data.length) {
    const space = data.indexOf(32, offset);
    if (space === -1) break;
    const length = Number.parseInt(data.toString('ascii', offset, space), 10);
    if (!Number.isInteger(length) || length <= 0 || offset + length > data.length) break;
    const record = data.toString('utf8', space + 1, offset + length - 1);
    const equals = record.indexOf('=');
    if (equals > 0) records.set(record.slice(0, equals), record.slice(equals + 1));
    offset += length;
  }
  return records;
}

const padded = (size: number) => Math.ceil(size / BLOCK) * BLOCK;

/** Yields the entries of a tar stream in archive order. */
export async function* readTar(source: AsyncIterable<Uint8Array>, options: TarReadOptions): AsyncGenerator<TarEntry> {
  const reader = new ByteReader(source, options.maxTotalBytes);
  let entries = 0;
  let pendingPath: string | null = null;
  let pendingSize: number | null = null;
  let globalPath: string | null = null;

  try {
    for (;;) {
      const block = await reader.read(BLOCK);
      if (!block) return;
      // The archive ends with zero blocks.
      if (block.every((byte) => byte === 0)) return;
      verifyChecksum(block);

      const flag = block[156] ?? 0;
      const headerSize = numeric(block, 124, 12);
      if (!Number.isSafeInteger(headerSize) || headerSize < 0) throw new ArchiveFormatError('Invalid entry size in a tar header.');

      // Extension records that describe the entry that follows.
      if (flag === 120 /* x */ || flag === 103 /* g */ || flag === 76 /* L */ || flag === 75 /* K */) {
        if (headerSize > MAX_EXTENSION_BYTES) throw new ArchiveFormatError('Oversized tar extension header.');
        const data = await reader.read(padded(headerSize));
        if (!data) throw new ArchiveFormatError('Truncated tar archive.');
        const body = data.subarray(0, headerSize);
        if (flag === 76) pendingPath = text(body, 0, body.length);
        else if (flag === 120 || flag === 103) {
          const records = parsePax(body);
          const path = records.get('path');
          const size = records.get('size');
          if (flag === 103) {
            // Global headers only carry comments in git archives; a global path would apply to every entry.
            if (path !== undefined) globalPath = path;
          } else {
            if (path !== undefined) pendingPath = path;
            if (size !== undefined && /^\d+$/.test(size)) pendingSize = Number.parseInt(size, 10);
          }
        }
        continue;
      }

      entries += 1;
      if (entries > options.maxEntries) throw new ArchiveLimitError('TOO_MANY_ENTRIES');

      const prefix = text(block, 345, 155);
      const name = text(block, 0, 100);
      const path = pendingPath ?? globalPath ?? (prefix ? `${prefix}/${name}` : name);
      const type = entryType(flag);
      const size = type === 'file' ? (pendingSize ?? headerSize) : 0;
      // Only regular files carry data; a link or directory that declares a size is skipped as declared.
      const dataSize = type === 'file' ? size : headerSize;
      pendingPath = null;
      pendingSize = null;
      if (!Number.isSafeInteger(size)) throw new ArchiveFormatError('Invalid entry size in a tar header.');

      const header: TarHeader = { path, type, size };
      const wanted = type === 'file' && size <= options.maxContentBytes && (options.select?.(header) ?? false);
      let content: Buffer | null = null;
      if (wanted) {
        const data = await reader.read(padded(dataSize));
        if (!data) throw new ArchiveFormatError('Truncated tar archive.');
        // Copy: the slice would otherwise pin the reader's larger chunk in memory.
        content = Buffer.from(data.subarray(0, size));
      } else if (dataSize > 0 && !(await reader.skip(padded(dataSize)))) {
        throw new ArchiveFormatError('Truncated tar archive.');
      }
      yield { ...header, content };
    }
  } finally {
    await reader.close();
  }
}

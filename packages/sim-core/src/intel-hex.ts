// [Diubah oleh Gemini - 2026-11-29] Parser Intel HEX untuk memuat flash ATmega328P (32 KB) — aman terhadap noUncheckedIndexedAccess

export const ATMEGA328P_FLASH_BYTES = 32 * 1024; // 32 KB (16384 words)

export class IntelHexError extends Error {
  readonly line?: number;

  constructor(message: string, line?: number) {
    super(line !== undefined ? `Intel HEX line ${line}: ${message}` : `Intel HEX: ${message}`);
    this.name = "IntelHexError";
    this.line = line;
  }
}

export interface ParsedIntelHex {
  /** Raw flash bytes (length = flashSizeBytes). */
  bytes: Uint8Array;
  /** 16-bit AVR program words view over `bytes` (little-endian). */
  words: Uint16Array;
  /** Highest written byte address (approximate program byte size). */
  sizeBytes: number;
}

/**
 * Parse an Intel HEX string into AVR program memory.
 * Supports record types 00 (data), 01 (EOF), 02 (extended segment address),
 * 03/05 (start address - ignored), and 04 (extended linear address).
 */
export function parseIntelHex(
  hexText: string,
  flashSizeBytes: number = ATMEGA328P_FLASH_BYTES,
): ParsedIntelHex {
  if (typeof hexText !== "string" || hexText.trim().length === 0) {
    throw new IntelHexError("HEX input is empty");
  }

  if (flashSizeBytes <= 0 || flashSizeBytes % 2 !== 0) {
    throw new IntelHexError("flashSizeBytes must be a positive even integer");
  }

  const bytes = new Uint8Array(flashSizeBytes);
  const lines = hexText.split(/\r?\n/);

  let baseAddress = 0;
  let seenEof = false;
  let maxAddress = 0;
  let recordCount = 0;

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNum = idx + 1;
    const raw = (lines[idx] ?? "").trim();
    if (raw.length === 0) {
      continue;
    }

    if (!raw.startsWith(":")) {
      throw new IntelHexError("record must start with ':'", lineNum);
    }

    const payload = raw.slice(1);
    if (payload.length < 10 || payload.length % 2 !== 0) {
      throw new IntelHexError("invalid record length", lineNum);
    }
    if (!/^[0-9a-fA-F]+$/.test(payload)) {
      throw new IntelHexError("record contains non-hex characters", lineNum);
    }

    const byteCount = parseInt(payload.slice(0, 2), 16);
    const expectedChars = (byteCount + 5) * 2; // count(1) + addr(2) + type(1) + data(N) + checksum(1)
    if (payload.length !== expectedChars) {
      throw new IntelHexError(
        `expected ${expectedChars} hex chars for ${byteCount} data bytes, got ${payload.length}`,
        lineNum,
      );
    }

    const addrHigh = parseInt(payload.slice(2, 4), 16);
    const addrLow = parseInt(payload.slice(4, 6), 16);
    const address = (addrHigh << 8) | addrLow;
    const recordType = parseInt(payload.slice(6, 8), 16);

    let sum = byteCount + addrHigh + addrLow + recordType;
    const dataBytes = new Uint8Array(byteCount);
    for (let i = 0; i < byteCount; i++) {
      const b = parseInt(payload.slice(8 + i * 2, 10 + i * 2), 16);
      dataBytes[i] = b;
      sum += b;
    }
    const checksum = parseInt(payload.slice(8 + byteCount * 2, 10 + byteCount * 2), 16);
    sum = (sum + checksum) & 0xff;
    if (sum !== 0) {
      throw new IntelHexError("checksum mismatch", lineNum);
    }

    recordCount++;

    switch (recordType) {
      case 0x00: {
        // Data record
        const start = baseAddress + address;
        const end = start + byteCount;
        if (end > flashSizeBytes) {
          throw new IntelHexError(
            `address range 0x${start.toString(16)}..0x${end.toString(16)} exceeds flash size ${flashSizeBytes}`,
            lineNum,
          );
        }
        bytes.set(dataBytes, start);
        if (end > maxAddress) {
          maxAddress = end;
        }
        break;
      }
      case 0x01: {
        // End of file
        seenEof = true;
        break;
      }
      case 0x02: {
        // Extended Segment Address
        if (byteCount !== 2) {
          throw new IntelHexError("extended segment address record must have 2 bytes", lineNum);
        }
        baseAddress = (((dataBytes[0] ?? 0) << 8) | (dataBytes[1] ?? 0)) << 4;
        break;
      }
      case 0x04: {
        // Extended Linear Address
        if (byteCount !== 2) {
          throw new IntelHexError("extended linear address record must have 2 bytes", lineNum);
        }
        baseAddress = (((dataBytes[0] ?? 0) << 8) | (dataBytes[1] ?? 0)) << 16;
        break;
      }
      case 0x03:
      case 0x05: {
        // Start Segment / Start Linear Address (not needed for AVR flash loading)
        break;
      }
      default: {
        throw new IntelHexError(`unsupported record type 0x${recordType.toString(16)}`, lineNum);
      }
    }

    if (seenEof) {
      break;
    }
  }

  if (recordCount === 0) {
    throw new IntelHexError("no valid Intel HEX records found");
  }
  if (!seenEof) {
    throw new IntelHexError("missing EOF record (:00000001FF)");
  }

  return {
    bytes,
    words: new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2),
    sizeBytes: maxAddress,
  };
}

/**
 * Helper to encode raw AVR program bytes into an Intel HEX string (handy for tests/fixtures).
 */
export function encodeIntelHex(programBytes: Uint8Array, bytesPerLine: number = 16): string {
  const lines: string[] = [];
  for (let addr = 0; addr < programBytes.length; addr += bytesPerLine) {
    const len = Math.min(bytesPerLine, programBytes.length - addr);
    const addrHi = (addr >> 8) & 0xff;
    const addrLo = addr & 0xff;
    let sum = len + addrHi + addrLo + 0x00;
    let line =
      ":" +
      len.toString(16).padStart(2, "0") +
      addr.toString(16).padStart(4, "0") +
      "00";
    for (let i = 0; i < len; i++) {
      const b = programBytes[addr + i] ?? 0;
      sum += b;
      line += b.toString(16).padStart(2, "0");
    }
    const checksum = (-sum) & 0xff;
    line += checksum.toString(16).padStart(2, "0");
    lines.push(line.toUpperCase());
  }
  lines.push(":00000001FF");
  return lines.join("\n") + "\n";
}

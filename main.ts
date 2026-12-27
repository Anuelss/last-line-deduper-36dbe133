// Last-Line Deduper: keep each distinct line at its last occurrence.
//
// The file is walked backwards line by line. The first time a line is met
// from the end is its last occurrence, so that copy is kept and every
// earlier copy is dropped. Kept lines are moved together in place at the
// tail of the buffer, which leaves them in the order of their last
// occurrences with no second output buffer.
//
// Lines live in a custom open addressing table. Every byte of a line is
// hashed, in four byte chunks: sampling only the start, middle and end
// lets structured lines that differ elsewhere share one hash and pile
// into a single probe cluster. Lines of up to four bytes pack exactly
// into their hash, and a stored length check keeps a longer line whose
// hash happens to match from being taken for such a short line. Every
// other hash match is confirmed by comparing the lines chunk by chunk,
// so crafted hash collisions can only cost time, never correctness.
// All work is on raw bytes: no decoding, so unicode, a byte order mark
// and unusual line separator characters pass through byte exactly.
// Only LF ends a line.

const { readdirSync, readFileSync, writeFileSync } = require("node:fs");

const inputDir: string = process.env.MAKEFUN_INPUT_DIR || "/input";
const outputDir: string = process.env.MAKEFUN_OUTPUT_DIR || "/output";

const names: string[] = readdirSync(inputDir);
let name: string = names[0];
for (let i = 0; i < names.length; i++) {
  if (names[i].endsWith(".in")) {
    name = names[i];
    break;
  }
}
const outName: string = name.endsWith(".in") ? name.slice(0, -3) + ".out" : name + ".out";

let buf: Buffer = readFileSync(inputDir + "/" + name);
let n: number = buf.length;

// The brief promises one trailing LF. Stay correct if it is missing by
// appending one; an empty input stays empty.
if (n > 0 && buf[n - 1] !== 10) {
  const grown: Buffer = Buffer.allocUnsafe(n + 1);
  buf.copy(grown, 0);
  grown[n] = 10;
  buf = grown;
  n++;
}

if (n === 0) {
  writeFileSync(outputDir + "/" + outName, buf);
} else {
  // Table sized from the file size: lines average several bytes, and the
  // table grows if the distinct count ever pushes the load too high.
  let cap: number = 1024;
  while (cap < (n >> 2) && cap < 4194304) cap <<= 1;
  let mask: number = cap - 1;
  let starts: Int32Array = new Int32Array(cap); // start + 1, zero means empty
  let hashes: Int32Array = new Int32Array(cap);
  let lens: Int32Array = new Int32Array(cap);
  let count: number = 0;

  let writePos: number = n;
  let end: number = n - 1; // index of the LF ending the current line

  while (end >= 0) {
    let start: number = end;
    while (start > 0 && buf[start - 1] !== 10) start--;
    const len: number = end - start;

    // Hash the line. first and last hold the four byte packs at both
    // ends for lines of five to eight bytes, where they cover the line.
    let h: number;
    let first: number = 0;
    let last: number = 0;
    if (len <= 4) {
      // Pack the bytes exactly. The finalizer is bijective, so with the
      // length check below, an equal hash means an equal line.
      h = 0;
      for (let i = len - 1; i >= 0; i--) h = (h << 8) | buf[start + i];
      h ^= h >>> 16;
      h = Math.imul(h, 0x7feb352d);
      h ^= h >>> 15;
    } else if (len <= 8) {
      first = buf[start] | (buf[start + 1] << 8) | (buf[start + 2] << 16) | (buf[start + 3] << 24);
      last = buf[end - 4] | (buf[end - 3] << 8) | (buf[end - 2] << 16) | (buf[end - 1] << 24);
      h = Math.imul(first ^ len, 0x9e3779b1);
      h = Math.imul(h ^ last, 0x85ebca6b);
      h ^= h >>> 13;
      h = Math.imul(h, 0xc2b2ae35);
      h ^= h >>> 15;
    } else {
      h = len;
      let i: number = 0;
      for (; i + 4 <= len; i += 4) {
        const w: number =
          buf[start + i] | (buf[start + i + 1] << 8) | (buf[start + i + 2] << 16) | (buf[start + i + 3] << 24);
        h = Math.imul(h ^ w, 0x9e3779b1);
      }
      for (; i < len; i++) h = Math.imul(h ^ buf[start + i], 0x85ebca6b);
      h ^= h >>> 15;
      h = Math.imul(h, 0xc2b2ae35);
      h ^= h >>> 13;
    }

    // Probe the table.
    let idx: number = h & mask;
    let duplicate: boolean = false;
    for (;;) {
      const stored: number = starts[idx];
      if (stored === 0) break;
      if (hashes[idx] === h && lens[idx] === len) {
        if (len <= 4) {
          duplicate = true;
          break;
        }
        const other: number = stored - 1;
        let same: boolean;
        if (len <= 8) {
          const otherFirst: number =
            buf[other] | (buf[other + 1] << 8) | (buf[other + 2] << 16) | (buf[other + 3] << 24);
          const otherLast: number =
            buf[other + len - 4] |
            (buf[other + len - 3] << 8) |
            (buf[other + len - 2] << 16) |
            (buf[other + len - 1] << 24);
          same = otherFirst === first && otherLast === last;
        } else {
          same = true;
          let i: number = 0;
          for (; i + 4 <= len; i += 4) {
            const a: number =
              buf[other + i] | (buf[other + i + 1] << 8) | (buf[other + i + 2] << 16) | (buf[other + i + 3] << 24);
            const b: number =
              buf[start + i] | (buf[start + i + 1] << 8) | (buf[start + i + 2] << 16) | (buf[start + i + 3] << 24);
            if (a !== b) {
              same = false;
              break;
            }
          }
          if (same) {
            for (; i < len; i++) {
              if (buf[other + i] !== buf[start + i]) {
                same = false;
                break;
              }
            }
          }
        }
        if (same) {
          duplicate = true;
          break;
        }
      }
      idx = (idx + 1) & mask;
    }

    if (!duplicate) {
      // Keep this copy: move it against the kept tail. The destination
      // never reaches into the kept tail or into earlier lines, and the
      // table entry is pointed at the moved copy.
      const dest: number = writePos - (len + 1);
      if (dest !== start) buf.copyWithin(dest, start, end + 1);
      starts[idx] = dest + 1;
      hashes[idx] = h;
      lens[idx] = len;
      writePos = dest;
      count++;

      if (count * 4 > cap * 3) {
        // Grow and rehash from the stored hashes.
        const oldStarts: Int32Array = starts;
        const oldHashes: Int32Array = hashes;
        const oldLens: Int32Array = lens;
        cap <<= 1;
        mask = cap - 1;
        starts = new Int32Array(cap);
        hashes = new Int32Array(cap);
        lens = new Int32Array(cap);
        for (let i = 0; i < oldStarts.length; i++) {
          const s: number = oldStarts[i];
          if (s !== 0) {
            const hh: number = oldHashes[i];
            let j: number = hh & mask;
            while (starts[j] !== 0) j = (j + 1) & mask;
            starts[j] = s;
            hashes[j] = hh;
            lens[j] = oldLens[i];
          }
        }
      }
    }

    end = start - 1;
  }

  writeFileSync(outputDir + "/" + outName, buf.subarray(writePos, n));
}

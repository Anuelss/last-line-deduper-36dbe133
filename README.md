# Last-Line Deduper: fastest Node 22 dedup

![Competition](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133.svg)
![Rank](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/Anuelss/last-line-deduper-36dbe133/rank.svg)
![Reward](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/Anuelss/last-line-deduper-36dbe133/reward.svg)

An entry for the make.fun bounty with a $2 USDC prize. Each test gives one UTF-8 text file of lines, and the entry writes the deduplicated text: every distinct line appears once, at its last occurrence, in the order of those last occurrences. Lines are compared and written byte exactly, and the output ends with a single trailing newline.

## How it works

The program in `main.ts` runs on Node 22 with built in modules only. It walks the input buffer backwards line by line, so the first time a line is met from the end is its last occurrence and that copy is kept. Kept lines are moved together in place at the tail of the buffer, which leaves them in the required order with no second output buffer.

Distinct lines live in a custom open addressing table. Every byte of a line is hashed in four byte chunks, because sampling only the start, middle and end lets structured lines that differ elsewhere share one hash and pile into a single probe cluster. Lines of up to four bytes pack exactly into their hash, guarded by a stored length check. Every other hash match is confirmed by comparing the lines chunk by chunk, so hash collisions can only cost time, never correctness. All work is on raw bytes with no decoding, so unicode text, a byte order mark and unusual separator characters pass through unchanged. Only a line feed ends a line.

## Running it

The grader starts the entry with no argument. It reads the only file in the input directory named by `MAKEFUN_INPUT_DIR`, falling back to `/input`, and writes the answer with the same id and an `.out` ending into `MAKEFUN_OUTPUT_DIR`, falling back to `/output`.

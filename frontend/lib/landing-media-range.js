/** Parse one HTTP byte range without buffering a video in memory. */
export function parseMediaRange(header, size) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2]) || !Number.isSafeInteger(size) || size < 1) {
    return { invalid: true };
  }
  let start;
  let end;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix < 1) return { invalid: true };
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= size || end < start) {
    return { invalid: true };
  }
  return { start, end };
}

export async function* sliceMediaStream(stream, start, end) {
  let offset = 0;
  try {
    for await (const chunk of stream) {
      const chunkEnd = offset + chunk.length;
      if (chunkEnd > start) {
        const from = Math.max(0, start - offset);
        const to = Math.min(chunk.length, end - offset + 1);
        if (to > from) yield chunk.subarray(from, to);
      }
      offset = chunkEnd;
      if (offset > end) break;
    }
  } finally {
    stream.destroy();
  }
}

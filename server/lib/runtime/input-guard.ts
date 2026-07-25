export class InputTooLargeError extends Error {
  readonly status = 413;
  readonly channel: string;
  readonly byteLength: number;
  readonly limit: number;

  constructor(channel: string, byteLength: number, limit: number) {
    super(`Input exceeds the ${limit}-byte limit for channel "${channel}" (received ${byteLength} bytes).`);
    this.name = "InputTooLargeError";
    this.channel = channel;
    this.byteLength = byteLength;
    this.limit = limit;
  }
}

const _envLimit = parseInt(process.env.SESSION_INPUT_BYTE_LIMIT ?? "", 10);
export const INPUT_BYTE_LIMIT: number = Number.isFinite(_envLimit) && _envLimit > 0 ? _envLimit : 65_536;

export function assertSessionInputByteLimit(input: string, channel: string): void {
  const byteLength = Buffer.byteLength(input, "utf8");
  if (byteLength > INPUT_BYTE_LIMIT) {
    throw new InputTooLargeError(channel, byteLength, INPUT_BYTE_LIMIT);
  }
}

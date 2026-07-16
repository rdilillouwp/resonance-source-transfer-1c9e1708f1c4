declare module "pg" {
  export class Client {
    constructor(config?: unknown);
    connect(): Promise<void>;
    end(): Promise<void>;
    query<T extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      values?: unknown[],
    ): Promise<{ rows: T[]; rowCount: number | null }>;
  }

  export class Pool {
    constructor(config?: unknown);
    totalCount: number;
    idleCount: number;
    waitingCount: number;
    on(event: "error", listener: (err: Error) => void): this;
    connect(): Promise<Client & { release(): void }>;
    query<T extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      values?: unknown[],
    ): Promise<{ rows: T[]; rowCount: number | null }>;
  }

  const pg: {
    Client: typeof Client;
    Pool: typeof Pool;
  };

  export default pg;
}

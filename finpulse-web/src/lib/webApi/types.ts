export interface WebReq {
  params: Record<string, string>;
  query: Record<string, string>;
  body: any;
}

/** Table-like JSON storage (one file per table) plus raw file writes. */
export interface Tables {
  read(table: string): Promise<any[]>;
  write(table: string, rows: any[]): Promise<void>;
  writeFile(path: string, data: Uint8Array): Promise<void>;
  /** False when no data folder is chosen yet; routes that must not run without one check it. */
  folderReady?(): Promise<boolean>;
}

/** A handler returns the JSON body (status 200), [status, body], or a ready Response (files). */
export type Handler = (req: WebReq, t: Tables) => Promise<any | [number, any]>;
export type Route = [method: string, pattern: string, handler: Handler];

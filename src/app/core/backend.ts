/** The three things the panel needs from its host. */
export interface Backend {
  invoke(command: string, args?: Record<string, unknown>): Promise<unknown>;
  listen(event: string, handler: () => void): Promise<() => void>;
  fileSrc(path: string): string;
}

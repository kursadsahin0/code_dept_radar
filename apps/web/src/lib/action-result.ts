/** Serializable result of a server action. Client components branch on `ok`. */
export type ActionResult<T = undefined> =
  | { ok: true; message?: string | undefined; data?: T | undefined }
  | { ok: false; error: string; fieldErrors?: Record<string, string> | undefined };

export type ActionFailure = { ok: false; error: string; fieldErrors?: Record<string, string> | undefined };

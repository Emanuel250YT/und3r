import {
  adminEntryListSchema,
  adminEntrySchema,
  appConfigSchema,
  balanceSchema,
  ballotSchema,
  categorySchema,
  challengeSchema,
  claimListSchema,
  entryListSchema,
  entrySchema,
  errorSchema,
  meSchema,
  preparedTxSchema,
  profileSchema,
  resultsPageSchema,
  sessionSchema,
  submittedTxSchema,
  templateSchema,
  tournamentDetailSchema,
  tournamentListSchema,
  tournamentSchema,
  userListSchema,
  type CategoryInput,
  type CreateTournament,
  type SetPhase,
  type TemplateInput,
  type TournamentQuery,
  type UpdateMe,
  type VoteValue,
} from '@und3r/core';
import { z } from 'zod';

/** An API failure with the server's error code (docs/API.md), or `network`. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let token: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setApiToken(next: string | null) {
  token = next;
}

/** Called when a signed-in request comes back 401 (the session is gone). */
export function onUnauthorized(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

type Query = Record<string, string | number | undefined | null>;

async function request<S extends z.ZodType>(
  method: string,
  path: string,
  schema: S,
  opts: { body?: unknown; form?: FormData; query?: Query } = {},
): Promise<z.infer<S>> {
  const url = new URL(path, window.location.origin);
  for (const [k, v] of Object.entries(opts.query ?? {})) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(url, { method, headers, body });
  } catch {
    throw new ApiError(0, 'network', 'network error');
  }
  const text = await res.text();
  const json: unknown = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const parsed = errorSchema.safeParse(json);
    const code = parsed.success ? parsed.data.error.code : 'internal';
    const message = parsed.success ? parsed.data.error.message : res.statusText;
    if (res.status === 401 && token) unauthorizedHandler?.();
    throw new ApiError(res.status, code, message);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    console.error(`API response of ${method} ${path} does not match its schema`, parsed.error);
    throw new ApiError(500, 'internal', 'unexpected response');
  }
  return parsed.data;
}

const ok = z.object({ ok: z.boolean() }).passthrough();
const categoryList = z.object({ items: z.array(categorySchema) });
const templateList = z.object({ items: z.array(templateSchema) });
const maybePreparedTx = z.object({
  xdr: z.string().nullable(),
  networkPassphrase: z.string().optional(),
});

export const api = {
  health: () => request('GET', '/v1/health', ok),
  config: () => request('GET', '/v1/config', appConfigSchema),
  categories: () => request('GET', '/v1/categories', categoryList),

  challenge: (address: string) =>
    request('POST', '/v1/auth/challenge', challengeSchema, { body: { address } }),
  verify: (transaction: string) =>
    request('POST', '/v1/auth/verify', sessionSchema, { body: { transaction } }),

  me: () => request('GET', '/v1/me', meSchema),
  updateMe: (patch: UpdateMe) => request('PATCH', '/v1/me', meSchema, { body: patch }),
  uploadAvatar: (file: File) => {
    const form = new FormData();
    form.set('file', file);
    return request('POST', '/v1/me/avatar', meSchema, { form });
  },
  balance: () => request('GET', '/v1/me/balance', balanceSchema),
  claims: () => request('GET', '/v1/me/claims', claimListSchema),

  tournaments: (query: Partial<TournamentQuery>) =>
    request('GET', '/v1/tournaments', tournamentListSchema, { query }),
  tournament: (id: string) => request('GET', `/v1/tournaments/${id}`, tournamentDetailSchema),
  results: (id: string, offset: number, limit: number) =>
    request('GET', `/v1/tournaments/${id}/results`, resultsPageSchema, {
      query: { offset, limit },
    }),
  myEntries: (id: string) => request('GET', `/v1/tournaments/${id}/entries/me`, entryListSchema),
  enter: (id: string, count: number) =>
    request('POST', `/v1/tournaments/${id}/enter`, preparedTxSchema, { body: { count } }),
  syncEntries: (id: string) =>
    request('POST', `/v1/tournaments/${id}/entries/sync`, entryListSchema),
  submitWork: (entryId: string, data: { file: File; title: string; tags: string[] }) => {
    const form = new FormData();
    form.set('title', data.title);
    form.set('tags', JSON.stringify(data.tags));
    form.set('file', data.file);
    return request('PUT', `/v1/entries/${entryId}/submission`, entrySchema, { form });
  },
  ballot: (id: string) => request('GET', `/v1/tournaments/${id}/ballot`, ballotSchema),
  moreBallot: (id: string) => request('POST', `/v1/tournaments/${id}/ballot/more`, ballotSchema),
  vote: (id: string, entryId: string, value: VoteValue) =>
    request('PUT', `/v1/tournaments/${id}/votes/${entryId}`, ballotSchema, { body: { value } }),
  claim: (id: string) => request('POST', `/v1/tournaments/${id}/claim`, preparedTxSchema),
  submitTx: (xdr: string) => request('POST', '/v1/tx', submittedTxSchema, { body: { xdr } }),
  faucetTrustline: () => request('POST', '/v1/faucet/trustline', maybePreparedTx),
  faucet: () => request('POST', '/v1/faucet', submittedTxSchema),

  users: (q: string) => request('GET', '/v1/users', userListSchema, { query: { q } }),
  profile: (handle: string) =>
    request('GET', `/v1/users/${encodeURIComponent(handle)}`, profileSchema),

  admin: {
    createCategory: (input: CategoryInput) =>
      request('POST', '/v1/admin/categories', categorySchema, { body: input }),
    createTournament: (input: CreateTournament) =>
      request('POST', '/v1/admin/tournaments', tournamentSchema, { body: input }),
    advance: (id: string) =>
      request('POST', `/v1/admin/tournaments/${id}/advance`, tournamentSchema),
    cancel: (id: string) => request('POST', `/v1/admin/tournaments/${id}/cancel`, tournamentSchema),
    setPhase: (id: string, to: SetPhase['to']) =>
      request('POST', `/v1/admin/tournaments/${id}/phase`, tournamentSchema, { body: { to } }),
    schedule: (id: string, endsAt: string) =>
      request('PATCH', `/v1/admin/tournaments/${id}/schedule`, tournamentSchema, {
        body: { endsAt },
      }),
    entries: (id: string, offset = 0, limit = 200) =>
      request('GET', `/v1/admin/tournaments/${id}/entries`, adminEntryListSchema, {
        query: { offset, limit },
      }),
    disqualify: (entryId: string, reason: string) =>
      request('POST', `/v1/admin/entries/${entryId}/disqualify`, adminEntrySchema, {
        body: { reason },
      }),
    reinstate: (entryId: string) =>
      request('POST', `/v1/admin/entries/${entryId}/reinstate`, adminEntrySchema),
    templates: () => request('GET', '/v1/admin/templates', templateList),
    createTemplate: (input: TemplateInput) =>
      request('POST', '/v1/admin/templates', templateSchema, { body: input }),
    updateTemplate: (id: string, patch: Partial<TemplateInput>) =>
      request('PATCH', `/v1/admin/templates/${id}`, templateSchema, { body: patch }),
  },
};

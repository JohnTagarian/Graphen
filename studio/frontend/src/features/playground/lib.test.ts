import {afterEach, expect, it, vi} from 'vitest';
import {ApiError} from '../../api';
import {deleteSavedRun, distinctFacts, distinctSources} from './lib';
import {chunkA, chunkB} from './test-fixtures';

afterEach(() => { vi.unstubAllGlobals(); });

function stubFetch(response: () => Response) {
  const fetch = vi.fn(async (url: string) => url === '/api/v1/session' ? Response.json({csrf_token: 'token'}) : response());
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

it('treats DELETE /queries/{id} 204 No Content as success through the real api client', async () => {
  const fetch = stubFetch(() => new Response(null, {status: 204}));
  await expect(deleteSavedRun('run/1')).resolves.toBeUndefined();
  const [url, init] = fetch.mock.calls.at(-1)! as unknown as [string, RequestInit];
  expect(url).toBe('/api/v1/queries/run%2F1');
  expect(init.method).toBe('DELETE');
  expect(new Headers(init.headers).get('X-CSRF-Token')).toBe('token');
});

it('surfaces HTTP failures from DELETE as ApiError', async () => {
  stubFetch(() => Response.json({error: {code: 'NOT_FOUND', message: 'Saved query not found'}}, {status: 404}));
  const failure = await deleteSavedRun('missing').catch(error => error);
  expect(failure).toBeInstanceOf(ApiError);
  expect(failure).toMatchObject({status: 404, code: 'NOT_FOUND'});
});

it('aggregates distinct facts and document versions in rank order', () => {
  expect(distinctFacts([chunkA, chunkB]).map(fact => [fact.assertion_id, fact.chunk.rank])).toEqual([['fact-1', 1], ['fact-2', 2]]);
  expect(distinctSources([chunkA, chunkB]).map(source => [source.document_id, source.version, source.occurrences, source.first.input_index]))
    .toEqual([['pump', 'v1', 1, 0], ['manual', 'v3', 2, 4]]);
});

import api, { assumeTrustedRoute } from '@forge/api';
import { kvs } from '@forge/kvs';
import type { JiraFetch, Store } from '../jira/ports';

type Requester = { requestJira: (route: any, init?: any) => Promise<any> };

function wrap(requester: () => Requester): JiraFetch {
  return async (path, init) => {
    // Every path is built inside Traceline from encoded keys, never from raw user text.
    const res = await requester().requestJira(assumeTrustedRoute(path), {
      method: init?.method ?? 'GET',
      headers: { Accept: 'application/json', ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    return res;
  };
}

/** Acts with the permissions of the person using the app. */
export const jiraAsUser: JiraFetch = wrap(() => api.asUser());
/** Acts as the app; used where there is no user (validator, events, sample setup). */
export const jiraAsApp: JiraFetch = wrap(() => api.asApp());

export const kvsStore: Store = {
  get: (key) => kvs.get(key) as any,
  set: (key, value) => kvs.set(key, value as any),
  delete: (key) => kvs.delete(key),
};

/** Forge's secret store, kept apart from ordinary app data: holds only the release-record signing key. */
export const kvsSecrets: Store = {
  get: (key) => kvs.getSecret(key) as any,
  set: (key, value) => kvs.setSecret(key, value as any),
  delete: (key) => kvs.deleteSecret(key),
};

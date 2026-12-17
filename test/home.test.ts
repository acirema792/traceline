// The Apps page (Jira → Apps → Traceline) links to the sample project the last seeding made, so a
// judge on a site with no project reaches the gate without creating one first.

import { describe, expect, it } from 'vitest';
import { lastSample } from '../src/service';
import { FakeJira, MemStore } from './fake-jira';

const KEY = 'seed-status';

describe('lastSample (the Apps page)', () => {
  it('offers the sample project once seeding has finished, and nothing before', async () => {
    const jira = new FakeJira(); const store = new MemStore();
    expect(await lastSample({ jira: jira.fetch, store }, KEY)).toBeNull();
    jira.projects.set('GLU', { id: '1', key: 'GLU', versions: [] });
    await store.set(KEY, { state: 'running', step: 3 });
    expect(await lastSample({ jira: jira.fetch, store }, KEY)).toBeNull();
    // A key in a status that isn't finished (a half-built project) is not offered either.
    await store.set(KEY, { state: 'running', projectKey: 'GLU' });
    expect(await lastSample({ jira: jira.fetch, store }, KEY)).toBeNull();
    await store.set(KEY, { state: 'failed', projectKey: 'GLU' });
    expect(await lastSample({ jira: jira.fetch, store }, KEY)).toBeNull();
    await store.set(KEY, { state: 'done', projectKey: 'GLU' });
    expect(await lastSample({ jira: jira.fetch, store }, KEY)).toBe('GLU');
  });

  it('does not offer a sample project that was deleted, or a stored key that is not a project key', async () => {
    const jira = new FakeJira(); const store = new MemStore();
    await store.set(KEY, { state: 'done', projectKey: 'GLU' });
    expect(await lastSample({ jira: jira.fetch, store }, KEY)).toBeNull();
    jira.projects.set('GLU', { id: '1', key: 'GLU', versions: [] });
    await store.set(KEY, { state: 'done', projectKey: '../GLU' });
    expect(await lastSample({ jira: jira.fetch, store }, KEY)).toBeNull();
  });
});

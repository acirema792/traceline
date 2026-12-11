// An in-memory Jira that implements only the REST calls Traceline makes.
// Link semantics follow Jira: POST /issueLink {inwardIssue: A, outwardIssue: B}
// reads "A <outward> B" on A and "B <inward> A" on B.

import type { JiraFetch, JiraResponse, Store } from '../src/jira/ports';

interface Issue { id: string; key: string; project: string; fields: any; properties: Record<string, any> }

const resp = (status: number, body?: unknown): JiraResponse => ({
  status, ok: status >= 200 && status < 300,
  // Like Jira: writes such as issue links and properties succeed with an empty body, and json() on it throws.
  json: async () => { if (body === undefined) throw new SyntaxError('Unexpected end of JSON input'); return body; },
  text: async () => (body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body)),
});

export class FakeJira {
  issues = new Map<string, Issue>();
  projects = new Map<string, { id: string; key: string; versions: Array<{ name: string; released: boolean; archived: boolean }> }>();
  linkTypes: Array<{ name: string; inward: string; outward: string }> = [{ name: 'Relates', inward: 'relates to', outward: 'relates to' }];
  links: Array<{ type: string; a: string; b: string }> = [];
  users = new Map<string, string>([['me', 'Judge Person']]);
  /** Issues nobody can read (deleted, or outside the app's reach too). */
  hidden = new Set<string>();
  /** Issues the app can read but the calling user cannot browse (issue security, project permissions). */
  hiddenFromUser = new Set<string>();
  /** Jira's change history per issue key: who changed which fields. */
  history: Record<string, Array<{ author: { accountId: string }; created?: string; items: Array<{ field: string }> }>> = {};
  /** Search page size, when a call does not ask for fewer. Small values exercise pagination. */
  pageSize = 50;
  /** Keys held by projects in the trash: GET says 404, create says it exists. */
  trashed = new Set<string>();
  /** Projects the calling user administers. */
  adminOf = new Set<string>();
  /** The calling user has the global "Administer Jira" permission. */
  jiraAdmin = false;
  /** Issues the calling user may not edit (EDIT_ISSUES). */
  noEdit = new Set<string>();
  calls: string[] = [];
  private nextId = 10000;

  /**
   * An issue as a caller sees it. Like Jira: links to issues the caller cannot browse are left out,
   * only the fields asked for come back (all when none are named), and properties only when named.
   */
  private view(i: Issue, asUser: boolean, fields?: string[], properties?: string[]) {
    const canSee = (k: string) => !this.hidden.has(k) && !(asUser && this.hiddenFromUser.has(k));
    const issuelinks = this.links.flatMap((l): any[] => {
      if (l.a === i.key && canSee(l.b)) return [{ type: { name: l.type }, outwardIssue: { key: l.b } }];
      if (l.b === i.key && canSee(l.a)) return [{ type: { name: l.type }, inwardIssue: { key: l.a } }];
      return [];
    });
    const all: Record<string, unknown> = { ...i.fields, project: { key: i.project }, issuelinks };
    const picked = fields?.length ? Object.fromEntries(fields.filter((f) => f in all).map((f) => [f, all[f]])) : all;
    const props = properties ? Object.fromEntries(properties.filter((k) => k in i.properties).map((k) => [k, i.properties[k]])) : {};
    return { id: i.id, key: i.key, fields: picked, properties: props };
  }

  private search(jql: string, asUser: boolean): Issue[] {
    const vis = [...this.issues.values()].filter((i) => !this.hidden.has(i.key) && !(asUser && this.hiddenFromUser.has(i.key)));
    let m = jql.match(/^project = "([^"]+)" AND fixVersion = "([^"]+)"/);
    if (m) return vis.filter((i) => i.project === m![1] && (i.fields.fixVersions ?? []).some((v: any) => v.name === m![2]));
    m = jql.match(/^project = "([^"]+)"$/);
    if (m) return vis.filter((i) => i.project === m![1]);
    m = jql.match(/^key in \((.*)\)$/);
    if (m) {
      const ks: string[] = m[1].split(',').map((x) => JSON.parse(x));
      // Like Jira: naming a key the caller cannot see is an error, not an empty result.
      const unknown = ks.find((k) => !vis.some((i) => i.key === k));
      if (unknown) throw new JqlError(`An issue with key '${unknown}' does not exist for field 'key'.`);
      return vis.filter((i) => ks.includes(i.key));
    }
    m = jql.match(/^key = "([^"]+)"$/);
    if (m) return vis.filter((i) => i.key === m![1]);
    throw new Error(`FakeJira: unsupported JQL ${jql}`);
  }

  /** Calls made as the user (asUser). */
  fetch: JiraFetch = (path, init) => this.handle(path, init, true);
  /** Calls made as the app, which can read issues hidden from the user. */
  appFetch: JiraFetch = (path, init) => this.handle(path, init, false);

  private async handle(path: string, init: Parameters<JiraFetch>[1], asUser: boolean): Promise<JiraResponse> {
    const method = init?.method ?? 'GET';
    const body: any = init?.body;
    this.calls.push(`${method} ${path}`);
    const [p, q] = path.split('?');
    const qs = new URLSearchParams(q ?? '');
    let m: RegExpMatchArray | null;

    if (p === '/rest/api/3/mypermissions') {
      const issueKey = qs.get('issueKey');
      if (issueKey) {
        const i = this.issues.get(issueKey);
        const can = !!i && !this.hidden.has(i.key) && !(asUser && (this.hiddenFromUser.has(i.key) || this.noEdit.has(i.key)));
        return resp(200, { permissions: { EDIT_ISSUES: { havePermission: can } } });
      }
      const has = this.adminOf.has(qs.get('projectKey') ?? '');
      return resp(200, { permissions: { ADMINISTER_PROJECTS: { havePermission: has }, ADMINISTER: { havePermission: this.jiraAdmin } } });
    }
    if (p === '/rest/api/3/issueLinkType') {
      if (method === 'GET') return resp(200, { issueLinkTypes: this.linkTypes });
      this.linkTypes.push(body); return resp(201, body);
    }
    if (p === '/rest/api/3/project' && method === 'POST') {
      if (this.projects.has(body.key) || this.trashed.has(body.key)) {
        return resp(400, { errorMessages: [], errors: { projectKey: `Project 'x' uses this project key.` } });
      }
      const id = String(this.nextId++);
      this.projects.set(body.key, { id, key: body.key, versions: [] });
      return resp(201, { id, key: body.key });
    }
    if ((m = p.match(/^\/rest\/api\/3\/project\/([^/]+)\/versions$/))) {
      const pr = this.projects.get(m[1]); return pr ? resp(200, pr.versions) : resp(404, 'no project');
    }
    if ((m = p.match(/^\/rest\/api\/3\/project\/([^/]+)$/))) return this.projects.has(m[1]) ? resp(200, {}) : resp(404, 'no project');
    if (p === '/rest/api/3/version') {
      const pr = [...this.projects.values()].find((x) => Number(x.id) === body.projectId)!;
      pr.versions.push({ name: body.name, released: !!body.released, archived: false }); return resp(201, {});
    }
    if (p === '/rest/api/3/issue/bulk') {
      const issues = body.issueUpdates.map((u: any) => {
        const pr = u.fields.project.key;
        const n = [...this.issues.values()].filter((i) => i.project === pr).length + 1;
        const key = `${pr}-${n}`;
        const id = String(this.nextId++);
        const { project, ...fields } = u.fields;
        this.issues.set(key, { id, key, project: pr, properties: {}, fields: {
          ...fields, description: fields.description ?? null, reporter: { accountId: 'app' }, creator: { accountId: 'app' },
          status: { name: 'To Do', statusCategory: { key: 'new' } }, priority: fields.priority ?? { name: 'Medium' },
        } });
        return { id, key };
      });
      return resp(201, { issues, errors: [] });
    }
    if ((m = p.match(/^\/rest\/api\/3\/issue\/([^/]+)\/properties\/([^/]+)$/))) {
      const i = this.issues.get(m[1]); if (!i) return resp(404, 'no issue');
      if (method === 'PUT') { i.properties[m[2]] = body; return resp(200); }
      if (method === 'DELETE') { delete i.properties[m[2]]; return resp(204); }
    }
    if ((m = p.match(/^\/rest\/api\/3\/issue\/([^/]+)\/transitions$/))) {
      const i = this.issues.get(m[1]); if (!i) return resp(404, 'no issue');
      if (method === 'GET') return resp(200, { transitions: [{ id: '31', to: { name: 'Listo', statusCategory: { key: 'done' } } }] });
      // A Spanish-language site: the done status is called "Listo".
      i.fields.status = { name: 'Listo', statusCategory: { key: 'done' } }; return resp(204);
    }
    if ((m = p.match(/^\/rest\/api\/3\/issue\/([^/]+)\/changelog$/))) {
      const i = this.issues.get(m[1]);
      if (!i || this.hidden.has(i.key) || (asUser && this.hiddenFromUser.has(i.key))) return resp(404, 'no issue');
      const all = this.history[i.key] ?? [];
      const startAt = Number(qs.get('startAt') ?? 0), max = Math.min(Number(qs.get('maxResults') ?? 100), this.pageSize);
      const values = all.slice(startAt, startAt + max);
      return resp(200, { values, startAt, maxResults: max, total: all.length, isLast: startAt + values.length >= all.length });
    }
    if ((m = p.match(/^\/rest\/api\/3\/issue\/([^/]+)$/))) {
      const i = this.issues.get(m[1]);
      if (!i || this.hidden.has(i.key) || (asUser && this.hiddenFromUser.has(i.key))) return resp(404, 'no issue');
      if (method === 'PUT') { Object.assign(i.fields, body.fields); return resp(204); }
      const list = (k: string) => qs.get(k)?.split(',').filter(Boolean);
      return resp(200, this.view(i, asUser, list('fields'), list('properties') ?? []));
    }
    if (p === '/rest/api/3/issueLink') { this.links.push({ type: body.type.name, a: body.inwardIssue.key, b: body.outwardIssue.key }); return resp(201); }
    if (p === '/rest/api/3/search/jql') {
      let found: Issue[];
      try { found = this.search(body.jql, asUser); } catch (e) {
        if (e instanceof JqlError) return resp(400, { errorMessages: [e.message] });
        throw e;
      }
      const start = Number(body.nextPageToken ?? 0), size = Math.min(body.maxResults ?? 50, this.pageSize);
      const page = found.slice(start, start + size);
      const more = start + size < found.length;
      return resp(200, {
        issues: page.map((i) => this.view(i, asUser, body.fields, body.properties ?? [])),
        isLast: !more, ...(more ? { nextPageToken: String(start + size) } : {}),
      });
    }
    if (p === '/rest/api/3/user') {
      const n = this.users.get(qs.get('accountId') ?? ''); return n ? resp(200, { displayName: n }) : resp(404, 'no user');
    }
    throw new Error(`FakeJira: unsupported ${method} ${path}`);
  }
}

class JqlError extends Error {}

export class MemStore implements Store {
  m = new Map<string, unknown>();
  async get<T>(k: string) { return this.m.get(k) as T | undefined; }
  async set<T>(k: string, v: T) { this.m.set(k, JSON.parse(JSON.stringify(v))); }
  async delete(k: string) { this.m.delete(k); }
}

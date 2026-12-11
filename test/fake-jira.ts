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
  hidden = new Set<string>();
  /** Keys held by projects in the trash: GET says 404, create says it exists. */
  trashed = new Set<string>();
  /** Projects the calling user administers. */
  adminOf = new Set<string>();
  /** The calling user has the global "Administer Jira" permission. */
  jiraAdmin = false;
  calls: string[] = [];
  private nextId = 10000;

  private view(i: Issue) {
    const issuelinks = this.links.flatMap((l): any[] => {
      if (l.a === i.key) return [{ type: { name: l.type }, outwardIssue: { key: l.b } }];
      if (l.b === i.key) return [{ type: { name: l.type }, inwardIssue: { key: l.a } }];
      return [];
    });
    return { id: i.id, key: i.key, fields: { ...i.fields, project: { key: i.project }, issuelinks }, properties: i.properties };
  }

  private search(jql: string): Issue[] {
    const vis = [...this.issues.values()].filter((i) => !this.hidden.has(i.key));
    let m = jql.match(/^project = "([^"]+)" AND fixVersion = "([^"]+)"/);
    if (m) return vis.filter((i) => i.project === m![1] && (i.fields.fixVersions ?? []).some((v: any) => v.name === m![2]));
    m = jql.match(/^project = "([^"]+)"$/);
    if (m) return vis.filter((i) => i.project === m![1]);
    m = jql.match(/^key in \((.*)\)$/);
    if (m) { const ks = m[1].split(',').map((x) => JSON.parse(x)); return vis.filter((i) => ks.includes(i.key)); }
    m = jql.match(/^key = "([^"]+)"$/);
    if (m) return vis.filter((i) => i.key === m![1]);
    throw new Error(`FakeJira: unsupported JQL ${jql}`);
  }

  fetch: JiraFetch = async (path, init) => {
    const method = init?.method ?? 'GET';
    const body: any = init?.body;
    this.calls.push(`${method} ${path}`);
    const [p, q] = path.split('?');
    const qs = new URLSearchParams(q ?? '');
    let m: RegExpMatchArray | null;

    if (p === '/rest/api/3/mypermissions') {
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
          ...fields, description: fields.description ?? null, reporter: { accountId: 'app' },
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
    if ((m = p.match(/^\/rest\/api\/3\/issue\/([^/]+)$/))) {
      const i = this.issues.get(m[1]);
      if (!i || this.hidden.has(i.key)) return resp(404, 'no issue');
      if (method === 'PUT') { Object.assign(i.fields, body.fields); return resp(204); }
      return resp(200, this.view(i));
    }
    if (p === '/rest/api/3/issueLink') { this.links.push({ type: body.type.name, a: body.inwardIssue.key, b: body.outwardIssue.key }); return resp(201); }
    if (p === '/rest/api/3/search/jql') return resp(200, { issues: this.search(body.jql).map((i) => this.view(i)), isLast: true });
    if (p === '/rest/api/3/user') {
      const n = this.users.get(qs.get('accountId') ?? ''); return n ? resp(200, { displayName: n }) : resp(404, 'no user');
    }
    throw new Error(`FakeJira: unsupported ${method} ${path}`);
  };
}

export class MemStore implements Store {
  m = new Map<string, unknown>();
  async get<T>(k: string) { return this.m.get(k) as T | undefined; }
  async set<T>(k: string, v: T) { this.m.set(k, JSON.parse(JSON.stringify(v))); }
  async delete(k: string) { this.m.delete(k); }
}

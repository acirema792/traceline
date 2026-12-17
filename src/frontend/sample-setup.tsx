import React, { useState } from 'react';
import { Button, Link, ProgressBar, SectionMessage, Stack, Text, useProductContext } from '@forge/react';
import { invoke } from '@forge/bridge';

type Res<T> = { ok: true; data: T } | { ok: false; error: string; refused: boolean };
const call = <T,>(name: string, payload: object = {}) => invoke(name, payload as any) as Promise<Res<T>>;

/** The Traceline page of a project, built from this app's extension id (works from any Traceline module). */
export function tracelineUrl(ctx: any, projectKey: string): string {
  const m = String(ctx?.localId ?? '').match(/extension\/([0-9a-f-]{36})\/([0-9a-f-]{36})\//);
  return m ? `/jira/software/projects/${projectKey}/apps/${m[1]}/${m[2]}` : `/browse/${projectKey}`;
}

export function SampleSetup({ onDone }: { onDone: () => void }) {
  const ctx = useProductContext();
  const [status, setStatus] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    setError(null);
    let r = await call<any>('seedStart');
    if (!r.ok) { setError(r.error); return; }
    setStatus(r.data);
    // One short step per call, so no single invocation comes near Forge's time limit.
    while (r.ok && r.data.state === 'running') {
      r = await call<any>('seedStep');
      if (r.ok) setStatus(r.data); else setError(r.error);
    }
  };
  if (status?.state === 'running') {
    return (
      <Stack space="space.100">
        <Text>Creating the GlucoDose sample project, step {status.step + 1} of {status.of}. This takes about a minute.</Text>
        <ProgressBar value={status.step / status.of} ariaLabel="Sample project progress" />
        {status.log.map((l: string, i: number) => <Text key={i} size="small">✓ {l}</Text>)}
      </Stack>
    );
  }
  if (status?.state === 'done') {
    return (
      <SectionMessage appearance="success" title={`Sample project ${status.projectKey} is ready`}>
        <Text>Release {status.version} of GlucoDose: 12 requirements, 12 tests, 6 hazards and 4 defects. Every requirement and test is Done.</Text>
        <Link href={tracelineUrl(ctx, status.projectKey)}>Open Traceline in {status.projectKey}</Link>
      </SectionMessage>
    );
  }
  return (
    <Stack space="space.100">
      {status?.state === 'failed' || error ? (
        <SectionMessage appearance="error" title="The sample project could not be created">
          <Text>{error ?? status.error}</Text>
          <Text>Creating a project needs Jira admin rights on this site.</Text>
        </SectionMessage>
      ) : null}
      <Button appearance="primary" onClick={start}>Create the GlucoDose sample project</Button>
    </Stack>
  );
}


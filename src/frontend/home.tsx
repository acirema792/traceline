import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Button, Heading, Link, List, ListItem, SectionMessage, Spinner, Stack, Text, useProductContext } from '@forge/react';
import { invoke } from '@forge/bridge';
import { SampleSetup, tracelineUrl } from './sample-setup';

type Res<T> = { ok: true; data: T } | { ok: false; error: string; refused: boolean };

// Jira → Apps → Traceline: the first page after installing, so a site with no project yet
// still reaches the sample in one click.
function Home() {
  const ctx = useProductContext();
  const [sampleKey, setSampleKey] = useState<string | null | undefined>(undefined);
  const [again, setAgain] = useState(false);
  useEffect(() => {
    (invoke('home', {}) as Promise<Res<{ sampleKey: string | null }>>).then((r) => setSampleKey(r.ok ? r.data.sampleKey : null));
  }, []);
  if (!ctx || sampleKey === undefined) return <Spinner label="Loading" />;
  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Heading size="large">Traceline</Heading>
        <Text>
          A release gate for regulated software. Before a release ships, every requirement in it must be traced to a
          passing test on that release, to the hazards it controls, and to an approval from someone who didn't write it.
          Code decides; Rovo explains.
        </Text>
      </Stack>

      <Stack space="space.100">
        <Heading size="medium">Try it in one minute</Heading>
        {sampleKey && !again ? (
          <SectionMessage appearance="success" title={`The sample project ${sampleKey} is on this site`}>
            <Text>GlucoDose, an insulin-dosing app: release 2.4.0 looks finished in Jira (every requirement and test is Done) and Traceline shows why it isn't.</Text>
            <Link href={tracelineUrl(ctx, sampleKey)}>Open Traceline in {sampleKey}</Link>
            <Button appearance="subtle" onClick={() => setAgain(true)}>Create a fresh sample</Button>
          </SectionMessage>
        ) : (
          <Stack space="space.100">
            <Text>
              Creates a sample project, GlucoDose: 12 requirements, 12 tests, 6 hazards and 4 defects, with invented
              people marked "(sample)". Needs Jira admin rights, because it creates a project.
            </Text>
            <SampleSetup onDone={() => setAgain(false)} />
          </Stack>
        )}
      </Stack>

      <Stack space="space.100">
        <Heading size="medium">Use it on your own project</Heading>
        <List type="ordered">
          <ListItem>Open the project and its Traceline tab (under More if the tab bar is full). Click Approvers and name who may approve and record test results.</ListItem>
          <ListItem>On each issue, open the Traceline panel and mark it as a requirement (safety class A, B or C), a test or a hazard.</ListItem>
          <ListItem>Give them the release's fix version, link tests with "verifies" and requirements to hazards with "mitigates", then check the release.</ListItem>
        </List>
      </Stack>

      <Stack space="space.100">
        <Heading size="medium">Without Jira</Heading>
        <Text>The same engine and signed-record verifier run in a browser page: change a release and see what catches it, or tamper with a signed record. Nothing to install.</Text>
        <Link href="https://acirema792.github.io/traceline/" openNewTab>Open the Traceline playground</Link>
        <Link href="https://github.com/acirema792/traceline#readme" openNewTab>Source and review guide on GitHub</Link>
      </Stack>
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><Home /></React.StrictMode>);

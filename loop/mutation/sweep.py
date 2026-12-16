# Mutation sweep: removes each protection in loop/protections.json in a scratch copy and runs the suite.
# Usage: python3 loop/mutation/sweep.py <repo> <scratch-dir outside the repo> <out.json>
# ONLY=E21,S03 runs just those mutants.
import json, os, shutil, subprocess, sys, time
sys.path.insert(0, os.path.dirname(__file__))
from mutants import M
NOT_A_KILL = ["the README's mutation numbers match loop/mutation.json", 'speed (audit F5)']
REPO = sys.argv[1]; WORK = sys.argv[2]
def fresh():
    if os.path.exists(WORK): shutil.rmtree(WORK)
    shutil.copytree(REPO, WORK, ignore=shutil.ignore_patterns('node_modules', '.git', 'dist'), symlinks=True)
    os.symlink(os.path.join(REPO, 'node_modules'), os.path.join(WORK, 'node_modules'))
def run():
    out = os.path.join(WORK, '.vt.json')
    subprocess.run(['npx', 'vitest', 'run', '--reporter=json', f'--outputFile={out}'], cwd=WORK, capture_output=True, timeout=300)
    r = json.load(open(out))
    failed = [f"{os.path.basename(f['name'])} > {t['fullName']}" for f in r['testResults'] for t in f['assertionResults'] if t['status'] == 'failed']
    # A kill must come from a test of behaviour: the README and coverage checks read the source text, and the
    # storage timing test measures wall time, so their failures never count (they can only lower the count).
    failed = [f for f in failed if not any(x in f for x in NOT_A_KILL)]
    suite_errors = [os.path.basename(f['name']) for f in r['testResults'] if f['status'] == 'failed' and not any(t['status']=='failed' for t in f['assertionResults'])]
    return r['numTotalTests'], failed, suite_errors
fresh(); total, failed, errs = run()
assert not failed and not errs, ('baseline not green', failed, errs)
res = []
ONLY = set(filter(None, os.environ.get('ONLY', '').split(',')))
for mid, file, guard, find, repl in M:
    if ONLY and mid not in ONLY: continue
    fresh(); p = os.path.join(WORK, file); s = open(p).read()
    n = s.count(find)
    if n != 1: res.append({'id': mid, 'file': file, 'guard': guard, 'status': 'NOT_APPLIED', 'matches': n}); print(mid, 'NOT_APPLIED', n); continue
    open(p, 'w').write(s.replace(find, repl))
    tot, failed, errs = run()
    status = 'KILLED' if (failed or errs) else 'SURVIVED'
    res.append({'id': mid, 'file': file, 'guard': guard, 'status': status, 'failingTests': len(failed), 'suiteErrors': errs, 'caughtBy': failed[:3]})
    print(mid, status, len(failed), errs[:1])
json.dump({'baselineTests': total, 'mutants': res}, open(sys.argv[3], 'w'), indent=1)

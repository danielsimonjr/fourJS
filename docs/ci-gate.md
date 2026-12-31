## Required check: ci-gate

Branch protection on main requires Build, test, and checks, but not
Documentation checks from Doc Gates. The ci-gate commit status summarises the
newest run of every workflow on a pull request head commit, so requiring it
covers Documentation checks as well.

.github/workflows/ci-gate.yml runs on every pull request, with no path filter,
and on merge_group. It reads the newest run of every other workflow on the head
commit and publishes the status ci-gate:

- failure when any newest run concluded failure, cancelled, timed_out,
  action_required or startup_failure.
- pending while any newest run on the commit has not completed.
- success when every newest run completed with success, skipped or neutral,
  and also when no path-filtered workflow ran for the change.

The gate judges workflow runs, not individual jobs, so an evaluation normally
costs one API call to list the runs and one to post the status. It reads jobs
only for failed runs, at most three, to name the failing jobs.

The pull request run waits two minutes for the other workflows to register and
then evaluates once. It does not poll. Jobs on the self-hosted runners can
queue for hours, so instead, each time another workflow completes, the
workflow_run trigger evaluates the commit again and updates the same status.
The workflow lists those workflows by name, so a new workflow must be added to
that list to trigger a re-evaluation. Evaluations of one commit run one at a
time.

Allowed-failure checks: none. No workflow marks a job continue-on-error.

The status is written with the workflow token, which is read-only for pull
requests from forks. A fork pull request therefore gets no ci-gate status until
a maintainer re-runs it; there are no fork pull requests today.

An open pull request whose checks finished before this gate reached main has no
ci-gate status until something re-evaluates it: a new push, merging main into
the branch, or a re-run of one of its workflows.


# Running the SQL integration checks locally

The local project under `local-project` has its own project ID and PostgreSQL
port. It is not linked to any hosted Supabase project. Run every command below
from `supabase/tests/local-project` in PowerShell; do not run `supabase link` or
add `--linked`.

Requirements: Docker Desktop running and Supabase CLI. The
standard local Supabase stack is free to run on the machine. The test DB uses
PostgreSQL 17, matching the audited hosted project's major version.

```powershell
Set-Location "C:\Users\Intel\Documents\ChatGPT\Dispatrix\supabase\tests\local-project"
supabase start
```

For a clean test run, reset **only this disposable local database** before
loading the fixture. This command is destructive to this local test DB and is
not a command for a linked/hosted project:

```powershell
supabase db reset --local
$fixture = "..\fixtures\legacy_pre_compatibility_schema.sql"
$migration = "..\..\..\migrations\20261027000100_dispatrix_mvp_compatibility.sql"
$test = "..\dispatrix_mvp_integrity.sql"
supabase db query --local -f $fixture
supabase db query --local -f $migration
supabase db query --local -f $test
```

The SQL test wraps fixture rows in a transaction and rolls them back. The
legacy schema fixture and migration are committed before the test script, so
`supabase db reset` is needed again before repeating the full sequence. To stop
the local services without removing their local database volume, run
`supabase stop`.

The earlier project migrations cannot be used to bootstrap this fixture: the
initial-schema file is comment-only, and the following policy migration refers
to `public.trucks` before that relation exists in a fresh database. This
test-only project therefore loads an audited pre-compatibility schema snapshot
directly, then applies the target migration and tests against the isolated DB.

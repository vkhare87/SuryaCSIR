/**
 * Puts the made-up BD, PME and APAR story on the LOCAL practice database.
 *   npx tsx scripts/demo/loadBdPmeApar.ts
 * Each step signs in as the role that does it, so this also tests sign-in.
 * The address is fixed to this PC: it cannot write to the live database.
 */
import { execSync } from 'node:child_process';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { DIV, PEOPLE, runApars, runBusiness, runProjects, seedPeople, type Driver, type Who } from './bdPmeAparScenario';

const URL = 'http://127.0.0.1:54321';
const PASSWORD = 'Practice@1234'; // made up, for the practice logins on this PC only

const env = execSync('npx supabase status -o env', { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] });
const key = (name: string) => {
  const m = env.match(new RegExp(`^${name}="(.+)"`, 'm'));
  if (!m) throw new Error(`${name} not found: is the local Supabase running?`);
  return m[1];
};
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const must = <T>(r: { data: T; error: { message: string } | null }, what: string): T => {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data;
};

async function main() {
  const admin = createClient(URL, key('SERVICE_ROLE_KEY'), options);
  if (must(await admin.from('divisions').select('divCode').eq('divCode', DIV), 'check')?.length) {
    console.log('The demo is already on the practice database. Nothing changed.');
    return;
  }
  const ids = {} as Record<Who, string>;
  const clients = {} as Record<Who, SupabaseClient>;
  for (const who of Object.keys(PEOPLE) as Who[]) {
    const p = PEOPLE[who];
    const made = await admin.auth.admin.createUser({ email: p.email, password: PASSWORD, email_confirm: true });
    if (made.error || !made.data.user) throw new Error(`${p.email}: ${made.error?.message}`);
    const id = ids[who] = made.data.user.id;
    must(await admin.from('user_roles').delete().eq('user_id', id), 'roles');
    must(await admin.from('user_roles').insert({ user_id: id, role: p.role, division_code: p.staffId ? DIV : null, must_change_password: false }), 'roles');
    must(await admin.from('user_profiles').upsert({ user_id: id, email: p.email, active_role: p.role, must_change_password: false }), 'profile');
    clients[who] = createClient(URL, key('ANON_KEY'), options);
    const signIn = await clients[who].auth.signInWithPassword({ email: p.email, password: PASSWORD });
    if (signIn.error) throw new Error(`${p.email} sign-in: ${signIn.error.message}`);
  }
  const driver: Driver = {
    async admin(table, rows) { must(await admin.from(table).insert(rows), table); },
    async rpc(who, fn, args) { return must(await clients[who].rpc(fn, args), `${who} ${fn}`); },
    async insert(who, table, row) { return (must(await clients[who].from(table).insert(row).select('id').single(), table) as { id: string }).id; },
  };
  // The hub shows one open cycle; close the empty default one so it is this one.
  must(await admin.from('appraisal_cycles').update({ status: 'CLOSED' }).eq('status', 'OPEN'), 'cycle');
  await seedPeople(driver, ids);
  await runProjects(driver);
  const bd = await runBusiness(driver);
  const apar = await runApars(driver);
  console.log(JSON.stringify({ bd, apar }, null, 2));
}

void main().catch((e: Error) => { console.error(e.message); process.exitCode = 1; });

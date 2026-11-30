#!/usr/bin/env node
// Linkivo — database rules generator (v2.1.0).
//   node "@ Creator/tools/gen-rules.mjs"          writes "@ Creator/rules/database.rules.json" + snapshot in rules/history/
//   node "@ Creator/tools/gen-rules.mjs" --check  exits 1 when the committed file differs from the generated one
// Why a generator: the normal tree and the vault tree need identical validation, and the field limits already live in
// js/engine/schema.js. Generating from that one source keeps client sanitizers and database rules in step.
// The generated JSON is what the owner deploys (firebase deploy --only database); edit THIS file, not the JSON.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FOLDER, LINK, LINK_META, HISTORY, ACTIVITY, IMPORT_LOG, DEVICE, PROFILE_FIELDS, CLOCK_SKEW_MS } from '../../js/engine/schema.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// ---- reusable conditions (RTDB rules have no functions, so they are inlined as strings) -----------------------------
export const OWN = 'auth != null && auth.uid === $uid';
export const ACTIVE = "root.child('users').child($uid).child('profile').child('status').val() !== 'deleted'";
export const UNLOCKED = "(root.child('users').child($uid).child('lockState').child('app').val() !== true || root.child('session').child($uid).child('app').val() > now)";
export const VAULT = "root.child('session').child($uid).child('vault').val() > now";
const GATE = `${OWN} && ${ACTIVE} && ${UNLOCKED}`;
const VAULT_GATE = `${GATE} && ${VAULT}`;

function fieldRule(def) {
  if (def.t === 's') return `newData.isString() && newData.val().length <= ${def.max}` + (def.min > 0 ? ` && newData.val().length >= ${def.min}` : '');
  if (def.t === 'n') return `newData.isNumber() && newData.val() >= ${def.min} && newData.val() <= ${def.max}`;
  if (def.t === 'b') return 'newData.val() === true';
  if (def.t === 'ts') return `newData.isNumber() && newData.val() >= 0 && newData.val() <= now + ${CLOCK_SKEW_MS}`;
  throw new Error('unknown field type ' + def.t);
}

function recordRule(spec, writeCond) {
  const node = { '.write': writeCond };
  if (spec.required.length) node['.validate'] = `newData.hasChildren([${spec.required.map((k) => `'${k}'`).join(', ')}])`;
  for (const [k, def] of Object.entries(spec.fields)) node[k] = { '.validate': fieldRule(def) };
  node.$other = { '.validate': false };
  return node;
}

function collection(spec, key, readCond, writeCond, indexOn) {
  const node = { '.read': readCond };
  if (indexOn) node['.indexOn'] = indexOn;
  node[key] = recordRule(spec, writeCond);
  return node;
}

export function buildRules() {
  const userData = (readCond, writeCond) => ({
    folders: { $uid: collection(FOLDER, '$fid', readCond, writeCond, ['up']) },
    links: { $uid: collection(LINK, '$lid', readCond, writeCond, ['up']) },
    linkMeta: { $uid: collection(LINK_META, '$lid', readCond, writeCond) },
    history: { $uid: collection(HISTORY, '$hid', readCond, writeCond, ['ts']) },
    activity: { $uid: collection(ACTIVITY, '$aid', readCond, writeCond, ['ts']) }
  });
  const data = userData(GATE, GATE);
  const v = userData(VAULT_GATE, VAULT_GATE);

  return {
    rules: {
      // default deny: anything not listed below is closed
      '.read': false,
      '.write': false,

      users: {
        $uid: {
          // status is written ONLY by the Worker (admin access ignores rules); a missing status means "active".
          profile: {
            '.read': `${OWN} || root.child('admins').child(auth.uid).val() === true`,   // v2.4.3: admins may read profiles
            name: { '.write': `${OWN} && ${ACTIVE}`, '.validate': 'newData.isString() && newData.val().length <= 60' },
            createdAt: { '.write': `${OWN} && ${ACTIVE}`, '.validate': fieldRule({ t: 'ts' }) },
            lastLogin: { '.write': `${OWN} && ${ACTIVE}`, '.validate': fieldRule({ t: 'ts' }) },
            ...Object.fromEntries(Object.entries(PROFILE_FIELDS).map(([k, def]) => [k, { '.write': `${OWN} && ${ACTIVE}`, '.validate': fieldRule(def) }])),
            status: { '.write': false, '.validate': "newData.val() === 'active' || newData.val() === 'deleted'" },
            $other: { '.validate': false }
          },
          settings: {
            '.read': GATE,
            $key: { '.write': GATE, '.validate': "$key.matches(/^[a-zA-Z0-9_-]{1,40}$/) && ((newData.isString() && newData.val().length <= 200) || newData.isNumber() || newData.isBoolean())" }
          },
          // v2.6.3 (owner): per-address choice "blur / do not blur this link FOR ME" lives in the account: sens/<key> = 'b' (blur) | 's' (show). The key is the same short hash as the reports.
          sens: { '.read': `${OWN} && ${ACTIVE}`, $key: { '.write': `${OWN} && ${ACTIVE}`, '.validate': "$key.matches(/^[a-z0-9]{6,16}$/) && (newData.val() === 'b' || newData.val() === 's')" } },
          // v2.2.2: Recent imports follow the account (not part of the library, so the app lock gate is not needed) and the signed-in devices list.
          importLog: { '.read': `${OWN} && ${ACTIVE}`, $iid: recordRule(IMPORT_LOG, `${OWN} && ${ACTIVE}`) },
          devices: { '.read': `${OWN} && ${ACTIVE}`, $did: recordRule(DEVICE, `${OWN} && ${ACTIVE}`) },
          lockState: { '.read': `${OWN}` },                       // Worker writes it; readable before unlock so the lock screen can render
          vaultCount: { '.read': `${OWN} && ${ACTIVE}`, '.write': VAULT_GATE, '.validate': 'newData.isNumber() && newData.val() >= 0 && newData.val() <= 100000' },
          // v2.5.6: the device that moves records out of the normal tree (lock a folder, delete forever) writes a new timestamp here; every other device reconciles when it sees it change.
          // Same gate as the data it announces (own, active account, app lock open). It carries no data: a wrong value can only make other devices do one extra key-list check.
          meta: { purgeEpoch: { '.read': GATE, '.write': GATE, '.validate': 'newData.isNumber() && newData.val() > 0 && newData.val() < 100000000000000' } }
        }
      },

      folders: data.folders,
      links: data.links,
      linkMeta: data.linkMeta,
      history: data.history,
      activity: data.activity,

      vault: { $uid: { folders: v.folders.$uid, links: v.links.$uid, linkMeta: v.linkMeta.$uid, history: v.history.$uid } },

      // Worker-only trees: clients can read some of them, never write.
      secure: {},                                                  // no rule: closed to every client
      session: { $uid: { '.read': OWN } },
      jobs: { $uid: { '.read': `${OWN} && ${ACTIVE}` } },
      deletedAccounts: { '.indexOn': ['deleteAt'], $uid: { summary: { '.read': OWN } } },
      // v2.5.6 (owner): default values of the ordinary settings, edited by the owner in the Firebase console (the console ignores rules). Public read (guests and the login page need it, and it holds
      // nothing private); no client can write it. The app ignores any key or value that the settings catalog does not allow (js/core/app-defaults.js).
      appDefaults: { '.read': true, '.write': false },
      admins: { $uid: { '.read': 'auth != null && auth.uid === $uid' } },
      // v2.6.1: the shared master list of page details. A signed-in account reads ONE record by its key (the key is a hash: the address can not be read back from it); the node itself
      // can not be listed (no .read on metaMaster). Nobody writes from a client: only the Worker, through the service account (which ignores rules). metaHost (what the Worker learned
      // about a site) has no rule at all, so it is closed to every client.
      metaMaster: { $key: { '.read': 'auth != null', '.write': false } },
      // v2.6.2 (owner): "Blur sensitive content". sensitiveLists = the domain and word lists, public read, edited by the owner in the console (clients can not write), like appDefaults.
      // sensitiveReports/<key> = "Not a sensitive URL" votes: ONE vote per signed-in person (by/<uid>) and the counter n may only go up by 1 together with that vote; only admins can read the
      // votes, everybody signed in can read n. sensitiveSafe/<key> = the shared whitelist: public read; an entry can be added by a signed-in person only after 5 votes exist (or by an admin).
      sensitiveLists: { '.read': true, '.write': false },
      sensitiveSafe: { '.read': true, $key: { '.write': "auth != null && root.child('sensitiveSafe').child($key).val() === null && (root.child('sensitiveReports').child($key).child('n').val() >= 5 || root.child('admins').child(auth.uid).val() === true)", '.validate': "newData.val() === true && $key.matches(/^[a-z0-9]{6,16}$/)" } },
      sensitiveReports: {
        $key: {
          '.validate': '$key.matches(/^[a-z0-9]{6,16}$/)',
          '.read': "auth != null && root.child('admins').child(auth.uid).val() === true",
          // the counter: allowed for a person who has NOT voted yet; the validate makes it go up by exactly 1 AND demands that the same write also records this person's vote (newData.parent())
          // v2.6.3 (owner: "Undo report"): the vote can be WITHDRAWN. The counter then goes down by exactly 1 together with removing this person's own vote. Nobody else's vote can be touched.
          n: { '.read': 'auth != null', '.write': "auth != null && (root.child('sensitiveReports').child($key).child('by').child(auth.uid).val() === null || root.child('sensitiveReports').child($key).child('by').child(auth.uid).val() === true)",
               '.validate': "newData.isNumber() && ((newData.val() === (root.child('sensitiveReports').child($key).child('n').val() === null ? 0 : root.child('sensitiveReports').child($key).child('n').val()) + 1 && root.child('sensitiveReports').child($key).child('by').child(auth.uid).val() === null && newData.parent().child('by').child(auth.uid).val() === true) || (newData.val() === root.child('sensitiveReports').child($key).child('n').val() - 1 && root.child('sensitiveReports').child($key).child('by').child(auth.uid).val() === true && !newData.parent().child('by').child(auth.uid).exists()))" },
          by: { $uid: { '.write': "auth != null && auth.uid === $uid && (root.child('sensitiveReports').child($key).child('by').child($uid).val() === null || !newData.exists())", '.validate': 'newData.val() === true' } }   // create once, or withdraw; never rewrite
        }
      },
      // v2.6.3 (owner): every report, "sensitive" or "not sensitive", is also kept as ONE record per person and address, ready for an admin panel: sensitiveFeedback/<key>/<uid> =
      // { t: 's' | 'n', c: reason, o?: text for "other", m?: message, u: cleaned address, ts }. A person writes, changes and removes ONLY their own record (that is "Undo report") and reads it;
      // admins read everything. Nothing here changes what anybody sees: the shared whitelist above is still the only thing that reaches other people.
      sensitiveFeedback: {
        '.read': "auth != null && root.child('admins').child(auth.uid).val() === true",
        $key: {
          '.validate': '$key.matches(/^[a-z0-9]{6,16}$/)',
          $uid: {
            '.read': "auth != null && (auth.uid === $uid || root.child('admins').child(auth.uid).val() === true)",
            '.write': 'auth != null && auth.uid === $uid',
            '.validate': "newData.hasChildren(['t', 'c', 'u', 'ts'])",
            t: { '.validate': "newData.val() === 's' || newData.val() === 'n'" },
            c: { '.validate': 'newData.isString() && newData.val().matches(/^[a-z]{1,12}$/)' },
            o: { '.validate': 'newData.isString() && newData.val().length <= 40' },
            m: { '.validate': 'newData.isString() && newData.val().length <= 300' },
            u: { '.validate': 'newData.isString() && newData.val().length <= 300' },
            ts: { '.validate': 'newData.isNumber()' },
            $other: { '.validate': false }
          }
        }
      },
    }
  };
}

const text = () => JSON.stringify(buildRules(), null, 2) + '\n';

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = path.join(root, '@ Creator/rules/database.rules.json');
  if (process.argv.includes('--check')) {
    const same = fs.existsSync(target) && fs.readFileSync(target, 'utf8') === text();
    console.log(same ? 'rules file matches the generator' : 'ERROR rules file differs from the generator output: run gen-rules.mjs');
    process.exit(same ? 0 : 1);
  }
  const version = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).version;
  fs.writeFileSync(target, text());
  fs.mkdirSync(path.join(root, '@ Creator/rules/history'), { recursive: true });
  fs.writeFileSync(path.join(root, `@ Creator/rules/history/database.rules-v${version}.json`), text());
  console.log(`Wrote database.rules.json and history/database.rules-v${version}.json`);
}

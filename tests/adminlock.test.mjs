// Admin password: owner jobs need it, even on the signed-in owner tablet. Run against the Firestore emulator.
import fs from "node:fs"; import crypto from "node:crypto";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp, Timestamp } from "firebase/firestore";

const env = await initializeTestEnvironment({ projectId: "amed-cafe", firestore: { rules: fs.readFileSync(process.argv[2] || "firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 } });
await env.clearFirestore();
const owner = env.authenticatedContext("own", { email: "amedcaferest@gmail.com", email_verified: true }).firestore();
const staff = env.authenticatedContext("stf").firestore();
const S = "0123456789abcdefSALT", PASS = "Amed-Admin-2026!", H = crypto.createHash("sha256").update(S + PASS).digest("hex");
const meta = { updated: 1, cafe: "Amed Cafe", countryCode: "964", staffLink: "https://amedcaferest.com/staff/", expiryDays: 60, programs: [], showPerks: false, levels: [], rules: {}, offers: [], events: [], contact: { wa: "964750", join: false } };
await env.withSecurityRulesDisabled(async (c) => {
  const f = c.firestore();
  await setDoc(doc(f, "invites/AMED-SALEEM1"), { name: "Saleem" });
  await setDoc(doc(f, "staffclaims/stf"), { uid: "stf", code: "AMED-SALEEM1", name: "Saleem", t: 1 });
  await setDoc(doc(f, "customers/07501112222"), { name: "Sara", pin: "1234", code: "RWB535", visits: 3, cards: {}, log: [] });
  await setDoc(doc(f, "customers/07503334444"), { name: "Rawa", pin: "123456", code: "ZZZ999", visits: 1, cards: {}, log: [] });
  await setDoc(doc(f, "gifts/ABCDEFGHJKMNPQRS"), { status: "active", schema: 1, items: [{}], occasion: "birthday", from: "A", lang: "ku", createdBy: "x", createdByName: "X", createdAt: Timestamp.now() });
  await setDoc(doc(f, "matches/s-1"), { home: "A", away: "B", league: "L", kickoff: 1, status: "NS", source: "staff", updatedAt: Timestamp.now() });
});
let n = 0, bad = 0;
const t = async (name, p, ok) => { n++; try { await (ok ? assertSucceeds(p) : assertFails(p)); console.log("ok  ", name); } catch (e) { bad++; console.log("FAIL", name, String(e.message).slice(0, 160)); } };

// before a password is set: works as today
await t("no password yet: owner saves settings", setDoc(doc(owner, "settings/card"), { cafe: "Amed Cafe" }), true);
await t("no password yet: owner publishes cafe info", setDoc(doc(owner, "public/meta"), meta), true);
await t("unlocking impossible before a password exists", setDoc(doc(owner, "adminops/own"), { p: PASS, at: serverTimestamp() }), false);
// set the password
await t("staff cannot set the admin password", setDoc(doc(staff, "adminkey/main"), { s: S, h: H }), false);
await t("owner sets the admin password", setDoc(doc(owner, "adminkey/main"), { s: S, h: H }), true);
await t("nobody can read the scrambled password", getDoc(doc(owner, "adminkey/main")), false);
await t("nobody can delete it from the app", deleteDoc(doc(owner, "adminkey/main")), false);
// now locked
await t("locked: settings change refused (even owner tablet)", setDoc(doc(owner, "settings/card"), { cafe: "Hacked" }), false);
await t("locked: cafe info (WhatsApp number) change refused", setDoc(doc(owner, "public/meta"), { ...meta, contact: { wa: "999" } }), false);
await t("locked: staff management refused", setDoc(doc(owner, "invites/AMED-EVIL01"), { name: "Evil", perms: { all: true } }), false);
await t("locked: deleting a member refused", deleteDoc(doc(owner, "customers/07501112222")), false);
await t("locked: cancelling a gift refused", updateDoc(doc(owner, "gifts/ABCDEFGHJKMNPQRS"), { status: "void", voidAt: serverTimestamp(), voidBy: "own" }), false);
await t("locked: deleting a match refused", deleteDoc(doc(owner, "matches/s-1")), false);
await t("locked: changing the password refused", setDoc(doc(owner, "adminkey/main"), { s: S, h: "0".repeat(64) }), false);
await t("wrong password does not unlock", setDoc(doc(owner, "adminops/own"), { p: "guess123", at: serverTimestamp() }), false);
await t("fake time does not unlock", setDoc(doc(owner, "adminops/own"), { p: PASS, at: Timestamp.fromMillis(Date.now() + 9e9) }), false);
await t("nobody can read an unlock", getDoc(doc(owner, "adminops/own")), false);
// daily work still fine while locked
await t("locked: staff still edits a member (stamp/PIN)", updateDoc(doc(staff, "customers/07503334444"), { visits: 2 }), true);
await t("locked: staff still adds a member", setDoc(doc(staff, "customers/07505556666"), { name: "New", pin: "654321", code: "NEW123", visits: 0, cards: {}, log: [] }), true);
// phone change while locked: old number deleted only when the member really moved (same code, listed in previousPhones)
await t("phone change: new number created", setDoc(doc(staff, "customers/07509998888"), { name: "Rawa", pin: "123456", code: "ZZZ999", visits: 1, cards: {}, log: [], previousPhones: ["07503334444"] }), true);
await t("phone change: old number marked moved", updateDoc(doc(staff, "customers/07503334444"), { movedTo: "07509998888" }), true);
await t("phone change: old number deleted while locked", deleteDoc(doc(staff, "customers/07503334444")), true);
await t("fake move (different member code) cannot delete", setDoc(doc(staff, "customers/07501112222"), { name: "Sara", pin: "1234", code: "RWB535", visits: 3, cards: {}, log: [], movedTo: "07509998888" }).then(() => deleteDoc(doc(staff, "customers/07501112222"))), false);
// unlock
await t("right password unlocks", setDoc(doc(owner, "adminops/own"), { p: PASS, at: serverTimestamp() }), true);
await env.withSecurityRulesDisabled(async (c) => { const d = (await getDoc(doc(c.firestore(), "adminops/own"))).data(); globalThis.AT = d.at; });
await t("the typed password is removed right after", setDoc(doc(owner, "adminops/own"), { at: globalThis.AT }), true);
await env.withSecurityRulesDisabled(async (c) => { const d = (await getDoc(doc(c.firestore(), "adminops/own"))).data(); if ("p" in d) throw new Error("p still stored"); });
await t("the unlock time cannot be pushed forward", setDoc(doc(owner, "adminops/own"), { at: Timestamp.fromMillis(Date.now() + 9e9) }), false);
await t("unlocked: settings change works", setDoc(doc(owner, "settings/card"), { cafe: "Amed Cafe" }), true);
await t("unlocked: cafe info works", setDoc(doc(owner, "public/meta"), meta), true);
await t("unlocked: staff management works", setDoc(doc(owner, "invites/AMED-NEWGUY"), { name: "New guy" }), true);
await t("unlocked: deleting a member works", deleteDoc(doc(owner, "customers/07501112222")), true);
await t("unlocked: cancelling a gift works", updateDoc(doc(owner, "gifts/ABCDEFGHJKMNPQRS"), { status: "void", voidAt: serverTimestamp(), voidBy: "own" }), true);
await t("unlock of one account does not unlock another", setDoc(doc(staff, "customers/07505556666"), { name: "New" }).then(() => deleteDoc(doc(staff, "customers/07505556666"))), false);
// lock again
await t("lock again (delete the unlock)", deleteDoc(doc(owner, "adminops/own")), true);
await t("after locking: settings refused again", setDoc(doc(owner, "settings/card"), { cafe: "X" }), false);
// expiry: an unlock older than 10 minutes no longer counts
await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), "adminops/own"), { p: PASS, at: Timestamp.fromMillis(Date.now() - 11 * 60e3) }); });
await t("an unlock older than 10 minutes has expired", setDoc(doc(owner, "settings/card"), { cafe: "X" }), false);
console.log(`\n${n - bad}/${n} passed`);
await env.cleanup(); process.exit(bad ? 1 : 0);

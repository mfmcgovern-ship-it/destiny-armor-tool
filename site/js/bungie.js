// Bungie sign-in (OAuth, public client) and API calls, all from the browser.
import { BUNGIE_API_KEY, BUNGIE_CLIENT_ID } from "../config.js?v=dev";

const ROOT = "https://www.bungie.net";
const TOKEN_KEY = "bungie_token";
const STATE_KEY = "bungie_oauth_state";

export const configured = () =>
  BUNGIE_API_KEY && !BUNGIE_API_KEY.startsWith("PASTE") && BUNGIE_CLIENT_ID && !BUNGIE_CLIENT_ID.startsWith("PASTE");

export function signIn() {
  const state = crypto.randomUUID();
  sessionStorage.setItem(STATE_KEY, state);
  location.href = `${ROOT}/en/OAuth/Authorize?client_id=${encodeURIComponent(BUNGIE_CLIENT_ID)}&response_type=code&state=${state}`;
}

export function signOut() {
  localStorage.removeItem(TOKEN_KEY);
}

export function savedToken() {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY));
    if (t && t.expiresAt > Date.now() + 60_000) return t.accessToken;
  } catch { /* ignore */ }
  localStorage.removeItem(TOKEN_KEY);
  return null;
}

// Called on page load: if Bungie just sent us back with ?code=..., trade it for a token.
export async function finishSignInIfReturning() {
  const params = new URLSearchParams(location.search);
  const code = params.get("code");
  if (!code) return null;
  const expected = sessionStorage.getItem(STATE_KEY);
  sessionStorage.removeItem(STATE_KEY);
  history.replaceState(null, "", location.pathname); // drop ?code= from the address bar
  if (!expected || params.get("state") !== expected) throw new Error("Sign-in state didn't match. Please sign in again.");
  const res = await fetch(`${ROOT}/platform/app/oauth/token/`, {
    method: "POST",
    headers: { "X-API-Key": BUNGIE_API_KEY, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: BUNGIE_CLIENT_ID }),
  });
  const t = await res.json().catch(() => ({}));
  if (!res.ok || !t.access_token) throw new Error(`Bungie sign-in failed (${res.status}). ${t.error_description || ""}`);
  localStorage.setItem(TOKEN_KEY, JSON.stringify({
    accessToken: t.access_token,
    expiresAt: Date.now() + (Number(t.expires_in) || 3600) * 1000,
  }));
  return t.access_token;
}

export async function api(path, token, body) {
  let res;
  try {
    res = await fetch(`${ROOT}/Platform${path}`, {
      // Bungie inventory reads must not reuse a browser HTTP-cache snapshot after item actions.
      cache: "no-store",
      headers: { "X-API-Key": BUNGIE_API_KEY, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? {"Content-Type":"application/json"} : {}) },
      signal:AbortSignal.timeout(body ? 15000 : 30000),
      ...(body ? {method:"POST",body:JSON.stringify(body)} : {}),
    });
  } catch (err) { if (body) err.uncertain=true; throw err; }
  const j = await res.json().catch(() => null);
  if (!j || j.ErrorCode !== 1) {
    if (res.status === 401 || j?.ErrorStatus === "WebAuthRequired") {
      signOut();
      const err=new Error("Your Bungie sign-in expired. Sign in again.");
      err.stopBatch=true;
      throw err;
    }
    const err = new Error(`Bungie API error: ${j?.ErrorStatus || res.status} ${j?.Message || ""}` +
      (body && /scope|privilege|permission|403/i.test(`${j?.ErrorStatus} ${j?.Message} ${res.status}`) ?
        " Enable Move or equip Destiny items in the Bungie application, then sign out and sign in again." : ""));
    if (body && (!j || res.status >= 500)) err.uncertain=true;
    if (body && /scope|privilege|permission|403|throttle/i.test(`${j?.ErrorStatus} ${j?.Message} ${res.status}`)) err.stopBatch=true;
    throw err;
  }
  return j.Response;
}

// Profile components: 102 vault, 200 characters, 201/205 character inventories/equipment,
// 300 instances, 304 stats, 305 sockets, 310 reusable plugs, 800 collectibles.
export async function loadProfile(token) {
  const m = await api("/User/GetMembershipsForCurrentUser/", token);
  const mems = m.destinyMemberships || [];
  if (!mems.length) throw new Error("No Destiny 2 account found on this Bungie.net login.");
  const mem = mems.find((x) => x.membershipId === m.primaryMembershipId) || mems[0];
  return loadKnownProfile(token,{destinyMembershipId:mem.membershipId,destinyMembershipType:mem.membershipType,displayName:mem.bungieGlobalDisplayName || mem.displayName});
}

// Only use the known account for read-only diagnostics; writes still preflight with loadProfile.
export async function loadKnownProfile(token, identity) {
  const {destinyMembershipType:type,destinyMembershipId:id,displayName}=identity;
  const profile=await api(`/Destiny2/${type}/Profile/${id}/?components=102,103,200,201,205,206,300,304,305,310,800`,token);
  return Object.assign(profile,{destinyMembershipId:id,destinyMembershipType:type,displayName});
}
export const loadItem = (token,profile,id) => api(
  `/Destiny2/${profile.destinyMembershipType}/Profile/${profile.destinyMembershipId}/Item/${encodeURIComponent(id)}/?components=307`,token);

export const iconUrl = (path) => (path ? ROOT + path : "");

export const transferItem = (token,body) => api("/Destiny2/Actions/Items/TransferItem/",token,body);
export const setItemLock = (token,body) => api("/Destiny2/Actions/Items/SetLockState/",token,body);
export const equipItem = (token,body) => api("/Destiny2/Actions/Items/EquipItem/",token,body);
export const bucketCapacity = async hash => (await api(`/Destiny2/Manifest/DestinyInventoryBucketDefinition/${hash}/`)).itemCount;

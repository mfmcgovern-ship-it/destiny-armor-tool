import assert from "node:assert/strict";
import {farmLog} from "../site/js/farm-sync.js";
import {catalog, resolveRoll, statusFor, mountWeapons} from "../site/js/farm-weapons.js";

class Storage extends Map {
  get length() { return this.size; }
  key(i) { return [...this.keys()][i]; }
  getItem(k) { return this.get(k) ?? null; }
  setItem(k,v) { this.set(k,v); }
}
const dirs = new Map();
const root = {
  async getDirectoryHandle(name) {
    if (!dirs.has(name)) dirs.set(name, new Map());
    const files = dirs.get(name);
    return {
      entries: () => files.entries(),
      async getFileHandle(key) {
        let body = "";
        const handle = {
          kind:"file", getFile:async () => ({size:body.length,text:async () => body}),
          createWritable:async () => ({write:s => { body = s; },close:async () => {}})
        };
        files.set(key,handle);
        return handle;
      }
    };
  }
};
const name = "Tinasha's Mastery", perk = "Chill Clip", other = "Air Trigger";
const man = {items:{1:{n:name,t:3,r:5,src:"Iron Banner"},2:{n:"Gloves",t:2,r:6}},
  plugs:[perk,other].map(n => ({n,c:"frames"}))};
const index = catalog(man);
const one = resolveRoll(index," Tinasha’s  mastery ",["chill clip",""]);
const two = resolveRoll(index,name,[other,perk]);
assert.deepEqual(one,{name,perks:[perk]});
assert.throws(() => resolveRoll(index,"Gloves",[]));
assert.throws(() => resolveRoll(index,name,["bad"]));
assert.throws(() => resolveRoll(index,name,[perk,perk]));
const copy = (...traits) => ({name, where:"Vault", tier:2, traitSockets:traits.map(t => new Set(t))});
assert.equal(statusFor(two,[]),"Missing weapon");
assert.equal(statusFor(two,[copy([other,perk]),copy([perk])]),"Missing perks");
assert.equal(statusFor(two,[copy([other],["Other",perk])]),"Found · Vault");
assert.equal(statusFor({name,perks:[]},[copy()]),"Found · Vault");

const local = new Storage([["armor_wishlist_v1:123","unchanged"]]), remote = new Storage();
const a = farmLog("123",local), b = farmLog("123",remote);
a.change(one);
assert.equal(a.change(one),false);
await a.sync(root);
await b.sync(root);
assert.deepEqual(b.list(),a.list());
const original = a.list()[0].ids;
a.change(two, original);
b.change(null,original);
b.change({name,perks:[]});
await b.sync(root);
await a.sync(root);
await b.sync(root);
assert.deepEqual(a.list(),b.list());
assert.equal(b.list().length,2);
assert.throws(() => b.change(null,original));
for (const r of b.list()) b.change(null,r.ids);
await b.sync(root);
await a.sync(root);
assert.deepEqual(a.list(),[]);
a.change(two);
b.change({...two,perks:[perk,other]});
await a.sync(root);
await b.sync(root);
await a.sync(root);
assert.equal(a.list().length,1);
assert.equal(a.list()[0].ids.length,2);
a.change(null,a.list()[0].ids);
await a.sync(root);
await b.sync(root);
assert.deepEqual(b.list(),[]);
const separate = farmLog("124",local);
await separate.sync(root);
assert.deepEqual(separate.list(),[]);
assert.equal(dirs.get("destiny-farm-124").size,0);
await assert.rejects(farmLog("demo",local).sync(root));
assert.equal(local.getItem("armor_wishlist_v1:123"),"unchanged");
const dir = await root.getDirectoryHandle("destiny-farm-123");
const f = await dir.getFileHandle(crypto.randomUUID()+".json");
await (await f.createWritable()).write("bad");
assert.equal((await a.sync(root)).errors,1);
assert.deepEqual(a.list(),[]);

// Drive the form and conversion controls without Bungie or real user storage.
class Element {
  children = [];
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  focus() {}
}
const nodes = new Map(), $ = id => {
  if (!nodes.has(id)) nodes.set(id,new Element());
  return nodes.get(id);
};
globalThis.document = {querySelector:$,createElement:() => new Element()};
globalThis.window = {addEventListener(){}};
globalThis.Option = Element;
globalThis.localStorage = new Storage();
const inputs = [name,perk,""].map(value => ({value,focus(){}}));
const form = $("#roll-form");
form.querySelectorAll = () => inputs;
form.querySelector = $;
form.reset = () => inputs.forEach(input => input.value = "");
let released = 0;
const wish = {name:"Temporary build",weapons:[one]};
const refresh = () => render([], [wish]);
const render = mountWeapons("123",man,refresh,w => {
  assert.equal(w,wish);
  assert.equal(farmLog("123",localStorage).list()[0].name,name);
  released++;
  return true;
});
const submit = () => form.onsubmit({preventDefault(){}});
submit();
const card = () => $("#roll-list").children[0];
assert.equal(card().children[0].textContent,name);
card().children.at(-3).onclick();
inputs[2].value = other;
refresh();
submit();
assert.equal(card().children[3].textContent,perk+" + "+other);
assert.equal(released,0);
globalThis.confirm = () => true;
card().children.at(-1).onclick();
assert.equal($("#roll-list").children.length,0);
const convert = $("#roll-convert").children[0].children[1].children[0];
globalThis.confirm = () => false;
convert.onclick();
assert.equal(released,0);
globalThis.confirm = () => true;
convert.onclick();
assert.equal(released,1);
console.log("Standalone weapon form, inventory, conversion and sync checks passed.");

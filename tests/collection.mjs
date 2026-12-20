import assert from "node:assert/strict";
import { collection, mountCollection, pools } from "../site/js/collection.js";
import { parseProfile, discardPicks } from "../site/js/analysis.js";

const item = (id, cls, ...spirits) => ({
  id: String(id), name: pools[cls].item, cls, spirits, exotic: true, slot: "Class Item"
});
for (const [cls,p] of Object.entries(pools)) {
  const empty = collection([], cls);
  assert.equal(empty.cells.length, 64);
  assert.equal(empty.cells.filter(c => c.status === "farm").length, cls === "Titan" ? 4 : 3);
  const full = collection(empty.cells.map(({row,col},i) =>
    item(i,cls,"Spirit of the "+col,"Spirit of "+row)),cls);
  assert.equal(full.owned, 64);
  assert(full.cells.every(c => c.status === "owned"));
  assert.equal(full.extra, 0);
}

const id = "6917530000000000123";
const it = {itemHash:1,itemInstanceId:id,state:1};
const profile = {
  characters:{data:{abc:{classType:2}}},
  characterEquipment:{data:{abc:{items:[it]}}},
  itemComponents:{
    sockets:{data:{[id]:{sockets:[{plugHash:2,isEnabled:false},{plugHash:3},{plugHash:4}]}}},
    reusablePlugs:{data:{[id]:{plugs:{0:[{plugItemHash:5}]}}}}
  }
};
const man = {items:{1:{t:2,r:6,c:2,st:30,n:"Solipsism"}},plugs:{
  2:{n:"Spirit of the Star-Eater"},3:{n:"Spirit of Inmost Light"},
  4:{n:"Upgrade Armor"},5:{n:"Spirit of Verity"}
}};
const {armor} = parseProfile(profile,man);
assert.deepEqual(armor[0].spirits,["Spirit of the Star-Eater","Spirit of Inmost Light"]);
assert(armor[0].locked && armor[0].equipped);
const data = [...armor, ...armor, {...armor[0],id:"2",archetype:"Paragon"},
  item(3,"Titan","Spirit of the Bear","Spirit of Contact"),
  item(4,"Warlock","Spirit of Harmony"),item(5,"Warlock","Spirit of Unknown","Spirit of Verity"),
  item(6,"Warlock","Spirit of Harmony","Spirit of Verity")];
const book = collection(data,"Warlock");
assert.equal(book.owned,1);
assert.equal(book.total,5);
assert.equal(book.extra,1);
assert.equal(book.unknown.length,3);
assert.equal(book.cells[0].status,"multiple");
assert.equal(discardPicks(data).length,0);

// Exercise class switching, pair selection and copying without a browser.
const nodes = new Map();
const node = key => {
  if (!nodes.has(key)) nodes.set(key,{dataset:{},setAttribute(k,v){this[k]=v;}});
  return nodes.get(key);
};
const root = {
  querySelector:node,
  querySelectorAll(sel) {
    const book = sel === "[data-book]";
    const list = book ? Object.keys(pools) : Array.from({length:64},(_,i)=>String(i));
    return list.map(v => {const n=node(sel+v);n.dataset[book?"book":"pair"]=v;return n;});
  }
};
let copied;
Object.defineProperty(globalThis,"navigator",{configurable:true,value:{clipboard:{writeText(s){copied=s;}}}});
mountCollection(root,data,String);
assert.match(root.innerHTML,/2 \/ 128/);
assert.equal(node(".spirit-scroll").innerHTML.match(/data-pair=/g).length,64);
assert.match(node("[data-warning]").innerHTML,/3 unresolved/);
await node("[data-copy]").onclick({currentTarget:node("[data-copy]")});
assert.equal(copied,"(id:"+id+" or id:2)");
node("[data-book]Titan").onclick();
assert.match(node(".spirit-detail").innerHTML,/Bear \+ Contact/);
node("[data-pair]1").onclick();
assert.match(node(".spirit-detail").innerHTML,/Inmost Light \+ Synthoceps/);
assert.doesNotMatch(node(".spirit-detail").innerHTML,/data-copy/);
console.log("Collection, socket, switching and DIM tests passed");

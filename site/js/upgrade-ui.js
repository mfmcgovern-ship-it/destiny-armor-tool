import { allocate, materials } from "./investment.js?v=dev";
import { researchStatus } from "./research.js?v=dev";
import { rollInfo, STATS } from "./analysis.js?v=dev";

function amounts(values) {
  return values.map((n,i)=>n ? n.toLocaleString() + " " + materials[i] : "").filter(Boolean).join(" · ") || "0";
}

export function budgetPanel(panel, all, context, redraw) {
  const key = "upgrades_v1:" + context.key;
  if (!context.settings) {
    let saved;
    try { saved = JSON.parse(localStorage.getItem(key)); } catch {}
    context.settings = {
      reserve: Array.isArray(saved?.reserve) && saved.reserve.length === 4 ? saved.reserve : [50000,30,10,6],
      deferred: Array.isArray(saved?.deferred) ? saved.deferred : [],
      extra: saved?.extra === true
    };
  }
  const s = context.settings;
  const balances = context.balances ||= [...(context.wallet || [null,null,null,null])];
  const result = allocate(all,balances,s.reserve,s.deferred,s.extra);
  if (!panel) return result;
  function save() {
    try { localStorage.setItem(key,JSON.stringify(s)); } catch { context.temporary = true; }
    redraw();
  }
  result.toggle = id => {
    s.deferred = s.deferred.includes(id) ? s.deferred.filter(x=>x!==id) : [...s.deferred,id];
    save();
  };
  const open = panel.querySelector("details")?.open;
  const field = (n,i,type) => '<input type="number" min="0" step="1" placeholder="Unknown" aria-label="' +
    materials[i] + ' ' + type + '" data-field="' + type + '" data-i="' + i +
    '" value="' + (Number.isSafeInteger(n) ? n : "") + '">';
  const markup = '<p>' + researchStatus() + '</p><details' + (open ? ' open' : '') + '><summary><strong>Exotic budget · ' +
    (result.ready ? result.count + ' upgrades fit your reserves' : 'Enter missing balances or reserves to plan') +
    '</strong></summary><p>Budget follows the numbered order, then remaining S and A rolls. Filters only change visibility. Balances reset on inventory reload. Reserves and deferrals stay in this browser.</p>' +
    '<div class="mw-wallet"><b>Material</b><b>Available</b><b>Reserve</b>' +
    materials.map((m,i)=>'<span>'+m+'</span>'+field(balances[i],i,"available")+field(s.reserve[i],i,"reserve")).join("") +
    '</div><label><input type="checkbox" data-field="extra" ' + (s.extra ? 'checked' : '') +
    '> Allow an extra prism for level 4</label><p>Estimated from <a target="_blank" rel="noopener noreferrer" href="https://origin-static01.bungie.net/7/en/News/Article/twid_07_03_2025">Bungie’s exotic costs</a>. Verify in game before upgrading. No materials are spent.</p>' +
    '<div class="mw-remaining">' + (result.ready ? '<p>Spendable after plan · ' + amounts(result.left) + '</p>' : '') +
    (context.temporary ? '<p>Browser storage unavailable. Changes are temporary.</p>' : '') + '</div></details>';
  // Keep the active balance input in place while editing or tabbing between fields.
  if (panel.querySelector("details") && panel.dataset.account === context.key) {
    const template = document.createElement("template");
    template.innerHTML = markup;
    for (const selector of ["summary",".mw-remaining"]) {
      panel.querySelector(selector).replaceWith(template.content.querySelector(selector));
    }
  } else {
    panel.innerHTML = markup;
    if (panel.dataset) panel.dataset.account = context.key;
  }
  panel.onchange = e => {
    const input = e.target, {field,i} = input.dataset;
    if (!field) return;
    if (field === "extra") s.extra = input.checked;
    else (field === "reserve" ? s.reserve : balances)[i] = input.validity.valid && input.value !== "" ? input.valueAsNumber : null;
    save();
  };
  return result;
}

export function recommendation(r,i,esc) {
  const {score, factors, guides, stats, role, copies, covered, raid, grade, research} = r.rating;
  const plan = r.order ? "Budget #" + r.order : r.short ? "Short by " + amounts(r.short) :
    ["S","A"].includes(r.band) ? "Check balances" : "Outside budget plan";
  const button = '<button data-row="' + i + '"';
  return '<section class="mw-advice"><strong>' + grade + ' · ' + score + '/100 · ' + esc(role) +
    '</strong><br>' + amounts(r.cost) + ' · ' + plan +
    (research.delta ? '<br>Guide interest ' + (research.delta>0?'+':'') + research.delta + ' since last research' : '') +
    (research.changed ? '<br>Perk text changed ' + esc(research.changed) + '. Check the build before spending.' : '') +
    (covered ? '<br>Already masterworked on another copy. Check the difference first.' : '') +
    (raid ? '<br>Each example has a missing raid weapon. Look for substitutes.' : '') +
    '<details><summary>Why this roll · ' + copies.length + ' owned · ' + guides.length + ' guides</summary>' +
    '<p>' + Object.entries(factors).map(([k,v])=>k+' '+v).join(' · ') +
    '</p><p>Suggested stat priorities · ' + esc(stats.join(" → ")) + '</p>' +
    copies.map(a=>'<p>' + (a.id===r.item.id ? '<b>Pick</b> ' : '') +
      esc('…'+a.id.slice(-6)+' · '+(a.archetype || "Legacy")+' · T'+(a.tier||"–")+' · MW '+(a.masterworkLevel??"?")+
        (a.statsVerified ? ' · '+STATS.filter(([h])=>a.base[h]>0).map(([h,n])=>n+' '+a.base[h]).join(' / ')+' · '+rollInfo(a).label : ' · Unverified')) + '</p>').join("") +
    (guides.length ? '<p>Sample builds. Check replacements and the full guide before committing. Drafts use the selected roll and suggested stats.</p>' : '<p>No verified PvE example in this sample.</p>') +
    guides.map((g,j)=>'<p><a target="_blank" rel="noopener noreferrer" href="'+esc(g.url)+'">'+
      esc(g.sub+' · '+g.superName)+'</a> · '+esc(g.creator || 'Mobalytics')+' · Updated '+esc(g.date)+
      (g.favorites ? ' · '+g.favorites+' favorites' : '')+' · '+(g.checked ? 'Checked '+esc(g.checked) : 'Original sample')+
      '<br>'+esc(g.weapons.map(w=>w+(g.missing.includes(w) ? " (not found)" : " (owned)")).join(" · "))+
      ' '+button+' data-plan="'+j+'">Open planner draft</button></p>').join("") +
    '</details>' + button+'>'+(r.band==="Deferred" ? "Restore" : "Defer")+'</button></section>';
}

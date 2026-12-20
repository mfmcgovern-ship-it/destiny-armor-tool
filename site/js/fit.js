// Archetype fit: does a piece's archetype (its two strongest stats) feed what its set bonus or exotic perk uses?
// The stat lists are read by hand from the perk text; Bungie's data can't say which stats a perk relies on.
// A set or exotic missing from these lists is simply not checked.

// Archetype -> [primary, secondary] stat.
export const ARCH = {
  Brawler: ["Melee", "Health"], Bulwark: ["Health", "Class"], Colossus: ["Super", "Health"],
  Demolitionist: ["Grenade", "Class"], Grenadier: ["Grenade", "Super"], Gunner: ["Weapons", "Grenade"],
  Paragon: ["Super", "Melee"], Powerhouse: ["Weapons", "Super"], Reaver: ["Class", "Melee"],
  Siegebreaker: ["Health", "Grenade"], Skirmisher: ["Melee", "Weapons"], Specialist: ["Class", "Weapons"],
};

// Armor set -> stats its 2- and 4-piece bonuses use.
export const SET_FIT = {
  "Luminopotent": ["Weapons", "Grenade", "Class"], // fusion/heat weapons; ionic traces refill abilities
  "Iron Battalion Set": ["Weapons", "Super"],       // primary damage scales with Weapons; Super refund
  "Ferropotent": ["Weapons", "Health"],             // shield damage resistance; weapon ammo
  "Swordmaster": ["Melee", "Health"],               // sword and melee exhaust; block damage resistance
  "Iron Panoply Set": ["Health", "Weapons"],        // low-health weapon buffs, heals
  "Eutechnology": ["Weapons"],                      // Void weapon breaches
  "Techsec": ["Weapons"],                           // Kinetic damage
  "Smoke Jumper Set": ["Health", "Melee"],          // orb damage resistance; finisher heals
  "Disaster Corps Set": ["Weapons", "Health"],      // primary reload heals
  "Last Discipline": ["Weapons"],                   // primary reload; Special ammo
  "Veritas": ["Melee"],                             // finishers, powered melee
  "Thriving Survivor": ["Grenade", "Weapons"],      // grenade kills buff weapons
  "Seventh Seraph": ["Weapons", "Grenade"],         // Warmind Charges add Weapons and Grenade
  "Wildwood": ["Weapons"],                          // precision final blows
  "Exodus Down": ["Health"],                        // Armor Charge heals and damage resistance
  "Bushido": ["Weapons", "Health"],                 // reload heals; bow/shotgun/sword damage resistance
  "Dreambane": ["Grenade", "Melee"],                // grenade and melee stat bonuses
  "Crystocrene": ["Weapons", "Health"],             // ammo; Frost Armor
  "Shrewd Survivor": ["Weapons"],                   // heat weapons, SMGs, hand cannons
  "Sage Protector": ["Melee", "Grenade", "Class"],  // sword hits return grenade and class energy
  "Lustrous": ["Weapons", "Health"],                // Solar weapons; heals
  "First Ascent": ["Grenade"],                      // Transcendence grenade energy
};

// Exotic armor -> stats its perk uses. Exotic class items and Aeon pieces are left out: their perks
// are random or shared, so no archetype clashes with them.
export const EXOTIC_FIT = {
  // Hunter
  "Celestial Nighthawk": ["Super", "Weapons"], "Foetracer": ["Weapons", "Grenade"], "Knucklehead Radar": ["Weapons"],
  "Lucky Pants": ["Weapons"], "Lucky Raspberry": ["Grenade"], "Mechaneer's Tricksleeves": ["Weapons", "Health"],
  "Orpheus Rig": ["Super"], "Raiden Flux": ["Super"], "Shinobu's Vow": ["Grenade"], "St0mp-EE5": ["Weapons", "Health"],
  "The Dragon's Shadow": ["Weapons", "Class"], "Young Ahamkara's Spine": ["Grenade"],
  // Titan
  "ACD/0 Feedback Fence": ["Melee", "Health"], "Abeyant Leap": ["Class"], "Actium War Rig": ["Weapons"],
  "An Insurmountable Skullfort": ["Melee", "Health"], "Antaeus Wards": ["Class", "Health"], "Arbor Warden": ["Class", "Grenade"],
  "Armamentarium": ["Grenade", "Weapons"], "Ashen Wake": ["Grenade"], "Blastwave Striders": ["Melee", "Grenade"],
  "Citan's Ramparts": ["Class", "Weapons"], "Crest of Alpha Lupi": ["Class", "Health", "Super"],
  "Cuirass of the Falling Star": ["Super", "Melee"], "Doom Fang Pauldron": ["Super", "Melee"], "Dunemarchers": ["Melee"],
  "Hallowfire Heart": ["Grenade", "Class", "Super"], "Heart of Inmost Light": ["Grenade", "Melee", "Class"],
  "Helm of Saint-14": ["Super", "Weapons"], "Icefall Mantle": ["Class", "Super", "Health"], "Khepri's Horn": ["Class"],
  "Loreley Splendor Helm": ["Class", "Health"], "Mask of the Quiet One": ["Health"], "Melas Panoplia": ["Melee"],
  "No Backup Plans": ["Melee", "Weapons", "Health"], "One-Eyed Mask": ["Health", "Weapons"], "Peacekeepers": ["Weapons"],
  "Peregrine Greaves": ["Melee"], "Point-Contact Cannon Brace": ["Melee"], "Praxic Vestment": ["Melee", "Weapons"],
  "Pyrogale Gauntlets": ["Super"], "Second Chance": ["Melee"], "Severance Enclosure": ["Melee"], "Stronghold": ["Health"],
  "Synthoceps": ["Melee", "Super", "Weapons"], "The Path of Burning Steps": ["Weapons"],
  "Ursa Furiosa": ["Super", "Grenade", "Health"], "Wishful Ignorance": ["Super", "Melee"], "Wormgod Caress": ["Melee", "Weapons"],
  // Warlock
  "Apotheosis Veil": ["Super", "Melee", "Grenade"], "Astrocyte Verse": ["Class", "Super"], "Ballidorse Wrathweavers": ["Super"],
  "Boots of the Assembler": ["Class"], "Briarbinds": ["Class"], "Cenotaph Mask": ["Weapons"], "Chromatic Fire": ["Weapons"],
  "Claws of Ahamkara": ["Melee"], "Contraverse Hold": ["Grenade", "Health"], "Crown of Tempests": ["Grenade", "Melee", "Super"],
  "Dawn Chorus": ["Super", "Melee"], "Deimosuffusion": ["Class", "Health"], "Eunoia": ["Super"],
  "Eye of Another World": ["Grenade", "Melee", "Class"], "Fallen Sunstar": ["Grenade", "Melee", "Class"],
  "Felwinter's Helm": ["Melee"], "Geomag Stabilizers": ["Super"], "Getaway Artist": ["Grenade"],
  "Karnstein Armlets": ["Melee", "Health"], "Lunafaction Boots": ["Class", "Weapons"], "Mantle of Battle Harmony": ["Weapons", "Super"],
  "Mataiodox\u00eda": ["Melee"], "Necrotic Grip": ["Melee"], "Nezarec's Sin": ["Grenade", "Melee", "Class"],
  "Nothing Manacles": ["Grenade"], "Ophidian Aspect": ["Weapons", "Melee"], "Osmiomancy Gloves": ["Grenade"],
  "Phoenix Protocol": ["Super"], "Promethium Spur": ["Class", "Weapons"], "Rain of Fire": ["Weapons", "Class"],
  "Rime-coat Raiment": ["Grenade"], "Sanguine Alchemy": ["Class", "Weapons"], "Secant Filaments": ["Class", "Super"],
  "Skull of Dire Ahamkara": ["Super"], "Speaker's Sight": ["Grenade", "Class"], "Starfire Protocol": ["Grenade", "Weapons"],
  "Stormdancer's Brace": ["Super"], "Sunbracers": ["Grenade", "Melee"], "Swarmers": ["Grenade", "Melee"],
  "The Stag": ["Class", "Health"], "Transversive Steps": ["Weapons"], "Verity's Brow": ["Grenade", "Weapons"],
  "Vesper of Radius": ["Class"], "Wings of Sacred Dawn": ["Weapons", "Super"], "Winter's Guile": ["Melee"],
};

// What a piece's set or exotic wants, and how well its archetype feeds that.
// level: 2 = the archetype's main stat is used, 1 = only its second stat, 0 = neither (a misfit), null = not checked.
export function fitOf(a) {
  const wants = a.exotic ? EXOTIC_FIT[a.name] : SET_FIT[a.set];
  const st = ARCH[a.archetype];
  if (!wants || !st) return { level: null, wants: wants || [], group: "" };
  const level = wants.includes(st[0]) ? 2 : wants.includes(st[1]) ? 1 : 0;
  return { level, wants, group: a.exotic ? a.name : a.set };
}

export const FIT_LABEL = { 2: "Fits", 1: "Second stat fits", 0: "Misfit" };

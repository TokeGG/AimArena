# Theomachy: look and quality targets

Theomachy grew out of Aim Arena 0.29.20 and replaced it with version 0.30.0. It keeps the shooting, movement, powers, ranks, accounts and online code. What you see is new and original.

## Idea

Greek gods fight each other at night in a Roman colosseum lit by fire. The screens are painted like Athenian red-figure pottery.

Not wanted: a white or bright arena, flat-shaded or low-polygon art, plain coloured boxes, guns, lettering that fakes Greek, anything taken from another game.

## The gods

All of them fight from afar and play exactly the same. Each one attacks the way the stories say.

| God | Holds | How the shot leaves |
| --- | --- | --- |
| Zeus | nothing | lightning from his open hand, which pushes out at the target |
| Poseidon | trident | a lance of seawater from the points; the staff dips at the target |
| Athena | spear | golden light from the point; the staff dips at the target |
| Hades | bident | cold fire from between the points; the staff dips at the target |
| Artemis | bow | a real arrow with moonlight on it: three fingers hook the string, the bow bends, she lets go, the arrow flies and stays in what it hits, and she reaches for the next (`bowAt` in `weapon.js`) |

Staffs stand upright in the hand, never level like a javelin, and their tips stay on your screen. Only the bow takes two hands. Nobody raises the other hand for a power and nothing appears round the crosshair: when a power is ready, the lightning, the arrow or the staff's tip turns to that power's colour (`VFX_COLOR` in `vfxdata.js`, one colour each, checked by `test/powers.mjs`), for you and for everyone who sees you. The numbers live in `HOLD` (`weapon.js`), the poses next to `carry` (`knight.js`), your own hand in `FIT` (`fphands.js`) and the cast in `THROW` (`main.js`).

Ares rests until there is a fair way to fight with a blade. His shape is in `art/gods`, his fire is style 3 in `godshots.js`.

## Skins

`skins.js` lists every skin, how it is earned and what it looks like; the server checks what an account may wear (`clampLook` in `sim.js`, `whoOf` in `server.js`). Everything that counts towards a skin only goes up: the level, the best rating ever (`peak`), and matches won and enemies taken down per god (`gods`).

| Kind | For | Earned by | How it is made |
| --- | --- | --- | --- |
| Statues: marble, old bronze, obsidian, night sky, solid gold | every god | level 5, 10, 18, 25; Gold rank | the god's own body, drawn as one material |
| Outfits, two per god | that god | 5 matches won; 100 enemies taken down as that god | the god's own body with cloth, metal and hair in other colours, some with light moving in the cloth |
| Legends, one per god | that god | Diamond rank | a body of its own on the same skeleton |

All of them are drawn by one shader program (`godskin.js`), told apart by numbers: a second program would have to be built in the middle of a match and stop the picture. Which part of a god is skin, cloth, metal or hair is in `models/god-<god>-parts.webp`, written by `art/god_parts.py`. Weapons and your own hands wear the skin too, the outline in the team's colour always stays, and a skin's shot colour is used until you pick one yourself.

A legend is hit in the same shape as the god it belongs to. Its armour is therefore pressed in until that shape covers it (`slim`, `mould` in `art/god_rig.py`; `test/hitshape.mjs` checks).

## The powers

`skillfx.js` decides when something plays, `powerfx.js` draws the big pieces: signs on the sand (Greek key, laurel, the sun of Vergina, thorns, frost, cracked lava, a whirlpool), the scaled shield bubble, vines, ice, the smoke and the wind dome. The ram, the hook and its chain are modelled in `art/power_props.py`.

Shots have no limit. A limit can be set in the dev panel (Game options, Shots per round).

## Colours and type

| Name | Hex | Use |
| --- | --- | --- |
| Glaze | `#15100E` | Ground of every screen |
| Clay | `#D4652F` | Figures, frames, the one main action |
| Bone | `#EBDCC0` | Reading text |

Team blue and red are used only for teams: name plate, ring on the sand, outline light. GFS Neohellenic for everything, in sentence case.

## Quality targets

- Every surface has colour, normal and roughness maps, and light from a real sky plus baked firelight.
- Fingers close on what they hold; nothing floats beside a hand.
- 60 fps at 1080p on a mid-range PC on High. Fast stays for weaker ones.

## Fair play

- What you see matches what you can hit: pillars and walls keep the exact shape the server uses (`test/pillars.mjs`).
- Team maps stay point-mirrored.
- Players stand out from every background at full range.
- Your own weapon stays clear of the crosshair. So does your own shot: `mine` in `godshots.js` makes it slim, short and dim round the crosshair for you alone (`test/shots.mjs`).

## Hits

What you see is what you hit. `hitshape.js` is the body of each god as rounded rods (head, torso, shoulders, arms) and a block for the stride of the legs, placed by nine joints measured on the real models for standing, running every way, crouching and looking up and down. Server and browser use the same routine (`rayPlayer` in `sim.js`). `test/hitshape.mjs` shoots at points taken from the skin of every god in every movement; 96% or more must count.

A shot is judged from the picture you clicked on: your eye between two steps (`eyeAt`, sent as `sf`), your aim at the click, and the others as they stood at the moment you were being shown (`vt`), turned, leaning and half crouched as drawn (`rewound` in `game.js`). A new god or a skin that changes the body has to keep these proportions, or be measured and added. In the dev panel "Show hit volumes" draws the shape as dots.

## Running it on your own computer

`node scripts/dev.mjs`, then http://localhost:3200. You are always signed in there as the owner, so the dev panel is at hand. That works only on this computer and never on a hosted server (`localOwnerFor` in `server.js`, `test/localowner.mjs`).

## Making the models

Run every script from the project folder.

1. `art/god_run.py -- <god>` (Blender) turns a generated shape into `art/gods/<god>.glb` with hands, face and skeleton.
2. `node scripts/rig-god.mjs <god>` writes `models/god-<god>.glb`. The legends are `zeus2` to `artemis2`; the pictures on the Skins page are `icons/skins-<god>.webp`, nine side by side in the order of `skinsOf(god)`.
3. `art/god_arms.py` writes the weapons, `art/colosseum*.py` the arena and its light.
4. `node scripts/pack-fleche.mjs` packs what the game serves (`node scripts/pack-fleche.mjs god-zeus2` only that one). Raise `MODEL_REV` in `knight.js` or `?v=` in `weapon.js` so browsers fetch the new files.

Sources and licences are in `CREDITS.md`.

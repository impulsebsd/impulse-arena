# Credits

Impulse Arena’s arenas, weapons, interface, and sound are original. The Skitter is an original Impulse model. Caster, Bulwark, and the Kiln Warden use rigged CC0 character models, repacked for the web (unused clips removed, mesh quantization, meshopt compression). The geometry and the clips that remain on those three are the authors’.

## Skitter

- **Model:** original arachnid-beetle kiln creature
- **Author:** Impulse Arena
- **Source:** [tools/blender/skitter.py](tools/blender/skitter.py) builds the mesh, the rig, the clips, and the baked maps in Blender
- **License:** original, same terms as the rest of this project

Clips: Idle, Walk (also used for the run), Attack, Hit, Death. The game still fits the figure to the same height and uses the same hitbox, speed, and lunge.

## Caster

- **Model:** Skeleton Mage, KayKit Skeletons Character Pack 1.0
- **Author:** Kay Lousberg
- **Source:** https://kaylousberg.com and https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0
- **License:** CC0 1.0 Universal

Clips used: Idle, Walking_A, Running_A, Spellcast_Shoot, Hit_A, Death_A.

## Bulwark

- **Model:** Skeleton Warrior and Skeleton Shield Large A, KayKit Skeletons Character Pack 1.0
- **Author:** Kay Lousberg
- **Source:** https://kaylousberg.com and https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0
- **License:** CC0 1.0 Universal

Clips used: Idle, Walking_A, Running_A, 1H_Melee_Attack_Chop, Hit_A, Death_A. The large shield is parented to the right hand. Ember cracks on the shield brighten as it takes damage.

## Kiln Warden

- **Model:** Dragon Evolved, Ultimate Monsters
- **Author:** Quaternius
- **Source:** https://quaternius.com/packs/ultimatemonsters.html
- **License:** CC0 1.0 Universal

Clips used: Flying_Idle, Fast_Flying, Headbutt, HitReact, Death. The dragon is scaled to the boss’s height. Below half health the chest core flares.

## Runners

Remote players use Quaternius’s Swat from Ultimate Modular Characters, recolored for the kiln and packed as `public/models/fighter.glb`.

- **Model:** Swat, Ultimate Modular Characters
- **Author:** Quaternius
- **Source:** https://quaternius.com/packs/ultimatemodularcharacters.html
- **License:** CC0 1.0 Universal

The sidearm that shipped on the rig is hidden. The rifle is the Rifle from Quaternius’s Sci-Fi Gun pack (https://quaternius.com/packs/scifigun.html, also CC0), skinned to the right hand bone. Charcoal plate covers the suit. Bone is only the knee pads and gloves. Carmine is the mask and the belt. The visor is its own mesh so each runner’s accent glows there.

Clips kept from the pack: Idle (Idle_Gun), Run, StrafeLeft (Run_Left), StrafeRight (Run_Right), Shoot (Gun_Shoot), Death. The figure is about 1.85 m.

## Engine

- **three.js** by the three.js authors, MIT License. https://github.com/mrdoob/three.js

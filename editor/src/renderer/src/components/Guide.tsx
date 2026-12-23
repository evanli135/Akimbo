// The Guide: a short, task-first manual inside the editor (F1, the Guide button in the top bar,
// or "How animation works" next to a clip field). Written for someone making their first game.
// Keep every page short: what it is, how to do it, the one or two things that trip people up.

import { Fragment, useEffect, useState, type Dispatch, type ReactNode } from 'react';
import { Icon, type IconId } from './icons';
import type { EditorAction } from '../model/store';
import type { Project } from '../model/types';
import { copyOf, openProject } from './openCopy';

type Status = 'works' | 'doable' | 'missing';

const Code = ({ children }: { children: string }) => <pre className="guide-code">{children.trim()}</pre>;
/** `start`: continue the numbering after a code block. */
const Steps = ({ children, start }: { children: ReactNode; start?: number }) => <ol className="guide-steps" start={start}>{children}</ol>;
const Note = ({ children }: { children: ReactNode }) => <p className="guide-note">{children}</p>;
const Limit = ({ children }: { children: ReactNode }) => <p className="guide-limit"><b>Not yet:</b> {children}</p>;
const K = ({ children }: { children: ReactNode }) => <code className="guide-k">{children}</code>;

const LABEL: Record<Status, string> = { works: 'Works', doable: 'Doable', missing: 'Missing' };

/** A recipe: each part of the game, how you'd build it, and whether that's possible today. */
function Recipe({ rows }: { rows: [Status, string, ReactNode][] }) {
  return (
    <table className="guide-recipe">
      <tbody>
        {rows.map(([s, part, how]) => (
          <tr key={part}>
            <td><span className={`guide-status ${s}`}>{LABEL[s]}</span></td>
            <th>{part}</th>
            <td>{how}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Screenshots in assets/guide/<name>.png, bundled as URLs. */
const SHOTS = Object.fromEntries(
  Object.entries(import.meta.glob('../assets/guide/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>).map(
    ([path, url]) => [path.split('/').pop()!.replace(/\.png$/, ''), url],
  ),
);

/**
 * A screenshot: `<Shot name="treasure-block-fields" caption="…" />` (assets/guide/<name>.png),
 * or `<Shot src={url} />`. Renders nothing if the image isn't there. Click to see it larger.
 */
export function Shot({ name, src, caption }: { name?: string; src?: string; caption?: ReactNode }) {
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    if (!zoom) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setZoom(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [zoom]);
  const url = src ?? (name ? SHOTS[name] : undefined);
  if (!url) return null;
  const alt = typeof caption === 'string' ? caption : (name ?? '');
  return (
    <figure className="guide-shot">
      <button className="guide-shot-img" onClick={() => setZoom(true)} title="Click to enlarge">
        <img src={url} alt={alt} draggable={false} />
      </button>
      {caption && <figcaption>{caption}</figcaption>}
      {zoom && (
        <div className="guide-zoom" role="dialog" aria-label="Screenshot" onPointerDown={(e) => { e.stopPropagation(); setZoom(false); }}>
          <img src={url} alt={alt} />
        </div>
      )}
    </figure>
  );
}

/** Who does a step: you (fields and contracts), the engine (rules), an agent (code), or a field's value. */
type Who = 'you' | 'engine' | 'agent' | 'fields';
const WHO: Record<Who, string> = { you: 'You', engine: 'Engine', agent: 'Agent code', fields: 'Fields' };

const Chip = ({ who }: { who: Who }) => <span className={`guide-who ${who}`}>{WHO[who]}</span>;

/** "What happens": a chain of steps with arrows, each tagged with who does it. Wraps when narrow. */
export function Flow({ steps }: { steps: { who: Who; text: ReactNode }[] }) {
  return (
    <ol className="guide-flow">
      {steps.map((st, i) => (
        <li key={i} className="guide-flow-item">
          <div className={`guide-flow-step ${st.who}`}>
            <Chip who={st.who} />
            <span>{st.text}</span>
          </div>
          {i < steps.length - 1 && (
            <svg className="guide-flow-arrow" width="18" height="12" viewBox="0 0 18 12" aria-hidden>
              <path d="M1 6h14M11 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          )}
        </li>
      ))}
    </ol>
  );
}

/** The four colors of a Flow, on one line: for the top of a how-to page. */
export function Legend() {
  return (
    <p className="guide-legend">
      {(Object.keys(WHO) as Who[]).map((w) => <Chip key={w} who={w} />)}
    </p>
  );
}

/** The classes a how-to makes: class, what it extends, what you set. */
export function Parts({ rows }: { rows: [string, string, ReactNode][] }) {
  return (
    <table className="guide-recipe guide-parts">
      <thead>
        <tr>
          <th>Class</th>
          <th>Extends</th>
          <th>What you set</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([cls, ext, set]) => (
          <tr key={cls}>
            <th><K>{cls}</K></th>
            <td>{ext}</td>
            <td>{set}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The finished how-to projects (editor/examples/<id>.akimbo.json), loaded only when opened. */
const EXAMPLES = Object.fromEntries(
  Object.entries(import.meta.glob('../../../../examples/*.akimbo.json', { import: 'default' }) as Record<string, () => Promise<Project>>).map(
    ([path, load]) => [path.split('/').pop()!.replace(/\.akimbo\.json$/, ''), load],
  ),
);

/** What a page needs from the editor to open a project. */
interface GuideCtx {
  open?: (example: Project) => void;
}
let ctx: GuideCtx = {};

/** "Open the finished project": opens your own copy of examples/<id>.akimbo.json. Hidden if it doesn't exist. */
export function OpenExample({ id, label = 'Open the finished project' }: { id: string; label?: string }) {
  const [busy, setBusy] = useState(false);
  const load = EXAMPLES[id];
  const open = ctx.open;
  if (!load || !open) return null;
  return (
    <p className="guide-example">
      <button
        className="btn sm guide-btn"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            open(structuredClone(await load()));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Icon name="directory" size={14} />
        {label}
      </button>
      <span className="guide-example-note">Opens a copy; the example stays as it is.</span>
    </p>
  );
}

interface Page {
  id: string;
  title: string;
  icon: IconId;
  /** Nav heading ("Basics", "How to"); a heading shows where it changes. Unset = "Basics". */
  section?: string;
  body: ReactNode;
}

export const GUIDE: Page[] = [
  {
    id: 'start',
    title: 'Start here',
    icon: 'spark',
    body: (
      <>
        <p>Akimbo has three ideas. Learn these and the rest is details.</p>
        <dl className="guide-ideas">
          <dt>Things</dt>
          <dd>Everything in a level is a node: the player, a coin, a camera. Each node is an instance of a <b>class</b> (Player, Coin, or one you make). Change the class and every instance follows.</dd>
          <dt>Fields</dt>
          <dd>The knobs on a class: Max Speed, Jump Height, Health. Set them in the Inspector's <b>Traits</b> tab. Add your own fields too.</dd>
          <dt>Behaviors</dt>
          <dd>What a class does, written as rules in plain English: <i>when it runs</i>, <i>what it may change</i>, and an <i>intent</i>. When you press <b>Ship</b>, an AI agent writes the code, and the engine holds that code to your rules.</dd>
        </dl>
        <h3>Your first five minutes</h3>
        <Steps>
          <li>Press <b>Play</b> (top bar). Move with the arrow keys, jump with Space.</li>
          <li>Stop. Click the Player, open <b>Traits</b>, and raise <b>Jump Height</b>. Play again.</li>
          <li>In the Browser, open <b>Library</b> and drag an Enemy onto the stage.</li>
          <li>Pick the Paint tool (<K>B</K>) and paint some blocks.</li>
          <li>Open the Player's <b>Behaviors</b> tab to see the rules that make it move.</li>
        </Steps>
        <Note>Right-click anything for its actions. <K>?</K> lists every shortcut.</Note>
      </>
    ),
  },
  {
    id: 'behaviors',
    title: 'Making things happen',
    icon: 'rule',
    body: (
      <>
        <p>A behavior is a contract: the rules are enforced by the engine, the code inside is written by an agent.</p>
        <Steps>
          <li>Select a class (or an instance of it) and open <b>Behaviors</b>.</li>
          <li>Click <b>+ Behavior</b>. Start from a template (Hop, Chase, Animate…) or blank.</li>
          <li>Pick <b>when it runs</b>: every tick, every N seconds, when an event fires, on touching something.</li>
          <li>Say <b>what it may change</b> (<K>writes velocity.x</K>) and <b>what it may look at</b> (<K>reads Player</K>).</li>
          <li>Write the <b>intent</b> in one or two sentences. Be specific about numbers.</li>
          <li><b>Publish</b>, then <b>Ship</b>. The agent writes it; the status turns green when it passes.</li>
        </Steps>
        <Code>{`
behavior Slime.Hop
  runs every 2 s, only if grounded
  writes velocity.y
  intent: Hop straight up about 2 tiles.
`}</Code>
        <h3>Checking the agent's work</h3>
        <p><b>Checkpoints</b> are things that must be true; Ship runs the game and rejects code that breaks them. To compare before and after a run, remember a value first:</p>
        <Code>{`
behavior Player.Regenerate
  runs every 15 s
  emits Change
  before running, remember prev_health as health
  after running, health is prev_health + 1 or health is max_hp
  intent: Heal one point.
`}</Code>
        <h3>Limits: promises the engine keeps</h3>
        <p>Right-click any number field → <b>Limit…</b> to keep it in a range on every instance: <K>health</K> at most <K>max_hp</K>. The engine enforces it whatever changes the field (a behavior, a potion, a hit), so an agent's mistake can't break it. Subclasses inherit it.</p>
        <Note>Behaviors can only change their own node. To affect someone else, send them an event and let their behavior react (see <i>Events</i>).</Note>
      </>
    ),
  },
  {
    id: 'animation',
    title: 'Animation',
    icon: 'frames',
    body: (
      <>
        <p>Animation is three pieces working together:</p>
        <dl className="guide-ideas">
          <dt>Clips</dt>
          <dd>Named loops of frames that come with the art: <K>idle</K>, <K>run</K>, <K>jump</K>, <K>fall</K>, <K>walk</K>.</dd>
          <dt>The animation field</dt>
          <dd>Every node has an <b>Animation</b> field: the clip playing right now. Change it and the new clip starts from frame one.</dd>
          <dt>Animation rules</dt>
          <dd>A list on the class: <i>play jump when not grounded</i>, <i>play run when moving</i>, <i>play idle otherwise</i>. The engine picks the first that holds, every tick. No code.</dd>
        </dl>
        <p>
          All three live in the Inspector's <b>Animation</b> tab: the sprite, each clip playing, and the rules. During Play, the rule that's playing lights up.
        </p>

        <h3>1. Pick the art</h3>
        <p>Click the big picture at the top of the Inspector and choose a sprite sheet: one of yours (see <i>Drawing your own art</i>) or a built-in one. On a class, every instance gets it. The Animation field then shows each clip on that sheet, playing live.</p>

        <h3>2. Make it switch clips</h3>
        <Steps>
          <li>Open the <b>Animation</b> tab. Press <b>Add rules</b> (or <b>Use rules instead</b>, if code picks the clip now): rules for jump, fall, run and idle fill in from the clip names.</li>
          <li>Edit a condition, reorder with the arrows, or click a <b>+ clip</b> chip to add a rule for another clip. The first rule that holds wins.</li>
          <li>Press Play. That's it: rules need no Ship.</li>
        </Steps>
        <p>Need something rules can't say? Write it as code instead:</p>
        <Steps>
          <li>Behaviors → <b>+ Behavior</b> → <b>Animate</b>.</li>
          <li>Edit the intent to say exactly when each clip plays.</li>
          <li>Publish and Ship.</li>
        </Steps>
        <Code>{`
behavior Player.Animate
  runs every tick
  writes animation
  always animation is in clips
  intent: Play jump while rising, fall while falling,
    run when moving on the ground, idle otherwise.
`}</Code>
        <p>The line <K>always animation is in clips</K> is a check: if the code ever asks for a clip the sheet doesn't have, Ship catches it.</p>

        <h3>3. Common jobs</h3>
        <ul className="guide-list">
          <li><b>Face left or right:</b> set the <b>Facing</b> field. The sprite mirrors by itself. (<b>Flip X</b> on a Sprite mirrors the art permanently.)</li>
          <li><b>Faster or slower:</b> Sprite → <b>Playback Speed</b> (2 = twice as fast).</li>
          <li><b>One-shot clips</b> (an attack, getting hurt): non-looping clips stop on their last frame. Tell Animate when to use them: <i>"play attack for 0.3 s after Attacked, then go back to normal."</i></li>
          <li><b>A different look while powered up:</b> make a subclass (FirePlayer) with its own sprite. While the player is wrapped in it, its art and clips are used.</li>
        </ul>

        <h3>Things that trip people up</h3>
        <ul className="guide-list">
          <li><b>One writer.</b> Only one behavior may write <K>animation</K>. Put all the clip choices in Animate; other behaviors set fields or send events that Animate reads.</li>
          <li><b>Missing clip?</b> The node falls back to <K>idle</K>, then to its still picture. Nothing crashes, it just looks wrong.</li>
          <li><b>Edit mode</b> plays idle clips so you can see them; everything else waits for Play.</li>
        </ul>
        <Note>Clip names are just names. If your Animate intent says "run", the sheet needs a clip called <K>run</K>. Draw it in the Art Studio.</Note>
      </>
    ),
  },
  {
    id: 'art',
    title: 'Drawing your own art',
    icon: 'brush',
    body: (
      <>
        <p>The <b>Art Studio</b> is where your sprites live: a picture, plus clips of frames that animate it. Open it from any sprite picker (<b>New art…</b>), or with <K>⌘⇧A</K>.</p>
        <h3>Make a sprite</h3>
        <Steps>
          <li><b>New sprite</b>: give it a name and a size. 16×16 is one tile.</li>
          <li>Paint the <b>Picture</b>: <K>B</K> pencil, <K>E</K> eraser (or right-click), <K>G</K> fill, <K>I</K> pick a colour. Click a colour twice to change it.</li>
          <li>Click the big picture in the Inspector and choose your sprite. It shows up on the stage right away.</li>
        </Steps>
        <h3>Animate it</h3>
        <Steps>
          <li>Under <b>Clips</b>, add <K>idle</K>, <K>run</K>, <K>jump</K>… Each starts as a copy of the picture.</li>
          <li><b>+ Copy</b> adds the next frame. Change a few pixels; the faint image behind is the frame before (onion skin, <K>O</K>).</li>
          <li>Set the clip's speed (frames per second) and whether it loops. The small preview plays it.</li>
          <li>An Animate behavior picks which clip plays (see <i>Animation</i>).</li>
        </Steps>
        <h3>Import instead</h3>
        <p>Have a PNG? Select a clip and choose <b>PNG frames into…</b>: the image is cut into frames of your sprite's size, left to right, and added to the clip. With the Picture selected, the first frame becomes the picture and the rest a new clip.</p>
        <Note>Everything stands on its bottom row (the green line), so a taller sprite grows upward. Every change can be undone with <K>⌘Z</K>.</Note>
        <Limit>No layers or selection tools, and tiles (the blocks you paint into a map) still use the built-in tilesets.</Limit>
      </>
    ),
  },
  {
    id: 'levels',
    title: 'Building levels',
    icon: 'tilemap',
    body: (
      <>
        <Steps>
          <li><b>Tiles:</b> select a Tilemap, press <K>B</K>, pick a block, drag to paint. <K>⌥</K> erases.</li>
          <li><b>Block types:</b> Ground, Ice (slippery), Spike (hurts), Spring (bounces), Ledge (jump up through), Brick (breaks from below), Treasure Block (drops something), Lock Block (needs a key).</li>
          <li><b>One special block:</b> click a painted cell to give just that one different values, like what a Treasure Block drops.</li>
          <li><b>Ending a level:</b> place a <b>Goal</b>. Set <b>Next Stage</b> to chain levels (stage tabs are along the top).</li>
          <li><b>Checkpoints</b> move where the player respawns. <b>Camera</b> follows the player.</li>
          <li><b>Moving platforms</b> follow a path; set their travel and period.</li>
        </Steps>
        <Note>Make your own block type: right-click a block in the Library → New subclass, and change its fields (a bouncier Spring, a Spike that does 2 damage).</Note>
      </>
    ),
  },
  {
    id: 'combat',
    title: 'Enemies and combat',
    icon: 'enemy',
    body: (
      <>
        <p>Combat is built in and set by fields. No behavior needed for the basics.</p>
        <ul className="guide-list">
          <li><b>Team:</b> Player, Enemy or Neutral. Teams hurt each other; Neutral is never hurt.</li>
          <li><b>Health</b>, <b>Contact Damage</b> (hurts what it touches), <b>Invincible After Hit</b>.</li>
          <li><b>Stompable:</b> jumping on it hurts it instead of you.</li>
          <li><b>Invulnerable:</b> takes no damage at all (a star power).</li>
          <li><b>On Death:</b> Disappear, Respawn, or Restart stage.</li>
        </ul>
        <h3>Making an enemy</h3>
        <Steps>
          <li>Library → Enemy → New subclass (call it Goomba).</li>
          <li>Pick its art, set Health and speed.</li>
          <li>It patrols already. Add behaviors for more: Hop, Chase, or a blank one that shoots (<K>spawns Fireball, up to 2 at a time</K>).</li>
        </Steps>
        <Note>Listen for <K>Hit</K>, <K>Stomped</K> and <K>Died</K> to react: flash, drop a coin, change shape.</Note>
      </>
    ),
  },
  {
    id: 'items',
    title: 'Coins, items and power-ups',
    icon: 'star',
    body: (
      <>
        <ul className="guide-list">
          <li><b>Coins:</b> place a Collectible. Touching it collects it and sends <K>Collected</K>.</li>
          <li><b>Items</b> (keys, potions) go in the holder's inventory. Keys open Lock Blocks; potions heal when you're hurt.</li>
          <li><b>From a block:</b> set a Treasure Block's <b>Drops</b>. The item rises out when hit from below.</li>
        </ul>
        <h3>Power-ups</h3>
        <p>A power-up only says its name and how long it lasts. Whoever picks it up hears <K>PoweredUp</K> and decides what it means. The easy way: become a powered-up subclass for a while.</p>
        <Steps>
          <li>Make <b>FireFlower</b>: Library → PowerUp → New subclass. Set <b>Duration</b> (5 s).</li>
          <li>Make <b>FirePlayer</b>: Player → New subclass. Give it different values (a <K>can_shoot</K> field turned on, a new sprite).</li>
          <li>On the Player, add this behavior:</li>
        </Steps>
        <Code>{`
behavior Player.FirePower
  runs when PoweredUp, only if event.power is "FireFlower"
  emits Wrap
  wraps into FirePlayer
  intent: Become a FirePlayer for event.duration seconds.
`}</Code>
        <Note>A form can change abilities too, not just looks: BigPlayer turns on <b>Breaks Blocks</b>, so only big players smash bricks.</Note>
        <Note>Same recipe for everything: Mushroom → BigPlayer (bigger Size), Star → StarPlayer (Invulnerable on), Feather → FloatPlayer (lower Gravity Scale).</Note>
      </>
    ),
  },
  {
    id: 'events',
    title: 'Events: things talking',
    icon: 'speech',
    body: (
      <>
        <p>Nodes don't reach into each other. They send events, and listeners react.</p>
        <ul className="guide-list">
          <li><b>Listen:</b> <K>runs when Hit</K>. Narrow it: <K>runs when Hit, only if event.height is at least 0.7</K>.</li>
          <li><b>Who did it?</b> <K>event.from_me</K> (I sent it), <K>event.source.health</K> (the sender's fields), <K>"BigPlayer" is in event.source.classes</K> (what it is right now, powered-up form included).</li>
          <li><b>Send to everyone:</b> <K>emits DoorOpened</K>.</li>
          <li><b>Send to someone:</b> <K>sends Open to its door</K> (a reference field), <K>to the touched node</K>, or <K>to any Door</K>.</li>
          <li><b>Make your own:</b> Events tab → Add event, with any data it carries.</li>
          <li><b>Game-wide numbers</b> (coins, score, lives, pause) change by request: <K>Change coins by -5</K> sent to Game.</li>
        </ul>
        <h3>Words on screen</h3>
        <p>A <b>TextBox</b> draws its Text field. Turn on <b>On Screen</b> for a HUD or dialogue panel. A behavior that writes <K>text</K> can show live values: <i>"show ♥ health and ● coins"</i>.</p>
      </>
    ),
  },
  {
    id: 'mario',
    title: 'Recipe: a Mario game',
    icon: 'mushroomCap',
    body: (
      <>
        <p>Every part of a classic Mario level, and how to build it with what's here today.</p>
        <Recipe
          rows={[
            ['works', 'Run and jump', 'The Player already does it. Tune Max Speed, Acceleration, Jump Height, Coyote Time.'],
            ['doable', 'Hold to run, short hops', <>Add a <K>run</K> input to Keyboard, then rewrite Move/Jump intents: "faster while run is held", "release jump early for a short hop".</>],
            ['works', 'Goombas', 'Enemy subclass with Stompable on. It patrols out of the box.'],
            ['doable', 'Koopa shells', <>On <K>Stomped</K>, wrap into a Shell subclass that slides fast and hurts enemies. Untested.</>],
            ['works', '? blocks and coins', 'Treasure Block with Drops = Coin (or a power-up).'],
            ['works', 'Bricks, only when big', <>Turn off <b>Breaks Blocks</b> on the Player and turn it on in BigPlayer. Small Mario bonks bricks; big Mario breaks them.</>],
            ['doable', 'Mushroom (grow, shrink when hit)', <>PoweredUp → wrap into BigPlayer (bigger Size). On <K>Hit</K> while big, Unwrap.</>],
            ['works', 'Fire Flower', 'See Power-ups. Built and tested this way.'],
            ['doable', 'Star', 'Wrap into a subclass with Invulnerable on, for 10 s. Both pieces are tested; together, not yet.'],
            ['works', 'Moving platforms, springs, spikes, pits', 'All in the Library. Falling out of the stage is dying.'],
            ['works', 'Flagpole, checkpoints, worlds', 'Goal with Next Stage; Checkpoint; one stage per level.'],
            ['doable', 'Coin, score and lives HUD', 'An on-screen TextBox with a behavior that reads Game.'],
            ['missing', 'Pipes and warp zones', 'Behaviors can’t move a body to another spot yet (only respawn points).'],
            ['missing', 'Slopes, water, vines', 'Tiles are square and solid, passable or one-way.'],
            ['works', 'Your hero’s art', 'Draw the hero and each clip (idle, run, jump) in the Art Studio, or import a PNG strip of frames. Make it 16×32 for a tall form.'],
            ['missing', 'Sound and music', 'No audio yet.'],
          ]}
        />
      </>
    ),
  },
  {
    id: 'kirby',
    title: 'Recipe: a Kirby game',
    icon: 'bubble',
    body: (
      <>
        <p>Kirby is mostly behaviors and wrapping: his abilities are subclasses he becomes.</p>
        <Recipe
          rows={[
            ['works', 'Walk and jump', 'The Player, with a round sprite and a lower Max Speed.'],
            ['doable', 'Puff up and fly', <>Add <K>air_jumps</K> to the Player; Jump's intent: "in the air, jump again while air_jumps is left; float slowly (lower gravity_scale) while puffed".</>],
            ['doable', 'Inhale', <>While attack is held, <K>sends Inhale to any Enemy</K> within 3 tiles; each enemy's behavior pulls it toward Kirby.</>],
            ['doable', 'Swallow and copy', <>The enemy, on touching Kirby while inhaled, sends <K>Swallowed</K> with its <K>ability</K> and despawns. Kirby wraps into FireKirby, SwordKirby…</>],
            ['doable', 'Spit a star', <>Kirby's behavior <K>spawns StarShot</K>, a Projectile on team Player.</>],
            ['doable', 'Drop the ability', <>On a key press, <K>emits Unwrap</K>.</>],
            ['works', 'Health and food', 'Health field; Potions (or food) heal when picked up.'],
            ['doable', 'Doors between rooms', 'A Goal with Next Stage works as a door to another stage.'],
            ['works', 'Your hero’s art', 'Draw the hero, its puffed-up clip and each ability form in the Art Studio, or import PNG strips.'],
            ['missing', 'Sound and music', 'No audio yet.'],
          ]}
        />
        <Note>"Doable" means every piece exists and the plan is sound, but nobody has built it end to end yet. If one fails, that's a gap in the engine: report it.</Note>
      </>
    ),
  },
  // ── How to: each built from a new project exactly as written, shipped, and play-tested
  // (editor/test/howto.test.ts builds it; engine/crates/behaviors/tests/howto.rs plays it). ──
  {
    id: 'howto-treasure-block',
    section: 'How to',
    title: 'Treasure Block',
    icon: 'block_treasure',
    body: (
      <>
        <p>A <b>?</b> block that pops out a coin when you jump into it, made from plain Ground. Two fields, no code.</p>
        <Legend />
        <Flow
          steps={[
            { who: 'you', text: 'Jump into it from below' },
            { who: 'engine', text: <>Pops a Coin out on top (<K>Dropped</K>)</> },
            { who: 'agent', text: <>The Coin’s <K>PopRise</K> lifts it out</> },
            { who: 'engine', text: 'Touch it: collected' },
            { who: 'fields', text: <>The block becomes its <b>Becomes</b>: UsedBlock</> },
          ]}
        />
        <Parts
          rows={[
            ['UsedBlock', 'Ground', <>Picture <K>block_spent</K></>],
            ['CoinBlock', 'Ground', <>Picture <K>block_treasure</K> · Drops <b>Coin</b> · Becomes <b>UsedBlock</b></>],
          ]}
        />
        <Steps>
          <li>Browser → <b>Library</b> → right-click <b>Ground</b> → <b>New subclass</b>. Name it <K>UsedBlock</K> and click its picture to pick <K>block_spent</K>.</li>
          <li>Again from Ground: <K>CoinBlock</K>, picture <K>block_treasure</K>.</li>
          <li>On CoinBlock, under <b>When hit from below</b>: <b>Drops</b> = Coin, <b>Becomes</b> = UsedBlock.</li>
          <li>Select the <b>Ground</b> tilemap, press <K>B</K>, pick CoinBlock in the paint strip and click a cell <b>two tiles above the floor</b>.</li>
          <li>Play and jump into it.</li>
        </Steps>
        <Shot name="treasure-block-fields" caption="CoinBlock is just Ground with two fields set. Blocks run no code." />
        <Shot name="treasure-block-pop" caption="Bumped: the coin is out and the block is spent." />
        <ul className="guide-list">
          <li><b>Any pickup:</b> Drops takes any Collectible or Possession: a power-up (see <i>Fire Flower</i>), a heart, a key.</li>
          <li><b>Several coins:</b> subclass CoinBlock and set <b>Drop Count</b> 3: one coin per hit, then it’s spent.</li>
          <li><b>One special block:</b> click a painted cell to give just that cell other values.</li>
        </ul>
        <Note>Height matters: the jump is about 3.4 tiles. A block two tiles up is easy to hit, and what pops out sits on top, so you hop on to grab it.</Note>
        <OpenExample id="howto-treasure-block" />
      </>
    ),
  },
  {
    id: 'howto-fire-slime',
    section: 'How to',
    title: 'Fire Slime',
    icon: 'cinder_slime',
    body: (
      <>
        <p>An enemy that patrols and spits embers at you when you come close. Its movement and contact damage are inherited fields; spitting is one behavior.</p>
        <Legend />
        <Flow
          steps={[
            { who: 'fields', text: 'Patrols (inherited from Enemy)' },
            { who: 'engine', text: <>Runs <K>Spit</K> every 2 s</> },
            { who: 'agent', text: 'Player within 8 tiles? Spawn an Ember aimed at them' },
            { who: 'engine', text: 'Flies it at speed 6; a touch hurts (team Enemy)' },
            { who: 'you', text: 'Stomp it twice' },
          ]}
        />
        <Parts
          rows={[
            ['Ember', 'Projectile', <>Picture <K>fireball</K> · Team Enemy · Speed 6 · Lifetime 3 · Contact Damage 1</>],
            ['FireSlime', 'Enemy', <>Picture <K>cinder_slime</K> · Health 2 · Stompable · Contact Damage 1 · Speed 1.5</>],
          ]}
        />
        <Steps>
          <li>Library → <b>Projectile</b> → New subclass <K>Ember</K>, with the fields above.</li>
          <li>Library → <b>Enemy</b> → New subclass <K>FireSlime</K>, with the fields above. It already patrols.</li>
          <li>FireSlime → <b>Behaviors</b> → <b>+ Behavior</b> → blank, and write:</li>
        </Steps>
        <Code>{`
behavior FireSlime.Spit
  runs every 2 s
  reads Player
  spawns Ember, up to 3 at a time
  intent: If the player is within 8 tiles, spit an Ember
    from my middle straight at the player.
`}</Code>
        <Steps start={4}>
          <li><b>Publish</b>, then <b>Ship</b>. The agent writes the aiming; the engine flies and hurts.</li>
          <li>Drag a FireSlime onto the stage and Play.</li>
        </Steps>
        <Shot name="fire-slime-behaviors" caption="Patrol and Animate come from Enemy; Spit is the only new rule." />
        <Shot name="fire-slime-play" caption="In range: an ember on its way." />
        <Note><K>up to 3 at a time</K> is a promise the engine keeps: it makes three embers when the stage loads, and the code can’t make a fourth.</Note>
        <Note>Want the range tunable per slime? Add a <K>range</K> field and say “within <i>range</i> tiles” in the intent.</Note>
        <OpenExample id="howto-fire-slime" />
      </>
    ),
  },
  {
    id: 'howto-hammer-umbrella',
    section: 'How to',
    title: 'Hammer and Umbrella',
    icon: 'hammer',
    body: (
      <>
        <p>Two power-ups. The <b>hammer</b> is thrown in an arc (gravity does it) and lets you smash bricks. The <b>umbrella</b> makes you float, with no code at all.</p>
        <Legend />
        <Flow
          steps={[
            { who: 'you', text: 'Touch the Hammer' },
            { who: 'engine', text: <><K>PoweredUp</K>: power Hammer, 10 s</> },
            { who: 'agent', text: 'Wrap into HammerPlayer' },
            { who: 'you', text: <>Press <K>X</K></> },
            { who: 'agent', text: 'Spawn a ThrownHammer, up and forward' },
            { who: 'engine', text: 'Gravity arcs it; it hits enemies' },
          ]}
        />
        <Parts
          rows={[
            ['HammerPlayer', 'Player', <>Picture <K>hammer_player</K> · Breaks Blocks on · Attack Input empty</>],
            ['UmbrellaPlayer', 'Player', <>Picture <K>umbrella_player</K> · Gravity Scale 0.3 · Air Control 1</>],
            ['ThrownHammer', 'Projectile', <>Picture <K>thrown_hammer</K> · Team Player · Gravity Scale 1 · Contact Damage 2 · Pierce 2</>],
            ['Hammer', 'PowerUp', <>Picture <K>hammer</K> · Duration 10</>],
            ['Umbrella', 'PowerUp', <>Picture <K>umbrella</K> · Duration 10</>],
          ]}
        />
        <Steps>
          <li>Make the two forms: Player → New subclass, twice, with the fields above. They’re what the player <i>becomes</i>.</li>
          <li>Make ThrownHammer (Projectile) and the two pickups (PowerUp). A pickup’s <b>Power</b> left empty means its class name.</li>
          <li>On the <b>Player</b>, turn <b>Breaks Blocks</b> off, so only the hammer form smashes bricks. Then add:</li>
        </Steps>
        <Code>{`
behavior Player.HammerPower
  runs when PoweredUp, only if event.power is "Hammer"
  emits Wrap
  wraps into HammerPlayer
  intent: Become a HammerPlayer for event.duration seconds.

behavior Player.UmbrellaPower
  runs when PoweredUp, only if event.power is "Umbrella"
  emits Wrap
  wraps into UmbrellaPlayer
  intent: Become an UmbrellaPlayer for event.duration seconds.
`}</Code>
        <Steps start={4}>
          <li>On <b>HammerPlayer</b>:</li>
        </Steps>
        <Code>{`
behavior HammerPlayer.Throw
  runs when Keyboard.attack.pressed
  spawns ThrownHammer, up to 2 at a time
  intent: Toss a hammer forward and up from my head,
    so it arcs: 5 tiles/s forward, 11 up.
`}</Code>
        <Steps start={5}>
          <li>Publish, Ship, place a Hammer and an Umbrella, paint a few Bricks. Play.</li>
        </Steps>
        <Shot name="hammer-umbrella-powers" caption="The Player can wrap into either form. The engine only runs each one for its own power." />
        <Shot name="hammer-throw" caption="As a HammerPlayer: X tosses a hammer that arcs down." />
        <Shot name="umbrella-float" caption="As an UmbrellaPlayer: a full jump stays up 1.7 s instead of 0.9 s." />
        <ul className="guide-list">
          <li><b>Why it arcs:</b> a projectile with gravity keeps the velocity its code gives it and falls; one without flies straight at its Speed.</li>
          <li><b>Swapping:</b> grabbing the other pickup swaps forms; the same one restarts its 10 s.</li>
          <li><b>Attack Input empty</b> on HammerPlayer stops the built-in sword swing, so X only throws.</li>
          <li><b>Prefer a swing?</b> Make the hammer a <b>Weapon</b> (Swing, Damage 2) instead. Picking it up equips it: no form, no code.</li>
        </ul>
        <OpenExample id="howto-hammer-umbrella" />
      </>
    ),
  },
  {
    id: 'howto-fire-flower',
    section: 'How to',
    title: 'Fire Flower',
    icon: 'fire_flower',
    body: (
      <>
        <p>Hit a block, a Fire Flower comes out. Grab it and you’re a FirePlayer until something hits you; <K>X</K> throws fireballs.</p>
        <Legend />
        <Flow
          steps={[
            { who: 'you', text: 'Bump the FlowerBlock, hop on, grab the flower' },
            { who: 'engine', text: <><K>PoweredUp</K>: FireFlower, duration 0</> },
            { who: 'agent', text: 'Wrap into FirePlayer, no time limit' },
            { who: 'you', text: <>Press <K>X</K></> },
            { who: 'agent', text: 'Spawn a Fireball the way I face' },
            { who: 'engine', text: 'Flies it at 11 tiles/s; it hurts enemies' },
            { who: 'agent', text: <>Hit? <K>Unwrap</K>: back to Player</> },
          ]}
        />
        <Parts
          rows={[
            ['Fireball', 'Projectile', <>Picture <K>fireball</K> · Team Player · Speed 11 · Lifetime 1.5</>],
            ['FirePlayer', 'Player', <>Picture <K>fire_player</K> · Attack Input empty</>],
            ['FireFlower', 'PowerUp', <>Picture <K>fire_flower</K> · Duration 0</>],
            ['FlowerBlock', 'Ground', <>Picture <K>block_treasure</K> · Drops FireFlower · Becomes UsedBlock (see <i>Treasure Block</i>)</>],
          ]}
        />
        <Steps>
          <li>Make the four classes above.</li>
          <li>On the <b>Player</b>:</li>
        </Steps>
        <Code>{`
behavior Player.FirePower
  runs when PoweredUp, only if event.power is "FireFlower"
  emits Wrap
  wraps into FirePlayer
  intent: Become a FirePlayer until something undoes it (seconds 0).
`}</Code>
        <Steps start={3}>
          <li>On <b>FirePlayer</b>:</li>
        </Steps>
        <Code>{`
behavior FirePlayer.Throw
  runs when Keyboard.attack.pressed
  spawns Fireball, up to 2 at a time
  intent: Throw a Fireball the way I'm facing,
    from chest height just in front of me.

behavior FirePlayer.Douse
  runs when Hit
  emits Unwrap
  intent: Getting hit puts the fire out: stop being a FirePlayer.
`}</Code>
        <Steps start={4}>
          <li>Publish, Ship, paint a FlowerBlock two tiles up. Play.</li>
        </Steps>
        <Shot name="fire-flower-behaviors" caption="FirePlayer inherits everything the Player does, and adds Throw and Douse." />
        <Shot name="fire-flower-throw" caption="Flower taken from the block (now spent), fireball away." />
        <ul className="guide-list">
          <li><b>Duration 0</b> means the wrap lasts until undone. Want a timer instead? Set Duration 10 and drop Douse.</li>
          <li><b>Literally throw flowers?</b> Give Fireball the <K>fire_flower</K> picture. Same code.</li>
        </ul>
        <OpenExample id="howto-fire-flower" />
      </>
    ),
  },
  {
    id: 'howto-chest',
    section: 'How to',
    title: 'Chest',
    icon: 'chest',
    body: (
      <>
        <p>Stand at a chest and press <K>E</K>: the lid opens and a sword pops into your hands. It opens once.</p>
        <Legend />
        <Flow
          steps={[
            { who: 'you', text: <>Stand in the chest, press <K>E</K></> },
            { who: 'engine', text: 'Runs Open only while touching and not opened' },
            { who: 'agent', text: <>Set <K>opened</K>, spawn a Sword</> },
            { who: 'fields', text: <>Animation rule: <K>open</K> when opened</> },
            { who: 'engine', text: 'You pick the sword up: Attack Damage 2' },
          ]}
        />
        <Parts
          rows={[
            ['Chest', 'Area', <>Picture <K>chest</K> with an <K>open</K> clip · field <K>opened</K> · Z Index -1</>],
            ['Sword', 'library', <>Damage 2 · Range 1.5</>],
          ]}
        />
        <Steps>
          <li>Browser → Global → <b>Keyboard</b> → Bindings: add <K>interact</K> = <K>E</K>.</li>
          <li>Library → <b>Area</b> → New subclass <K>Chest</K>. Picture <K>chest</K>; add a bool field <K>opened</K>; Z Index -1 (the player draws in front).</li>
          <li>Chest → <b>Animation</b> → <b>Edit a copy in Art Studio</b>: add a clip <K>open</K> and draw the lid up. Back in the tab, <b>Add rules</b>: <i>play open when opened</i>, <i>play idle otherwise</i>.</li>
          <li>Chest → Behaviors:</li>
        </Steps>
        <Code>{`
behavior Chest.Open
  runs on touching Player, only if not opened
  reads Keyboard.interact
  writes opened
  spawns Sword, up to 1 at a time
  intent: When interact is pressed, open: set opened,
    and a Sword appears where I am.
`}</Code>
        <Steps start={5}>
          <li>Library → <b>Sword</b>: Damage 2 (bare hands do 1). Publish, Ship, place the chest. Play.</li>
        </Steps>
        <Shot name="chest-animation" caption="The lid needs no code: a rule plays open once opened is on." />
        <Shot name="chest-contract" caption="The trigger does the checking: touching, and not opened yet. The code only waits for E." />
        <Shot name="chest-open" caption="Opened. The sword is already in hand." />
        <Note>Conditions can’t read keys yet, so the key check is in the code; touching and “not opened” are in the trigger, where the engine enforces them.</Note>
        <OpenExample id="howto-chest" />
      </>
    ),
  },
  {
    id: 'howto-extra-heart',
    section: 'How to',
    title: 'Extra Heart',
    icon: 'heart',
    body: (
      <>
        <p>A heart pickup that adds a heart container: one more heart of max health, filled. A row of hearts on screen shows it.</p>
        <Legend />
        <Flow
          steps={[
            { who: 'you', text: 'Touch the Heart' },
            { who: 'engine', text: <><K>PoweredUp</K>: Heart</> },
            { who: 'agent', text: <><K>max_health</K> + 1, then ask: Change health by 1</> },
            { who: 'engine', text: 'Heals, never above max_health' },
            { who: 'agent', text: 'HeartsHUD draws ♥ and ♡' },
          ]}
        />
        <Parts
          rows={[
            ['Player', 'library', <>New field <K>max_health</K> (whole number, 3)</>],
            ['Heart', 'PowerUp', <>Picture <K>heart</K> · Duration 0</>],
            ['HeartsHUD', 'TextBox', <>Placed: Pinned To Screen · Color red · Size 2 · Align Left</>],
          ]}
        />
        <Steps>
          <li>Player → Fields → <b>Add field to Player</b>: <K>max_health</K>, whole number, 3.</li>
          <li>Library → PowerUp → New subclass <K>Heart</K>, Duration 0. On the Player:</li>
        </Steps>
        <Code>{`
behavior Player.ExtraHeart
  runs when PoweredUp, only if event.power is "Heart"
  writes max_health
  sends Change to itself
  after running, max_health is at most 10
  intent: One more heart: raise max_health by 1 (up to 10),
    and heal 1 (Change health by 1).
`}</Code>
        <Steps start={3}>
          <li>Library → TextBox → New subclass <K>HeartsHUD</K>:</li>
        </Steps>
        <Code>{`
behavior HeartsHUD.Show
  runs every tick
  reads Player
  writes text
  intent: Show the player's hearts: one ♥ per point of health,
    then one ♡ for each missing up to max_health.
`}</Code>
        <Steps start={4}>
          <li>Publish, Ship. Place a HeartsHUD at the top left with the values above, and a Heart. Play.</li>
        </Steps>
        <Shot name="extra-heart-before" caption="Three hearts, and a heart to grab." />
        <Shot name="extra-heart-after" caption="Grabbed: max health 4, all full." />
        <Shot name="extra-heart-contract" caption="The contract, as the Script panel shows it." />
        <ul className="guide-list">
          <li><b>The engine owns health.</b> Behaviors ask for changes (<K>Change health by 1</K>); they never write it. Healing stops at <K>max_health</K> when the body has that field, otherwise at its starting health.</li>
          <li><b><K>sends Change to itself</K>, not <K>emits Change</K>.</b> Emits lets it go anywhere, so the sends would be ignored and the request would reach no one. The editor warns if you write both.</li>
          <li><b>Symbols in text:</b> ♥ ♡ ● ○ ★ ☆ ← → ↑ ↓ draw like letters.</li>
        </ul>
        <OpenExample id="howto-extra-heart" />
      </>
    ),
  },
  {
    id: 'howto-npc',
    section: 'How to',
    title: 'Friendly NPC',
    icon: 'ranger_player',
    body: (
      <>
        <p>A villager you talk to with <K>E</K>. Each press shows the next line; the game pauses while you read.</p>
        <Legend />
        <Flow
          steps={[
            { who: 'you', text: <>Next to the villager, press <K>E</K></> },
            { who: 'agent', text: <><K>Say</K> the next line; ask Game: time_scale 0</> },
            { who: 'agent', text: 'DialogueBox shows the text' },
            { who: 'engine', text: 'Everything else waits while paused' },
            { who: 'you', text: <>Press <K>E</K> until the last line closes it</> },
          ]}
        />
        <Parts
          rows={[
            ['Game', 'library', 'Add it: it holds pause (time_scale)'],
            ['DialogueBox', 'TextBox', <>Event <K>Say</K> with data <K>text</K> · placed Pinned To Screen, Wrap Width 16, Panel Opacity 0.85, hidden</>],
            ['Villager', 'Body', <>Picture <K>ranger_player</K> · Team Neutral · fields <K>lines</K> (text list), <K>line</K> (whole number), <K>reach</K> (1.5 tiles)</>],
          ]}
        />
        <Steps>
          <li>Library → <b>Game</b> → add it to the project. Keyboard → Bindings: <K>interact</K> = <K>E</K>.</li>
          <li>TextBox → New subclass <K>DialogueBox</K>. Events tab → <b>Add event</b> <K>Say</K> with data <K>text</K> (text), Publish it. Then:</li>
        </Steps>
        <Code>{`
behavior DialogueBox.Show
  runs when Say
  writes text, visible
  keeps running while the game is paused
  intent: Show the said text; hide when it's empty.
`}</Code>
        <Steps start={3}>
          <li>Body → New subclass <K>Villager</K>, with the fields above. Then:</li>
        </Steps>
        <Code>{`
behavior Villager.Talk
  runs when Keyboard.interact.pressed
  reads Player, Game
  writes line
  emits Say, Change
  keeps running while the game is paused
  intent: Within reach of the player, say the next line and
    pause the game; after the last, close and unpause.
`}</Code>
        <Steps start={4}>
          <li>Publish, Ship. Place a DialogueBox (values above) and a Villager; type its <b>Lines</b> on the instance. Play.</li>
        </Steps>
        <Shot name="npc-talk" caption="The first line. The slimes are frozen until the talk ends." />
        <Shot name="npc-contract" caption="Lines live on each villager, so every instance can say something different." />
        <ul className="guide-list">
          <li><b>Pausing is a request</b> to Game (<K>Change time_scale to 0</K>). While paused, only behaviors that <i>keep running while the game is paused</i> run, and they still get your key presses.</li>
          <li><b>Team Neutral</b>: it never hurts you and can’t be hurt.</li>
        </ul>
        <OpenExample id="howto-npc" />
      </>
    ),
  },
];

/** A page's nav heading. Pages without one are "Basics", once any page has a section. */
const HAS_SECTIONS = GUIDE.some((p) => p.section);
const sectionOf = (p?: Page): string | undefined => (p ? (p.section ?? (HAS_SECTIONS ? 'Basics' : undefined)) : undefined);

/** The Guide window. `start` opens a page by id. */
export function Guide({ start, project, dispatch, onClose }: { start?: string; project?: Project; dispatch?: Dispatch<EditorAction>; onClose: () => void }) {
  // Pages are static JSX, so OpenExample reads what it needs from here.
  ctx = {
    open:
      project && dispatch
        ? (example) => {
            openProject(project, copyOf(example, example.name || 'Example'), dispatch);
            onClose();
          }
        : undefined,
  };
  const [page, setPage] = useState(() => GUIDE.find((p) => p.id === start)?.id ?? GUIDE[0].id);
  useEffect(() => setPage((p) => GUIDE.find((x) => x.id === start)?.id ?? p), [start]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && document.querySelector('.guide-zoom')) return; // the enlarged screenshot closes first
      if (e.key === 'Escape' || e.key === 'F1') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [onClose]);
  const current = GUIDE.find((p) => p.id === page) ?? GUIDE[0];
  const i = GUIDE.indexOf(current);

  return (
    <div className="shortcuts-scrim" onPointerDown={onClose}>
      <div className="shortcuts menu guide-window" role="dialog" aria-label="Guide" onPointerDown={(e) => e.stopPropagation()}>
        <div className="menu-title shortcuts-title">
          <span>Guide</span>
          <span className="shortcuts-note">F1 opens this anywhere</span>
          <button className="icon-btn sm" onClick={onClose} title="Close (Esc)">
            <Icon name="x" size={14} exact />
          </button>
        </div>
        <div className="guide-body">
          <nav className="guide-nav">
            {GUIDE.map((p, n) => (
              <Fragment key={p.id}>
                {sectionOf(p) && sectionOf(p) !== sectionOf(GUIDE[n - 1]) && <div className="guide-section">{sectionOf(p)}</div>}
                <button className={`guide-tab ${p.id === page ? 'active' : ''}`} onClick={() => setPage(p.id)}>
                  <Icon name={p.icon} size={16} />
                  <span>{p.title}</span>
                </button>
              </Fragment>
            ))}
          </nav>
          <article className="guide-page" key={current.id}>
            <h2>{current.title}</h2>
            {current.body}
            <div className="guide-pager">
              {i > 0 && (
                <button className="btn sm" onClick={() => setPage(GUIDE[i - 1].id)}>
                  ← {GUIDE[i - 1].title}
                </button>
              )}
              {i < GUIDE.length - 1 && (
                <button className="btn sm guide-next" onClick={() => setPage(GUIDE[i + 1].id)}>
                  {GUIDE[i + 1].title} →
                </button>
              )}
            </div>
          </article>
        </div>
      </div>
    </div>
  );
}

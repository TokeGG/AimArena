import * as THREE from 'three';
import { fxNum } from './rigfx.js';
import { Facing, footAt, solveLeg, stanceShare, stepLength } from './rigloco.js';
import { newShoutPose, shoutPose } from './shoutpose.js';
/**
 * Procedural animation for rigged (skinned) character models. Every frame the bones' rotations are driven from the same
 * inputs the procedural models use (walk phase, move amount, strafe, casting, a swing in progress, height above the ground),
 * smoothed per channel so nothing ever snaps. Bone names are the ones scripts/rig-model.mjs writes. Rotation.x < 0 swings a
 * limb forward (the character faces +z); +x is the character's left. No allocations in the frame loop.
 */
export const RIG_BONES = [
    'hips', 'spine', 'chest', 'neck', 'head',
    'shoulder_l', 'upperarm_l', 'forearm_l', 'hand_l', 'shoulder_r', 'upperarm_r', 'forearm_r', 'hand_r',
    'thigh_l', 'shin_l', 'foot_l', 'thigh_r', 'shin_r', 'foot_r',
];
const B = Object.fromEntries(RIG_BONES.map((n, i) => [n, i]));
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (x) => {
    const k = clamp(x, 0, 1);
    return k * k * (3 - 2 * k);
};
const easeOut = (x) => 1 - (1 - clamp(x, 0, 1)) ** 3;
const lerp = (a, b, k) => a + (b - a) * k;
const STYLE_DEFAULT = { bounce: 1, sway: 1, lean: 1, crouch: 0, arms: 1, guard: 0, landing: 1, tuck: 1, float: 0, cast: 'arms', strike: 'slash' };
export class RigAnimator {
    bones;
    rest;
    /** Rest rotation of each bone and its parent's rest world rotation (and inverse): deltas are applied in character space, so any bind pose works. */
    restQ;
    parentQ;
    parentQInv;
    qd = new THREE.Quaternion();
    eul = new THREE.Euler();
    /** Current and target rotation per bone and axis, then three extra scalars. */
    cur = new Float32Array(RIG_BONES.length * 3);
    tgt = new Float32Array(RIG_BONES.length * 3);
    rate = new Float32Array(RIG_BONES.length * 3);
    sign = 1;
    bob = 0;
    lunge = 0;
    air = 0;
    vy = 0;
    /** 1 right after landing from a jump, easing out: the knees give and the body drops. */
    landK = 0;
    /** How far the hips sit lower than usual (a landing, a lunge into a strike). */
    drop = 0;
    deadK = 0;
    /** Seconds since the character died (the knees buckle in the first moment of the fall). */
    deadAge = 0;
    /** The gun arm's recoil, smoothed: it snaps up with a shot and settles back. */
    rc = 0;
    /** 0..1 how crouched the character is (set by the game); mv: the current move amount. */
    crK = 0;
    mv = 0;
    opts;
    style;
    lastVf = 0;
    /** Smoothed acceleration along the facing, -1..1 (a start leans the body, a stop leans it back). */
    accel = 0;
    /** 1 right after leaving the ground, easing out: the body stretches in the take-off. */
    launch = 0;
    cp = 0;
    /** Set by the model builder when a two-handed weapon is carried: both arms stay on it. */
    hold = null;
    /** 0..1: how far the second hand is on a weapon that rests one-handed (1 = both hands, the only state without `hold.rest`). */
    grip = 1;
    /** When set (0 or 1) it decides whether the second hand is on the weapon, instead of the swing timer. */
    gripForce = undefined;
    sinceSwing = 99;
    sh = newShoutPose();
    /** The Models page's turn of every bone (radians), added to whatever the animation asks for. */
    adj = new Float32Array(RIG_BONES.length * 3);
    /** Moves (yards in the character's left / up / forward) and twists (radians about the bone's own length) a dev put on bones. */
    off = new Float32Array(RIG_BONES.length * 3);
    twist = new Float32Array(RIG_BONES.length);
    axis = [];
    qt = new THREE.Quaternion();
    offV = new THREE.Vector3();
    /** Legs against aim (the waist twists between them), the foot-planting plan of this frame, and the ground slope under the feet. */
    face = new Facing();
    legs = [];
    gp = { tx: [0, 0], tl: [0, 0], lift: [0, 0], st: [-1, -1], u: [-1, -1], hip: 0, w: 0, pitch: 0 };
    ft = { s: 0, lift: 0, stance: 0, u: 0 };
    sol = { pitch: 0, abd: 0, flex: 0, reach: 0 };
    slope = 0;
    bobOld = 0;
    hov = 0;
    /** Kinetic foot targets (left x y z, right x y z: metres): where the planted feet are moved to from where the walk puts them. */
    footOff = new Float32Array(6);
    constructor(bones, opts = {}, adjust = null) {
        this.bones = RIG_BONES.map((n) => bones[n]);
        this.rest = this.bones.map((b) => b.position.clone());
        this.restQ = this.bones.map((b) => b.quaternion.clone());
        this.parentQ = this.bones.map((b) => (b.parent ? b.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion()));
        this.parentQInv = this.parentQ.map((q) => q.clone().invert());
        this.opts = { armRest: opts.armRest ?? -0.12, elbow: opts.elbow ?? 0.15, stride: opts.stride ?? 0.62, rightSwing: opts.rightSwing ?? 1, armIn: opts.armIn ?? 0, legIn: opts.legIn ?? 0, castR: opts.castR ?? -1.4, castL: opts.castL ?? -1.25, swingArc: opts.swingArc ?? -2.5 };
        this.style = { ...STYLE_DEFAULT, ...opts.style };
        this.cur.fill(0);
        // the legs' bone lengths and where the ankle sits against the hip at rest, for the foot-planting IK (the rest pose is what the solver returns zero for)
        const us = this.bones[0].getWorldScale(new THREE.Vector3()).x || 1;
        this.legs = ['l', 'r'].map((s) => {
            const w = (n) => this.bones[B[n]].getWorldPosition(new THREE.Vector3());
            const t = w('thigh_' + s), k = w('shin_' + s), f = w('foot_' + s);
            const leg = { l1: k.distanceTo(t) / us, l2: f.distanceTo(k) / us, tx0: (f.z - t.z) / us, ty0: -(f.y - t.y) / us, tl0: (f.x - t.x) / us, rest: {} };
            solveLeg(leg.l1, leg.l2, leg.tx0, leg.ty0, leg.tl0, leg.rest);
            return leg;
        });
        // the line a bone twists about: along the limb, from its joint to the next one (a hand: from the elbow), in the character's own frame
        const wp = (n) => this.bones[B[n]].getWorldPosition(new THREE.Vector3());
        const along = { shoulder_l: ['shoulder_l', 'upperarm_l'], upperarm_l: ['upperarm_l', 'forearm_l'], forearm_l: ['forearm_l', 'hand_l'], hand_l: ['forearm_l', 'hand_l'], shoulder_r: ['shoulder_r', 'upperarm_r'], upperarm_r: ['upperarm_r', 'forearm_r'], forearm_r: ['forearm_r', 'hand_r'], hand_r: ['forearm_r', 'hand_r'], thigh_l: ['thigh_l', 'shin_l'], shin_l: ['shin_l', 'foot_l'], foot_l: ['shin_l', 'foot_l'], thigh_r: ['thigh_r', 'shin_r'], shin_r: ['shin_r', 'foot_r'], foot_r: ['shin_r', 'foot_r'], hips: ['hips', 'spine'], spine: ['spine', 'chest'], chest: ['chest', 'neck'], neck: ['neck', 'head'], head: ['neck', 'head'] };
        this.axis = RIG_BONES.map((n) => {
            const [a, b] = along[n] ?? ['hips', 'spine'];
            const v = wp(b).sub(wp(a));
            return v.lengthSq() > 1e-10 ? v.normalize() : null;
        });
        if (adjust) {
            RIG_BONES.forEach((n, i) => {
                const a = adjust[n];
                if (!a)
                    return;
                this.adj[i * 3] = a.rx;
                this.adj[i * 3 + 1] = a.ry;
                this.adj[i * 3 + 2] = a.rz;
                if (a.size !== 1)
                    this.bones[i].scale.multiplyScalar(a.size);
                this.off[i * 3] = a.px ?? 0;
                this.off[i * 3 + 1] = a.py ?? 0;
                this.off[i * 3 + 2] = a.pz ?? 0;
                this.twist[i] = a.tw ?? 0;
            });
        }
    }
    t(bone, axis, v, rate = 22) {
        const i = B[bone] * 3 + axis;
        this.tgt[i] = v;
        this.rate[i] = rate;
    }
    /** Adds to a bone's target (an overlay on top of the pose) and speeds its smoothing up if needed. */
    add(bone, axis, v, rate) {
        const i = B[bone] * 3 + axis;
        this.tgt[i] += v;
        if (this.rate[i] < rate)
            this.rate[i] = rate;
    }
    /** Forward z offset of the whole body (a lunge into a strike). */
    get lungeZ() {
        return this.lunge;
    }
    /** A running/walking number: walking numbers at a stroll, running ones at a run, blended between; crouching scales the stride. */
    gait(k) {
        const t = smooth((this.mv - 0.4) / 0.3);
        const v = lerp(fxNum('walking', k), fxNum('running', k), t);
        return k === 'strideScale' ? v * lerp(1, fxNum('crouch', 'stride'), this.crK) : v;
    }
    /** The foot-planting plan for this frame: for each foot the spot it should be on (against its hip, along the heading of the legs), how far it is lifted, where in its step it is, and how far the hips must sink so both legs can reach. */
    planGait(p, speed, airborne, hover, breathe) {
        const g = this.gp, face = this.face, crS = this.crK, ft = this.ft;
        const legK = clamp((this.legs[0].l1 + this.legs[0].l2) / 0.79, 0.75, 1.25); // shorter legs take shorter strides on the ground
        const share = stanceShare(speed, crS) * legK;
        const amp = smooth((speed - 0.25) / 0.9);
        const S = share * stepLength(speed, crS) * amp;
        const H = (0.05 + 0.075 * clamp(speed / 7, 0, 1)) * fxNum('gait', 'lift') * lerp(1, 0.6 * fxNum('crouch', 'lift'), crS) * amp;
        const ux = Math.cos(face.rho), ul = Math.sin(face.rho) * fxNum('strafe', 'legReach');
        const base = this.drop + hover;
        const soft = -0.03 * fxNum('gait', 'kneeSoft') * amp;
        const slope = this.slope * fxNum('slope', 'adjust');
        const turnH = 0.1 * fxNum('turnstep', 'step') * face.turnK;
        const wide = 0.05 * this.crK * fxNum('crouch', 'stance'), stag = 0.06 * this.crK * (1 - face.mvw);
        g.amp = amp;
        g.pitch = -Math.atan(this.slope * ux) * fxNum('slope', 'footTilt');
        let need = 0;
        for (let i = 0; i < 2; i++) {
            const leg = this.legs[i], side = i === 0 ? 1 : -1;
            footAt(p.phase + Math.PI / 2 + i * Math.PI, S, H, share, ft);
            const lift = ft.lift + slope * ft.s + turnH * Math.max(0, Math.sin(face.turnPh + i * Math.PI)) + this.footOff[i * 3 + 1];
            g.tx[i] = leg.tx0 + ft.s * ux + side * stag + this.footOff[i * 3 + 2];
            g.tl[i] = leg.tl0 + ft.s * ul + side * wide + this.footOff[i * 3];
            g.lift[i] = lift;
            g.st[i] = ft.stance;
            g.u[i] = ft.u;
            const lmax = (leg.l1 + leg.l2) * 0.999;
            const reachTy = Math.sqrt(Math.max(0, lmax * lmax - g.tx[i] * g.tx[i] - g.tl[i] * g.tl[i]));
            need = Math.max(need, clamp(leg.ty0 + base + soft - lift - reachTy, 0, 0.4));
        }
        // the flight between two running steps: both feet are off the ground and the hips rise
        let rise = 0;
        if (share < 0.5 && amp > 0) {
            const m = (((p.phase + Math.PI / 2) % Math.PI) + Math.PI) % Math.PI, fs = 2 * Math.PI * share;
            if (m > fs) rise = fxNum('gait', 'hipBob') * (0.5 - share) * 0.3 * Math.sin(Math.PI * (m - fs) / (Math.PI - fs)) * amp;
        }
        g.hip = soft - need + rise + breathe * 0.006 * fxNum('idle', 'breathing');
        g.w = clamp(fxNum('gait', 'planting'), 0, 1) * (1 - airborne) * (1 - this.deadK);
    }
    update(p) {
        this.tgt.fill(0);
        this.rate.fill(14);
        const { phase, move, casting, time, dt } = p;
        this.mv = move;
        const speed = p.speed !== undefined ? p.speed : move * 7;
        this.face.update(p.yaw, p.vf, p.vs, speed, dt);
        this.slope += ((p.slope || 0) - this.slope) * (1 - Math.exp(-8 * dt));
        const o = this.opts;
        const sty = this.style;
        // starts lean the body forward and stops lean it back, smoothed so the speed readout's jitter never shows
        this.accel += (clamp((p.vf - this.lastVf) / Math.max(dt, 0.001) / 40, -1, 1) - this.accel) * (1 - Math.exp(-9 * dt));
        this.lastVf = p.vf;
        // the casting stance (a crouch or a planted brace) eases in and out instead of snapping
        const cpT = casting && !p.dead ? (sty.cast === 'conceal' ? 0.28 : sty.cast === 'brace' ? 0.14 : 0) : 0;
        this.cp += (cpT - this.cp) * (1 - Math.exp(-9 * dt));
        this.sign += ((p.vf < -0.6 ? -1 : 1) - this.sign) * (1 - Math.exp(-14 * dt));
        const sin = Math.sin(phase);
        const cos = Math.cos(phase);
        const stride = sin * move * this.sign * this.gait('armSwing');
        const breathe = Math.sin(time * 2.0);
        const idle = 1 - move;
        const airborne = clamp((p.air - 0.04) * 6, 0, 1);
        this.vy += ((p.air - this.air) / Math.max(dt, 0.001) - this.vy) * (1 - Math.exp(-12 * dt));
        if (this.air > 0.12 && p.air < 0.05 && !p.dead)
            this.landK = clamp(0.5 + Math.abs(this.vy) * 0.12, 0.5, 1);
        this.landK *= Math.exp(-8 * dt * fxNum('land', 'recover'));
        if (this.air <= 0.05 && p.air > 0.05 && !p.dead)
            this.launch = 1;
        this.launch *= Math.exp(-7 * dt);
        this.air = p.air;
        const land = this.landK * fxNum('jump', 'landingDip') * sty.landing;
        const rise = airborne > 0 ? clamp(this.vy / 3, -1, 1) : 0; // 1 going up, -1 coming down, 0 at the top
        // a strike plants the feet: weight back in the wind-up, then the front leg drives forward (the opposite foot to the striking hand)
        const sq = p.swing;
        const plant = sq >= 0 ? Math.sin(clamp(sq, 0, 1) * Math.PI) * (1 - airborne) * fxNum('attack', 'legPlant') : 0;
        const falling = airborne > 0 && this.vy < 0 ? 1 : 0;
        const walk = move * (1 - airborne);
        // a hit's flinch envelope: it snaps up at once and fades (the body parts are driven further down)
        const hage = p.hurt !== undefined ? p.hurt : -1;
        const hh = hage >= 0 && hage < 1.6 && !p.dead ? smooth(hage / 0.04) * Math.exp(-hage * 5.5 / fxNum('hurt', 'recover')) : 0;
        // strafing and backing up: a sidestep steps less to the front and back and reaches out to the side; backing up takes short, hunched steps
        const sk = clamp(Math.abs(p.vs) / 6, 0, 1) * (1 - airborne);
        const dirS = p.vs < 0 ? -1 : 1;
        const bk = clamp(-p.vf / 5, 0, 1) * (1 - airborne);
        const fwdShare = 1 - sk * 0.55 * (1 - clamp(Math.abs(p.vf) / 6, 0, 1));
        const armK = fwdShare * (1 - 0.3 * bk * fxNum('backpedal', 'armSwing')) * (1 - (1 - fxNum('strafe', 'armSwing')) * sk * 0.5);
        // ---- hips and torso: bob on each step, twist against the legs, roll into strafes, lean into the run
        const lean = (0.1 * this.gait('lean') * clamp(p.vf / 7, -0.5, 1) + this.accel * 0.09) * sty.lean + 0.06 * bk * fxNum('backpedal', 'lean') + breathe * 0.012 * fxNum('idle', 'breathing') + clamp(this.slope, -0.6, 0.6) * 0.35 * fxNum('slope', 'lean');
        const roll = -clamp(p.vs / 7, -1, 1) * 0.1 * fxNum('strafe', 'roll') + sin * 0.035 * walk * sty.sway;
        this.t('hips', 1, stride * 0.16 * (s2(this.sign)) - dirS * 0.1 * sk * fxNum('strafe', 'turn') * (1 - Math.min(1, fxNum('locomotion', 'legFollow'))), 14);

        this.t('hips', 2, sin * 0.045 * walk * sty.sway + Math.sin(time * 0.55) * 0.025 * idle * fxNum('idle', 'sway'), 14); // a slow shift of weight at rest
        this.t('spine', 0, lean * 0.5 + 0.01, 10);
        this.t('chest', 0, lean * 0.5 + breathe * 0.012, 10);
        this.t('spine', 2, roll * 0.5 + Math.sin(time * 0.8) * 0.012 * idle * fxNum('idle', 'sway'), 10);
        this.t('chest', 2, roll * 0.5, 10);
        this.t('spine', 1, -stride * 0.1, 12);
        this.t('chest', 1, -stride * 0.12, 12);
        this.t('neck', 0, -lean * 0.4, 8);
        this.t('head', 0, -lean * 0.6 + Math.sin(time * 0.7) * 0.02 * idle, 8);
        this.t('head', 1, Math.sin(time * 0.45) * 0.07 * idle * fxNum('idle', 'look') + stride * 0.08, 6);
        this.t('shoulder_l', 2, 0.02 + 0.012 * breathe, 10);
        this.t('shoulder_r', 2, -0.02 - 0.012 * breathe, 10);
        const hover = this.hov = this.style.float ? Math.sin(p.time * 1.5) * 0.014 * this.style.float * (1 - 0.5 * move) * (1 - clamp((p.air - 0.04) * 6, 0, 1)) * (1 - this.deadK) : 0;
        const dropT = -0.06 * land * fxNum('land', 'drop') /* slight: a shot hits the body where the server has it, and there it does not duck */ - 0.03 * hh * fxNum('hurt', 'flinch') - 0.07 * plant - (sty.crouch + this.cp) * 0.28 * (1 - airborne) + (casting && sty.cast === 'raise' ? 0.02 : 0);
        this.drop += (dropT - this.drop) * (1 - Math.exp(-(land > 0.05 ? 30 : 16) * dt));
        this.bobOld += ((Math.abs(sin) * 0.035 * this.gait('bounce') * walk * sty.bounce + breathe * 0.006 * fxNum('idle', 'breathing')) - this.bobOld) * (1 - Math.exp(-16 * dt));
        this.planGait(p, speed, airborne, hover, breathe);
        this.bob = lerp(this.bobOld, this.gp.hip, this.gp.w);
        // ---- legs: thigh swing, knee bend on the forward swing, foot kept roughly flat
        const sw = o.stride * this.gait('strideScale') * fwdShare * (1 - 0.22 * bk * fxNum('backpedal', 'stride'));
        const lead = (s) => Math.max(0, -cos * s) * walk * this.sign; // knee flexes while the leg swings forward
        for (const s of [1, -1]) {
            const l = s === 1 ? 'l' : 'r';
            const a = stride * s * sw * 1.2;
            let thigh = a;
            let knee = 0.08 * move + lead(s) * 0.95 + Math.max(0, a) * 0.2;
            thigh -= sty.crouch + this.cp; // a standing crouch, and the casting stance
            knee += (sty.crouch + this.cp) * 2;
            knee += 0.12 * bk * fxNum('backpedal', 'knees');
            // planted feet: each leg reaches (two-bone IK) for the spot the gait plan put its foot on, so a foot on the ground stays where it landed
            const gpl = this.gp, li = s === 1 ? 0 : 1, gw = gpl.w;
            let ikFoot = 0, ikAbd = 0;
            if (gw > 0.001) {
                const leg = this.legs[li];
                const dev = this.cur[1] - this.face.lyaw, cd = Math.cos(dev), sd = Math.sin(dev); // the hips' own twist against the legs' heading: carry the target round it
                const tyF = leg.ty0 + this.drop + this.hov + this.bob - gpl.lift[li];
                const rl = this.cur[2] * tyF; // the hips' roll shifts the feet sideways: shift the target back
                const txF = gpl.tx[li] * cd + gpl.tl[li] * sd, tlF = gpl.tl[li] * cd - gpl.tx[li] * sd - rl;
                solveLeg(leg.l1, leg.l2, txF, tyF, tlF, this.sol);
                const ikT = -(this.sol.pitch - leg.rest.pitch), ikK = this.sol.flex - leg.rest.flex;
                const stn = gpl.st[li], un = gpl.u[li], tr = fxNum('gait', 'toeRoll');
                // heel strike (toes up), roll onto the ball and toe-off (toes down), and the toes tip down as the foot leaves then up again to land
                const toe = tr * (stn >= 0 ? 0.55 * smooth((stn - 0.62) / 0.38) - 0.3 * (1 - smooth(stn / 0.18)) : 0.5 * (1 - smooth(un / 0.4)) - 0.3 * smooth((un - 0.7) / 0.3)) * gpl.amp;
                ikFoot = gpl.pitch - ikT - ikK + toe;
                ikAbd = this.sol.abd - leg.rest.abd + s * (0.01 - o.legIn);
                thigh = lerp(thigh, ikT, gw);
                knee = lerp(knee, ikK, gw);
            }
            // in the air: tuck, knees up (a bit more going up than coming down)
            // going up one knee drives high and the other foot trails behind; at the top both tuck; coming down the legs reach for the ground
            const up = Math.max(0, rise), down = Math.max(0, -rise);
            const first = s === 1;
            const jt = (first ? -0.95 : -0.25) * up + (-0.75) * (1 - up - down) + (-0.35 * fxNum('jump', 'fall')) * down;
            const jk = (first ? 1.3 : 1.55) * up + 1.2 * (1 - up - down) + 0.4 / Math.max(0.3, fxNum('jump', 'fall')) * down;
            thigh = lerp(thigh, jt * fxNum('jump', 'legTuck') * sty.tuck, airborne);
            knee = lerp(knee, jk * fxNum('jump', 'legTuck') * sty.tuck, airborne);
            // the take-off: the legs push out straight (one a little ahead of the other) before they tuck
            const lk = this.launch * 0.8 * fxNum('jump', 'launch');
            thigh = lerp(thigh, first ? -0.2 : 0.3, lk);
            knee = lerp(knee, first ? 0.25 : 0.1, lk);
            // landing: both knees give
            thigh = lerp(thigh, -0.6, land);
            knee = lerp(knee, 1.15, land);
            // striking: the front leg steps in, the back leg pushes
            const front = (p.hand === 0 ? -1 : 1) === s ? 1 : -1;
            thigh += front === 1 ? -0.5 * plant : 0.4 * plant;
            knee += front === 1 ? 0.35 * plant : 0.25 * plant;
            this.t(`thigh_${l}`, 0, thigh, 34);
            this.t(`shin_${l}`, 0, knee, 34);
            // heel strike (toes up as the leg reaches forward) and toe-off (toes down as it trails)
            const nn = clamp(a / 0.6, -1, 1) * walk;
            this.t(`foot_${l}`, 0, lerp(-(thigh + knee) * 0.55 + (nn > 0 ? 0.32 * nn : 0.22 * nn), ikFoot, gw), 30);
            // legs stay apart (no scissoring through each other): a touch of outward splay
            this.t(`thigh_${l}`, 2, lerp(s * (0.03 + 0.03 * walk - o.legIn) + dirS * 0.3 * sk * fxNum('strafe', 'legReach') * (0.5 + 0.5 * Math.sin(phase + (s === 1 ? 0 : Math.PI))), ikAbd, gw), 20);
        }
        // at the top of a jump the body curls (a rogue's tuck) or opens (a priest's float); on take-off it arches back
        const curl = (sty.tuck - 1) * 0.5 * airborne * (1 - Math.abs(rise));
        this.t('spine', 0, lean * 0.5 + 0.01 + 0.07 * land * fxNum('land', 'torso') + 0.1 * Math.max(0, -rise) * airborne + curl * 0.6 + (this.cp + sty.crouch * 0.55 * fxNum('crouch', 'hunch')) * 0.6 - 0.08 * this.launch, 12);
        this.t('chest', 0, lean * 0.5 + breathe * 0.012 + 0.05 * land * fxNum('land', 'torso') + curl * 0.6 + (this.cp + sty.crouch * 0.55 * fxNum('crouch', 'hunch')) * 0.4 - 0.12 * this.launch, 12);
        // legs against aim: the hips (and legs) turn to the way you go, the waist twists back and the head stays on the aim
        {
            const ly = this.face.lyaw, wz = fxNum('locomotion', 'waist'), sS = 0.35 * wz, sC = 0.5 * wz;
            this.add('hips', 1, ly, 40);
            this.add('spine', 1, -ly * sS, 40);
            this.add('chest', 1, -ly * sC, 40);
            this.add('neck', 1, -ly * 0.05, 40);
            this.add('head', 1, -ly * (1 - sS - sC - 0.05), 40);
        }
        // in the air the body stretches on the way up and folds on the way down
        this.add('spine', 0, (-0.1 * Math.max(0, rise) + 0.08 * Math.max(0, -rise)) * airborne * fxNum('jump', 'hang'), 12);
        this.add('chest', 0, (-0.1 * Math.max(0, rise) + 0.1 * Math.max(0, -rise)) * airborne * fxNum('jump', 'hang'), 12);
        // ---- arms
        let tLx = o.armRest - stride * armK * 0.95 * sty.arms + Math.sin(time * 1.3) * 0.02 * idle;
        let tRx = o.armRest + stride * armK * 0.95 * o.rightSwing * sty.arms - Math.sin(time * 1.3) * 0.02 * idle;
        let eL = -(o.elbow + sty.guard + 0.45 * move * (0.5 + 0.5 * Math.max(0, stride * 1)));
        let eR = -(o.elbow + sty.guard + 0.45 * move * (0.5 + 0.5 * Math.max(0, -stride * 1)));
        let tLz = 0.06 + move * 0.04 - o.armIn;
        let tRz = -0.06 - move * 0.04 + o.armIn;
        let armRate = 22;
        let twist = 0;
        let lunge = 0;
        const hold = this.hold;
        // the second hand lets go of a shoulder-carried weapon once no swing has come for a while
        if (p.swing >= 0 || casting)
            this.sinceSwing = 0;
        else
            this.sinceSwing += dt;
        const gripT = this.gripForce !== undefined ? this.gripForce : !hold?.rest || this.sinceSwing < (hold.rest.grace ?? 1.2) ? 1 : 0; // gripForce: the game says whether the second hand is on the weapon
        this.grip += (gripT - this.grip) * (1 - Math.exp(-(gripT ? 26 : 5) * fxNum('ready', 'speed') * dt));
        if (hold) {
            // both hands on the weapon: a small bob with the stride instead of the arms swinging against each other
            tLx = hold.l.x - Math.abs(stride) * 0.1 * hold.walk + Math.sin(time * 1.3) * 0.015 * idle;
            tRx = hold.r.x - Math.abs(stride) * 0.1 * hold.walk + Math.sin(time * 1.3) * 0.015 * idle;
            eL = hold.l.e;
            eR = hold.r.e;
            tLz = hold.l.z;
            tRz = hold.r.z;
            if (hold.rest && this.grip < 0.999) {
                // resting on the shoulder: the right arm steady (a small bob), the left arm swings like a free one
                const k = this.grip, rr = hold.rest;
                tLx = lerp(o.armRest - stride * 0.95 + Math.sin(time * 1.3) * 0.02 * idle, tLx, k);
                eL = lerp(-(o.elbow + 0.45 * move * (0.5 + 0.5 * Math.max(0, stride))), eL, k);
                tLz = lerp(0.06 + move * 0.04 - o.armIn, tLz, k);
                tRx = lerp(rr.r.x - Math.abs(stride) * 0.1 * rr.walk + Math.sin(time * 1.3) * 0.012 * idle, tRx, k);
                eR = lerp(rr.r.e, eR, k);
                tRz = lerp(rr.r.z, tRz, k);
            }
        }
        // firing: the gun arm kicks up with each shot and settles back (p.recoil is 1 at the shot and falls to 0); the kick snaps up fast, the body rocks with it,
        // and a crouch steadies it. A shot while the last one is still settling joins it instead of restarting it.
        this.rc += ((p.recoil || 0) - this.rc) * (1 - Math.exp(-((p.recoil || 0) > this.rc ? 90 : 25) * dt));
        if (this.rc > 0.001) {
            const rcv = this.rc * (1 - 0.35 * this.crK * fxNum('shoot', 'steady'));
            const kk = rcv * fxNum('shoot', 'kick');
            tRx -= 0.32 * kk;
            eR -= 0.2 * kk;
            this.add('spine', 0, -0.03 * rcv * fxNum('shoot', 'body'), 40);
            this.add('chest', 0, -0.05 * rcv * fxNum('shoot', 'body'), 40);
            this.add('neck', 0, -0.03 * rcv * fxNum('shoot', 'head'), 40);
            this.add('head', 0, -0.05 * rcv * fxNum('shoot', 'head'), 40);
            this.add('chest', 1, 0.04 * rcv * fxNum('shoot', 'twist'), 40);
            this.add('spine', 1, 0.02 * rcv * fxNum('shoot', 'twist'), 40);
        }
        // the weapon layer on top of the body: the gun arm bobs with the steps and dips at a run, and the arm and chest trail a quick turn of the aim
        {
            const wm = fxNum('weapon', 'moveBob') * 0.03 * move * (1 - airborne) * Math.abs(Math.cos(phase)) + fxNum('weapon', 'runLower') * 0.06 * smooth(move) * (1 - airborne);
            tRx += wm;
            const yr = clamp(this.face.yr, -8, 8), lg = fxNum('weapon', 'turnLag');
            this.add('chest', 1, -yr * 0.02 * lg, 18);
            this.add('head', 1, yr * 0.012 * lg, 18);
            this.add('upperarm_r', 1, -yr * 0.012 * lg, 18);
        }
        // both hands on the gun (a skill is ready): the chest leans in, the head lowers over the sights, and the hold drifts a little with the breath
        if (hold && this.grip > 0.01) {
            const g = this.grip, ln = fxNum('ready', 'lean'), sy = Math.sin(time * 1.7) * 0.012 * g * fxNum('ready', 'sway');
            this.add('chest', 0, 0.045 * g * ln, 10);
            this.add('spine', 0, 0.02 * g * ln, 10);
            this.add('head', 0, 0.035 * g * ln, 10);
            tLx += sy;
            tRx += sy;
        }
        // airborne: arms swing up with the take-off, out wide at the top, and drop to balance on the way down
        const armUp = (-0.45 * Math.max(0, rise) - 0.2 * (1 - Math.abs(rise)) + 0.1 * Math.max(0, -rise)) * fxNum('jump', 'armSwing');
        tLx = lerp(tLx, armUp, airborne);
        tRx = lerp(tRx, armUp, airborne);
        tLz = lerp(tLz, 0.34, airborne);
        tRz = lerp(tRz, -0.34, airborne);
        // landing: arms swing down and forward to balance
        const landArms = clamp(land * fxNum('land', 'arms'), 0, 1);
        tLx = lerp(tLx, -0.35, landArms);
        tRx = lerp(tRx, -0.35, landArms);
        if (casting && sty.cast === 'raise') {
            // the staff hand lifts the staff a little, the free hand opens palm out and high, the chest opens and the head tips up
            const pulse = Math.sin(time * 3.2) * 0.05;
            tLx = o.castL + pulse;
            tRx = o.castR - pulse * 0.4;
            eL = -0.3;
            eR = -0.35;
            tLz = 0.5;
            tRz = -0.14;
            armRate = 11;
            this.t('chest', 0, -0.1, 10);
            this.t('spine', 0, -0.03, 10);
            this.t('neck', 0, -0.08, 10);
            this.t('head', 0, -0.2, 10);
            this.t('hand_l', 0, -0.5, 12); // the wrist bends back: the palm faces the target
        }
        else if (casting && sty.cast === 'brace') {
            // planted wide, both fists forward and a little apart, the body leaning into it
            tLx = -0.95 + Math.sin(time * 16) * 0.02;
            tRx = -0.95 - Math.sin(time * 16) * 0.02;
            eL = -0.95;
            eR = -0.95;
            tLz = 0.14;
            tRz = -0.14;
            armRate = 14;
            this.t('chest', 0, 0.08, 10);
            this.t('head', 0, -0.06, 10);
        }
        else if (casting && sty.cast === 'conceal') {
            // low, the hands drawn in across the body and the head down: a rogue works close
            tLx = -0.5 + Math.sin(time * 9) * 0.015;
            tRx = -0.7 - Math.sin(time * 9) * 0.015;
            eL = -1.4;
            eR = -1.5;
            tLz = 0.06 - o.armIn - 0.2;
            tRz = -0.06 + o.armIn + 0.2;
            armRate = 14;
            this.t('head', 0, 0.12, 10);
            this.t('neck', 0, 0.06, 10);
        }
        else if (casting) {
            const shake = Math.sin(time * 16) * 0.02;
            tLx = o.castL + shake;
            tRx = o.castR - shake;
            eL = -0.45;
            eR = -0.35;
            tLz = 0.18;
            tRz = -0.18;
            armRate = 13;
            this.t('chest', 0, -0.06, 10);
            this.t('head', 0, -0.12, 10);
        }
        // an instant cast: one flick of the casting hands in the class's own style (a melee swing in progress takes the arms instead)
        const gq = p.gesture !== undefined && p.gesture >= 0 && p.swing < 0 && !p.dead ? p.gesture : -1;
        if (gq >= 0) {
            const env = gq < 0.28 ? easeOut(gq / 0.28) : 1 - smooth((gq - 0.28) / 0.72);
            if (sty.cast === 'conceal') {
                // a throwing flick of the right hand: back, then forward and out
                const wind = gq < 0.25 ? smooth(gq / 0.25) : 1 - smooth((gq - 0.25) / 0.15);
                const thr = gq < 0.25 ? 0 : gq < 0.5 ? easeOut((gq - 0.25) / 0.25) : 1 - smooth((gq - 0.5) / 0.5);
                tRx = lerp(lerp(tRx, 0.45, clamp(wind, 0, 1)), -1.5, thr);
                eR = lerp(lerp(eR, -1.3, clamp(wind, 0, 1)), -0.1, thr);
                tLx = lerp(tLx, -0.5, env * 0.6);
                this.t('chest', 1, -0.3 * clamp(wind, 0, 1) + 0.5 * thr, 36);
                this.t('spine', 1, -0.15 * clamp(wind, 0, 1) + 0.25 * thr, 36);
                lunge += 0.12 * thr;
            }
            else if (sty.cast === 'raise') {
                // the free hand pushes the spell out, the staff lifts and the chest opens
                tLx = lerp(tLx, -1.5, env);
                tLz = lerp(tLz, 0.3, env);
                eL = lerp(eL, -0.15, env);
                tRx = lerp(tRx, o.castR - 0.3, env * 0.7);
                this.add('chest', 0, -0.06 * env, 30);
                this.add('head', 0, -0.1 * env, 30);
                this.add('hand_l', 0, -0.6 * env, 30);
            }
            else {
                // both fists thrust forward
                tLx = lerp(tLx, -1.3, env);
                tRx = lerp(tRx, -1.3, env);
                eL = lerp(eL, -0.3, env);
                eR = lerp(eR, -0.3, env);
                this.add('chest', 0, 0.1 * env, 30);
                lunge += 0.08 * env;
            }
            armRate = Math.max(armRate, 40);
        }
        if (p.swing >= 0) {
            const q = p.swing;
            const eR0 = eR;
            let arc, tw, el;
            if (sty.strike === 'stab' && !hold) {
                // pull the elbow back, then drive the point straight out with the whole body behind it and recover
                if (q < 0.28) {
                    const k = easeOut(q / 0.28);
                    arc = lerp(o.armRest, 0.45, k);
                    tw = -0.4 * k;
                    el = lerp(eR, -1.5, k);
                }
                else if (q < 0.48) {
                    const k = (q - 0.28) / 0.2;
                    arc = lerp(0.45, -1.4, k * k);
                    tw = lerp(-0.4, 0.55, easeOut(k));
                    el = lerp(-1.5, -0.12, k);
                    lunge = Math.sin(k * Math.PI * 0.5) * 0.3;
                }
                else {
                    const k = smooth((q - 0.48) / 0.52);
                    arc = lerp(-1.4, o.armRest, k);
                    tw = lerp(0.55, 0, k);
                    el = lerp(-0.12, eR, k);
                    lunge = 0.3 * (1 - k);
                }
            }
            else if (sty.strike === 'smite' && !hold) {
                // both hands raise the staff overhead (slowly, it is heavy), then bring it down hard
                if (q < 0.38) {
                    const k = easeOut(q / 0.38);
                    arc = lerp(o.armRest, o.swingArc, k);
                    tw = -0.3 * k;
                    el = lerp(eR, -0.7, k);
                }
                else if (q < 0.56) {
                    const k = (q - 0.38) / 0.18;
                    arc = lerp(o.swingArc, 0.2, k * k * k);
                    tw = lerp(-0.3, 0.3, easeOut(k));
                    el = lerp(-0.7, -0.1, k);
                    lunge = Math.sin(k * Math.PI * 0.5) * 0.14;
                }
                else {
                    const k = smooth((q - 0.56) / 0.44);
                    arc = lerp(0.2, o.armRest, k);
                    tw = lerp(0.3, 0, k);
                    el = lerp(-0.1, eR, k);
                    lunge = 0.14 * (1 - k);
                }
            }
            else if (q < 0.3) {
                const k = easeOut(q / 0.3);
                arc = lerp(o.armRest, o.swingArc, k);
                tw = -0.5 * k;
                el = lerp(eR, -0.9, k);
            }
            else if (q < 0.52) {
                const k = (q - 0.3) / 0.22;
                arc = lerp(o.swingArc, 0.35, k * k * k);
                tw = lerp(-0.5, 0.45, easeOut(k));
                el = lerp(-0.9, -0.1, k);
                lunge = Math.sin(k * Math.PI * 0.5) * 0.2;
            }
            else {
                const k = smooth((q - 0.52) / 0.48);
                arc = lerp(0.35, o.armRest, k);
                tw = lerp(0.45, 0, k);
                el = lerp(-0.1, eR, k);
                lunge = 0.2 * (1 - k);
            }
            arc = o.armRest + (arc - o.armRest) * fxNum('attack', 'armArc');
            tw *= fxNum('attack', 'bodyTwist');
            lunge *= fxNum('attack', 'lunge');
            if (hold) {
                // the weapon stays in both hands: they follow the arc together, around the carried pose
                const k = hold.arc;
                const ke = k * (hold.elbowArc ?? 1);
                tRx += (arc - o.armRest) * k;
                tLx += (arc - o.armRest) * k;
                eR += (el - eR0) * ke;
                eL += (el - eR0) * ke;
                twist = tw;
            }
            else if (p.hand === 0) {
                tRx = arc;
                eR = el;
                twist = tw;
                tLx = o.armRest - 0.3 + (arc - o.armRest) * -0.2;
                if (sty.strike === 'smite') {
                    // the free hand follows the staff up and down
                    tLx = lerp(o.armRest, arc, 0.75);
                    eL = lerp(eL, el, 0.8);
                    tLz = 0.2;
                }
            }
            else {
                tLx = arc;
                eL = el;
                twist = -tw;
                tRx = o.armRest - 0.3 + (arc - o.armRest) * -0.2;
            }
            armRate = 55;
            this.t('chest', 1, twist, 40);
            this.t('spine', 1, twist * 0.6, 40);
            this.t('hips', 1, -twist * 0.45 * fxNum('attack', 'hipTurn'), 36); // the hips turn the other way into the blow, so the whole body winds and unwinds
            this.t('head', 1, -twist * 0.7, 36); // the eyes stay on the target
            this.t('chest', 0, 0.25 * fxNum('attack', 'lean') * Math.sin(Math.min(1, q * 2) * Math.PI), 30);
            this.t('spine', 2, twist * 0.12, 30);
            // the arm comes from out to the side across the body, not straight over the top
            const side = (q < 0.3 ? q / 0.3 : q < 0.52 ? 1 - (q - 0.3) / 0.22 * 1.6 : -0.6 * (1 - (q - 0.52) / 0.48)) * 0.28;
            if (!hold) {
                if (p.hand === 0)
                    tRz += -side;
                else
                    tLz += side;
            }
        }
        const sh = p.shout !== undefined && p.shout >= 0 ? shoutPose(p.shout, this.sh) : null;
        if (sh) {
            // chest out and head back, then thrust forward (a weapon held in both hands limits how far the arms go)
            const f = hold ? 0.5 : 1;
            tLx += sh.armX * f;
            tRx += sh.armX * f;
            tLz += sh.armZ * f;
            tRz -= sh.armZ * f;
            eL += sh.elbow * f;
            eR += sh.elbow * f;
            armRate = Math.max(armRate, 38);
            lunge += sh.lunge;
        }
        this.t('upperarm_l', 0, tLx, armRate);
        this.t('upperarm_r', 0, tRx, armRate);
        this.t('forearm_l', 0, eL, armRate);
        this.t('forearm_r', 0, eR, armRate);
        this.t('upperarm_l', 2, tLz, 14);
        this.t('upperarm_r', 2, tRz, 14);
        this.t('hand_l', 0, 0.1 * Math.sin(phase + 1) * move, 12);
        this.t('hand_r', 0, 0.1 * Math.sin(phase + 1) * move, 12);
        if (sh) {
            this.add('spine', 0, sh.spine, 36);
            this.add('chest', 0, sh.chest, 36);
            this.add('neck', 0, sh.neck, 36);
            this.add('head', 0, sh.head, 36);
        }
        // a hit: the body jolts away from the shot (from the front it is thrown back, from behind it pitches forward), the arms fling out, the hips stagger, then it recovers
        if (hh > 0.003) {
            const fr = p.hurtFrom !== undefined ? p.hurtFrom : 1, sd = p.hurtSide || 0, f = hh * fxNum('hurt', 'flinch'), af = f * fxNum('hurt', 'arms') * (hold ? 0.6 : 1);
            this.add('spine', 0, -0.26 * fr * f, 46);
            this.add('chest', 0, -0.38 * fr * f, 46);
            this.add('neck', 0, -0.22 * fr * f, 46);
            this.add('head', 0, -0.32 * fr * f, 46);
            this.add('chest', 1, 0.3 * sd * f, 46);
            this.add('head', 1, -0.15 * sd * f, 46);
            this.add('chest', 2, -0.12 * sd * f, 46);
            this.add('upperarm_l', 0, 0.6 * af * fr, 42);
            this.add('upperarm_r', 0, 0.6 * af * fr, 42);
            this.add('upperarm_l', 2, 0.5 * af, 42);
            this.add('upperarm_r', 2, -0.5 * af, 42);
            this.add('forearm_l', 0, -0.15 * af, 42);
            this.add('forearm_r', 0, -0.15 * af, 42);
            lunge -= 0.05 * fr * hh * fxNum('hurt', 'stagger');
            for (const l of ['l', 'r']) {
                this.add(`thigh_${l}`, 0, -0.18 * f * fxNum('hurt', 'knees'), 42);
                this.add(`shin_${l}`, 0, 0.32 * f * fxNum('hurt', 'knees'), 42);
            }
        }
        this.lunge += (lunge - this.lunge) * (1 - Math.exp(-30 * dt));
        // ---- dead: limbs go limp (the whole body lies down through the root rotation)
        this.deadAge = p.dead ? this.deadAge + dt : 0;
        this.deadK += ((p.dead ? 1 : 0) - this.deadK) * (1 - Math.exp(-6 * fxNum('dead', 'speed') * dt));
        if (this.deadK > 0.001) {
            const k = this.deadK;
            const set = (bone, axis, v) => {
                const i = B[bone] * 3 + axis;
                this.tgt[i] = lerp(this.tgt[i], v, k);
                this.rate[i] = lerp(this.rate[i], 7, k);
            };
            set('upperarm_l', 0, 0.2);
            set('upperarm_r', 0, 0.35);
            set('upperarm_l', 2, 0.55);
            set('upperarm_r', 2, -0.7);
            set('forearm_l', 0, -0.25);
            set('forearm_r', 0, -0.5);
            set('thigh_l', 0, 0.1);
            set('thigh_r', 0, -0.05);
            set('thigh_l', 2, 0.15);
            set('thigh_r', 2, -0.2);
            set('shin_l', 0, 0.05);
            set('shin_r', 0, 0.2);
            set('foot_l', 0, 0);
            set('foot_r', 0, 0);
            set('head', 0, -0.2);
            set('head', 1, 0.3);
            set('chest', 0, 0);
            set('spine', 0, 0);
            set('chest', 1, 0);
            set('spine', 1, 0);
            set('chest', 2, 0);
            set('spine', 2, 0);
            set('hips', 1, 0);
            set('neck', 1, 0);
            set('hips', 2, 0);
            // the first moment of the fall: the knees give, the arms fling out and the head drops back, then the limbs go limp
            const bu = Math.sin(clamp(this.deadAge / 0.8, 0, 1) * Math.PI) * k;
            const bx = (bone, axis, v) => { this.tgt[B[bone] * 3 + axis] += v; };
            bx('thigh_l', 0, -0.55 * bu * fxNum('dead', 'buckle'));
            bx('thigh_r', 0, -0.45 * bu * fxNum('dead', 'buckle'));
            bx('shin_l', 0, 0.9 * bu * fxNum('dead', 'buckle'));
            bx('shin_r', 0, 0.8 * bu * fxNum('dead', 'buckle'));
            bx('upperarm_l', 2, 0.6 * bu * fxNum('dead', 'flail'));
            bx('upperarm_r', 2, -0.6 * bu * fxNum('dead', 'flail'));
            bx('upperarm_l', 0, -0.4 * bu * fxNum('dead', 'flail'));
            bx('upperarm_r', 0, -0.4 * bu * fxNum('dead', 'flail'));
            bx('head', 0, -0.3 * bu * fxNum('dead', 'loll'));
            bx('neck', 0, -0.15 * bu * fxNum('dead', 'loll'));
        }
        for (let j = 0; j < this.adj.length; j++)
            this.tgt[j] += this.adj[j];
        // ---- smooth every channel toward its target and write the bones
        const n = RIG_BONES.length;
        for (let i = 0; i < n; i++) {
            const bone = this.bones[i];
            for (let a = 0; a < 3; a++) {
                const j = i * 3 + a;
                const c = this.cur[j] + (this.tgt[j] - this.cur[j]) * (1 - Math.exp(-this.rate[j] * dt));
                this.cur[j] = c;
            }
            // local = parentRest^-1 * delta * parentRest * localRest  (delta in character space)
            this.qd.setFromEuler(this.eul.set(this.cur[i * 3], this.cur[i * 3 + 1], this.cur[i * 3 + 2]));
            // a twist about the limb's own length, taken before the swing so the swing carries its axis along; a forearm follows half its hand's twist
            const hand = bone === this.bones[B.forearm_l] ? B.hand_l : bone === this.bones[B.forearm_r] ? B.hand_r : -1;
            const tw = this.twist[i] + (hand >= 0 ? 0.5 * this.twist[hand] : 0);
            const ax = this.axis[i];
            if (tw && ax)
                this.qd.multiply(this.qt.setFromAxisAngle(ax, tw));
            bone.quaternion.copy(this.parentQInv[i]).multiply(this.qd).multiply(this.parentQ[i]).multiply(this.restQ[i]);
        }
        // moves: the offset is in the character's frame, put into the bone's parent's
        for (let i = 1; i < n; i++) {
            const ox = this.off[i * 3], oy = this.off[i * 3 + 1], oz = this.off[i * 3 + 2];
            if (!ox && !oy && !oz)
                continue;
            this.offV.set(ox, oy, oz).applyQuaternion(this.parentQInv[i]);
            this.bones[i].position.copy(this.rest[i]).add(this.offV);
        }
        const hips = this.bones[0];
        // a gliding class hovers a little (more at rest than at a run, and not in the air or when dead)
        this.offV.set(this.off[0], this.off[1], this.off[2]).applyQuaternion(this.parentQInv[0]);
        hips.position.copy(this.rest[0]).add(this.offV);
        hips.position.y += this.bob + this.drop + hover;
    }
}
const s2 = (v) => (v < 0 ? -1 : 1);

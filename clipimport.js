// Browser side of a clip upload: read a Mixamo "FBX without skin" (binary) or a .glb, play it at 30 fps and turn it into the compact clip JSON (clipdata.js) the server stores.
// The heavy loaders are only fetched when a file is dropped, so players never download them.
import { sampleClip } from './clipretarget.js';
import { CLIP_LIMITS, checkSourceHead, checkSourceName, bytesToB64, cleanClipName } from './clipdata.js';

/** Convert one dropped / picked File. Resolves { clip, head, file, name }; throws a readable message. */
export async function convertFile(file, fps = 30) {
  const nameErr = checkSourceName(file.name); if (nameErr) throw new Error(nameErr);
  if (file.size > CLIP_LIMITS.srcBytes) throw new Error(`That file is ${(file.size / 1048576).toFixed(0)} MB; at most ${CLIP_LIMITS.srcBytes / 1048576} MB.`);
  const buf = await file.arrayBuffer(), head = new Uint8Array(buf, 0, Math.min(64, buf.byteLength));
  const headErr = checkSourceHead(head); if (headErr) throw new Error(headErr);
  const ext = file.name.toLowerCase().replace(/^.*\./, '');
  let root, clips;
  if (ext === 'fbx') {
    const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
    root = new FBXLoader().parse(buf, ''); clips = root.animations || [];
  } else {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const g = await new Promise((ok, no) => new GLTFLoader().parse(buf, '', ok, no)); root = g.scene; clips = g.animations;
  }
  if (!clips.length) throw new Error('That file has no animation in it. From Mixamo, download with "Skin: Without Skin" (FBX Binary) and the animation included.');
  const best = clips.reduce((a, b) => (b.duration > a.duration ? b : a)); // Mixamo puts a one-frame T-pose first in some files
  const name = cleanClipName(file.name.replace(/\.[a-z0-9]+$/i, ''), 'Clip');
  const clip = sampleClip(root, best, { fps, name });
  return { clip, head: bytesToB64(head), file: file.name, name };
}

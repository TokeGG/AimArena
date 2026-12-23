# Sharpen art/faces/<god>-raw.png with the local picture generator (Z-Image, ComfyUI on port 8199; gen.py lives with it on E:). face_draw.py <god> <strength,...> <seed,...>
# face_draw.py use <god> <picture>: takes the chosen one, matches its skin tone to the old one and writes the mask.
# Results: E:/AI/gods/out/face/<god>_<strength>_<seed>_*.png ; the chosen one goes to art/faces/<god>.png together with a mask of what to paint.
import os
import sys, shutil
sys.path.insert(0, r'E:\AI\gods'); import gen
LOOK = {
 'athena': 'Athena, a beautiful noble adult Greek woman in her thirties, calm strong face, warm olive skin, clear hazel brown eyes looking straight at the viewer, white eyeballs, natural dark eyebrows, fine dark eyelashes, natural closed lips with a soft rose colour, a golden open faced helmet with cheek guards, dark hair',
 'athena2': 'Athena as a living statue of polished ivory, a beautiful noble adult woman in her thirties, calm strong face, smooth flawless pale ivory white skin, bright golden eyes looking straight at the viewer, white eyeballs, fine dark eyebrows, fine dark eyelashes, natural closed lips painted in soft rose, a golden open faced helmet with cheek guards',
 'artemis2': 'Artemis, a beautiful fierce adult woman in her thirties, focused strong face, fair skin, bright icy silver blue eyes looking straight at the viewer, white eyeballs, natural dark ash eyebrows, fine dark eyelashes, natural closed lips with a soft rose colour, straight silver white hair framing the face, a white wolf fur hood, a silver horned crown on the forehead',
 'artemis': 'Artemis, a beautiful fierce adult woman in her thirties, focused strong face, fair skin, clear pale blue eyes looking straight at the viewer, white eyeballs, natural dark ash eyebrows, fine dark eyelashes, natural closed lips with a soft rose colour, silver white hair framing the face, a round silver jewel on the forehead',
}
P = 'Exact frontal passport view of the face of {}. Perfectly symmetrical face, neutral expression, mouth closed. Completely flat even shadowless light, no highlights, realistic skin with fine pores, high end video game character face texture, sharp eyes, crisp. Plain grey background.'
def graph(god, strength, seed):
    g = gen.zimage(P.format(LOOK[god]), f'face/{god}_{int(strength * 100)}_{seed}', seed, 1024, 1024, steps=12)
    g['11'] = {'class_type': 'LoadImage', 'inputs': {'image': f'face-{god}.png'}}; g['7'] = {'class_type': 'VAEEncode', 'inputs': {'pixels': ['11', 0], 'vae': ['3', 0]}}; g['8']['inputs']['denoise'] = strength; return g
# what is face, in a 900 x 900 picture (metal is left out by god_faces.py)
OVAL = {
 'athena': [(262, 262), (300, 222), (400, 236), (470, 296), (545, 236), (640, 222), (690, 262), (680, 330), (655, 400), (645, 500), (625, 560), (585, 605), (530, 632), (470, 638), (405, 628), (345, 595), (312, 540), (292, 470), (285, 380), (262, 320)],
 'athena2': [(264, 218), (480, 214), (678, 218), (670, 330), (652, 400), (630, 470), (622, 540), (588, 590), (530, 626), (480, 632), (430, 620), (372, 588), (332, 540), (324, 480), (292, 410), (270, 340)],
 'artemis2': [(304, 243), (380, 262), (448, 338), (516, 262), (588, 243), (594, 338), (570, 440), (546, 520), (520, 572), (488, 615), (448, 634), (390, 620), (326, 558), (303, 480), (284, 365)],
 'artemis': [(335, 215), (350, 240), (448, 262), (540, 240), (556, 215), (605, 300), (632, 390), (632, 500), (598, 562), (540, 616), (490, 650), (448, 660), (405, 650), (352, 616), (296, 562), (262, 500), (256, 390), (280, 300)],
}
def use(god, pic):
    import numpy as np; from PIL import Image, ImageDraw, ImageFilter
    D = os.path.join(os.getcwd(), 'art', 'faces') + '\\'; raw = Image.open(D + god + '-raw.png').convert('RGB'); new = Image.open(pic).convert('RGB').resize(raw.size, Image.LANCZOS); k = raw.size[0] / 900
    m = Image.new('L', raw.size, 0); ImageDraw.Draw(m).polygon([(x * k, y * k) for x, y in OVAL[god]], fill=255); soft = m.filter(ImageFilter.GaussianBlur(9)); inner = np.array(m.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(26))) / 255.; R, N, M = np.array(raw) / 255., np.array(new) / 255., np.array(m) > 0
    def blur(z): return np.stack([np.array(Image.fromarray((z[:, :, i] * 255).astype('uint8')).filter(ImageFilter.GaussianBlur(70))) / 255. for i in range(3)], 2)
    M3 = np.repeat(M[:, :, None], 3, 2).astype(float); low = blur(N * M3) / np.maximum(blur(M3), 1e-3); cheek = M & (inner < .9) & (np.arange(raw.size[1])[:, None] > 380 * k); neck = np.zeros_like(M); neck[int(700 * k):int(780 * k), int(400 * k):int(560 * k)] = True
    want = np.percentile(R[cheek], 78 if god.startswith('athena') else 55, axis=0); flat = N * (want / np.maximum(low, .05)) ** .85; N = want + (flat - want) * (1.75 if god == 'athena2' else .88); g = 1.0; print(god, 'skin', np.round(want, 2)); Image.fromarray((np.clip(N * g, 0, 1) * 255).astype('uint8')).save(D + god + '.png'); s = np.array(soft) / 255.; Image.fromarray((np.clip((s - .5) * 2, 0, 1) * 255).astype('uint8')).save(D + god + '-mask.png')
if __name__ == '__main__' and sys.argv[1] == 'use': use(sys.argv[2], sys.argv[3])
elif __name__ == '__main__':
    god = sys.argv[1]; shutil.copy(rf'{os.getcwd()}\art\faces\{god}-{sys.argv[4] if len(sys.argv) > 4 else "raw"}.png', rf'E:\AI\gods\in\face-{god}.png')
    ids = [gen.post(graph(god, float(d), int(s))) for d in sys.argv[2].split(',') for s in sys.argv[3].split(',')]; print(god, 'left over', len(gen.wait(ids, int(os.environ.get('WAIT', '90')))))

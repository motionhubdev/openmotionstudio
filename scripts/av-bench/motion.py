"""Controlled transfer suite. Python 3.11+, numpy, Pillow, ffmpeg. No remote calls."""
import json, subprocess, sys, wave
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

W, H, FPS, N, RATE = 480, 270, 30, 180, 48000
families = ['glide', 'ease', 'arc', 'rebound', 'steps', 'wave']


def soundtrack(path, events, bed, pitch=880, seconds=6):
    t = np.arange(seconds * RATE) / RATE
    signal = bed * np.sin(2 * np.pi * 125 * t)
    for at in events:
        dt = t[t >= at] - at
        signal[len(t)-len(dt):] += .18 * np.sin(2 * np.pi * pitch * dt) * np.exp(-30 * dt)
    with wave.open(str(path), 'wb') as out:
        out.setparams((1, 2, RATE, 0, 'NONE', ''))
        out.writeframes((signal * 32767).astype('<i2').tobytes())


def generate(root, family, variant):
    stem = root / f'{family}-{variant}'
    file = stem.with_suffix('.mp4')
    t = np.arange(N) / FPS
    u = np.clip((t - .4) / 5, 0, 1)
    curves = dict(glide=u, ease=1-(1-u)**3, arc=u, rebound=u + .12*np.sin(6*np.pi*u),
                  steps=(np.floor(u*5) + np.minimum(1, (u*5 % 1)*4)) / 5, wave=u)
    x = .14 + .68 * curves[family]
    y = .5 + (.24 * np.sin(np.pi*u*(4 if family == 'wave' else 1)) if family in ('arc','wave') else 0)
    pan = np.round(42 * u) if variant == 2 else t * 0
    pos = np.column_stack((x + pan/W, np.broadcast_to(y, t.shape)))
    cues = np.arange(.4, 5.9, [.5, .6, .4, .5][variant]).round(3)
    soundtrack(stem.with_suffix('.wav'), cues, [.015, .12, .06, .09][variant])
    rng = np.random.default_rng(42)
    bg = Image.new('RGB',(W+48,H),'#161b30')
    draw = ImageDraw.Draw(bg)
    for px, py in rng.integers([0,0],[W+48,H],(450,2)):
        draw.rectangle((px,py,px+3,py+3), fill='#556784')
    proc = subprocess.Popen(['ffmpeg','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s','480x270',
        '-r','30','-i','pipe:0','-i',stem.with_suffix('.wav'),'-c:v','libx264','-threads','2',
        '-preset','veryfast','-pix_fmt','yuv420p','-c:a','aac','-y',file], stdin=subprocess.PIPE)
    visible = []
    for i, (cx,cy) in enumerate(pos):
        left = 48-int(pan[i])
        im = bg.crop((left,0,left+W,H))
        px, py = round(cx*W), round(cy*H)
        d = ImageDraw.Draw(im)
        visible.append(variant != 3 or not 75 <= i < 84)
        if visible[-1]:
            d.rounded_rectangle((px-16,py-16,px+16,py+16),radius=7,fill='#ffd046')
            d.rectangle((px-4,py-4,px+4,py+4),fill='#332a17')
        proc.stdin.write(im.tobytes())
    proc.stdin.close()
    assert proc.wait() == 0
    truth = dict(positions=pos.tolist(), visible=visible, cues=cues.tolist(), camera=(pan/W).tolist())
    stem.with_suffix('.json').write_text(json.dumps(truth))


def score_audio(truth, found):
    found = list(found)
    hits = 0
    for t in truth:
        if found and min(abs(s-t) for s in found) <= .05:
            found.remove(min(found, key=lambda s: abs(s-t)))
            hits += 1
    return [hits, len(found), len(truth)-hits]


def decode(file):
    raw = subprocess.check_output(['ffmpeg','-v','error','-i',file,'-vf','scale=480:270',
        '-pix_fmt','rgb24','-f','rawvideo','pipe:1'])
    return np.frombuffer(raw,dtype=np.uint8).reshape(-1,H,W,3)


def measure(stem, version):
    file = stem.with_suffix('.mp4')
    args = ['node','apps/cli/oms.mjs','reference',file]
    frames = decode(file)
    def locate(frame):
        y,x = np.where((frame[:,:,0]>200) & (frame[:,:,1]>150))
        return [x.mean()/W, y.mean()/H] if len(x) else None
    if version == 'v3':
        args.extend(['--track', ','.join(map(str,locate(frames[0])))])
    data = json.loads(subprocess.check_output(args))
    if version == 'v2':
        # Give the baseline accurate centers from twelve equally spaced images.
        points = [(i,locate(frames[i])) for i in np.linspace(0,N-1,12).round().astype(int)]
        cues = data['audio']['onsets']
    else:
        points = [(round(p['time']*FPS),p['center']) for p in data['video']['track']['samples']]
        cues = data['audio']['attacks']
    valid = [(i,p) for i,p in points if p is not None]
    if not valid:
        raise ValueError('no measurements')
    trajectory = np.column_stack([np.interp(np.arange(N),[i for i,p in valid],[p[j] for i,p in valid]) for j in range(2)])
    truth = json.loads(stem.with_suffix('.json').read_text())
    err = np.linalg.norm((trajectory - truth['positions'])*[W,H],axis=1)/np.hypot(W,H)
    row = dict(case=stem.name, split='holdout' if stem.name.split('-')[0] in families[-2:] else 'dev',
               rmsePct=round(100*np.sqrt(np.mean(err[np.array(truth['visible'])]**2)),4),
               samples=len(valid), audio=score_audio(truth['cues'],cues))
    if version == 'v3':
        pans = [(round(p['time']*FPS), p['translation']) for p in data['video']['track']['samples'] if p['translation']]
        row.update(cameraSamples=len(pans), cameraMaePct=round(100*np.mean(
            [np.hypot(x-truth['camera'][i],y) for i,(x,y) in pans]),4) if pans else None)
        row.update(falseVisible=sum(not truth['visible'][i] for i,p in valid),
                   visibleHits=sum(truth['visible'][i] for i,p in valid), visibleTotal=sum(truth['visible']))
    return row, trajectory, cues


if __name__ == '__main__':
    root, mode = Path(sys.argv[1]), sys.argv[2]
    root.mkdir(exist_ok=True)
    rows = []
    for family in families:
        for variant in range(4):
            stem = root / f'{family}-{variant}'
            print(stem, flush=True)
            if mode == 'prepare':
                generate(root,family,variant)
            else:
                row, path, cues = measure(stem,mode)
                rows.append(row)
                (root / f'{stem.name}-{mode}.json').write_text(json.dumps(dict(path=path.tolist(),cues=cues)))
    if rows:
        with open(sys.argv[3],'x') as f:
            json.dump(rows,f,indent=2)
            f.write('\n')

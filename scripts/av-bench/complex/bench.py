"""Real reference benchmark. Numeric measurements only. Run from the repository root."""
import hashlib
import json
import subprocess
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
CASES = json.loads((HERE/'cases.json').read_text())
FPS, W, H = 12, 160, 90


def read(file, start, seconds):
    def decode(opts):
        return subprocess.check_output(['ffmpeg','-nostdin','-v','error','-ss',str(start),
            '-i',file,'-t',str(seconds),*opts,'pipe:1'])
    raw = decode(['-vf',f'fps={FPS},scale={W}:{H}:flags=area','-pix_fmt','rgb24','-f','rawvideo'])
    frames = np.frombuffer(raw,np.uint8).reshape(seconds*FPS,H,W,3)
    sound = decode(['-vn','-ac','1','-ar','16000','-f','s16le'])
    pcm = np.frombuffer(sound,'<i2').astype(float)/32768
    if abs(len(pcm)-seconds*16000)>1600:
        raise ValueError('Audio length mismatch')
    return frames, np.pad(pcm,(0,max(0,seconds*16000-len(pcm))))[:seconds*16000]


def prepare(web, run):
    run.mkdir(parents=True,exist_ok=False)
    for c in CASES:
        file = web/'site/media'/c['file']
        if hashlib.sha256(file.read_bytes()).hexdigest()!=c['sha256']:
            raise ValueError('Source changed: '+str(file))
        frames, pcm = read(file,c['start'],c['seconds'])
        # Scratch for scoring only. Keep out of projects, git and downloads.
        np.savez(run/(c['id']+'.npz'),frames=frames,pcm=pcm)
        scan = subprocess.check_output(['node','apps/cli/oms.mjs','reference',file,
                    '--from',str(c['start']),'--to',str(c['start']+c['seconds'])])
        (run/(c['id']+'.json')).write_bytes(scan)


def corr(x,y):
    if np.ptp(x)<1e-5 or np.ptp(y)<1e-5:
        return None
    a,b = x.ravel()-x.mean(), y.ravel()-y.mean()
    norm = np.linalg.norm(a)*np.linalg.norm(b)
    return float(a@b/norm) if norm>1e-8 else None


def features(name, frames, pcm, probe_fn=None):
    r,g,b = frames.astype(np.float32).transpose(3,0,1,2)
    lum = .2126*r+.7152*g+.0722*b
    def area(mask):
        return mask.mean(axis=(1,2))
    def energy(a):
        return np.mean(np.abs(np.diff(a,axis=0)),axis=(1,2))
    if probe_fn is not None:
        probes = probe_fn(name, lum, r, g, b)
    elif name=='orbit':
        y,x = np.ogrid[:H,:W]
        disk = (x-135)**2+(y-29)**2 < 17**2
        ring = np.hypot(x-60,y-39)
        z = np.maximum(lum-75,0)*((ring>24)&(ring<34))
        # Complex first angular moment of the lit part of the satellite.
        angle = np.arctan2(39-y,x-60)
        vector = (z*np.exp(1j*angle)).sum(axis=(1,2))/(z.sum(axis=(1,2))+1)
        probes = dict(illuminatedArea=(lum[:,disk]>85).mean(axis=1),
                      satelliteX=vector.real,satelliteY=vector.imag)
    elif name=='ridge':
        orange = (r>125)&(r>1.17*g)&(g>1.12*b)
        xs = np.arange(W)
        mass = orange.sum(axis=1)
        mid = (mass@xs)/(mass.sum(axis=1)+1)
        spread = np.sqrt((((xs-mid[:,None])**2)*mass).sum(axis=1)/(mass.sum(axis=1)+1))
        probes = dict(routeSpread=spread, insetLight=area(lum[:,4:38,110:154]>85),
                      insetMotion=energy(lum[:,4:38,110:154]))
    elif name=='vortex':
        y,x = np.ogrid[:H,:W]
        radius = np.hypot(x-80,y-45)
        hot = (r>120)&(g<.93*r)
        probes = dict(arms=area(hot&(radius>15)),core=area(lum[:,35:55,70:90]>120),
                      verticalExtent=area(hot&(abs(y-45)>22)))
    else:
        probes = dict(editor=area(lum<100), cards=area(lum[:,32:78,6:154]>248),
                      cursorAndType=area(lum[:,29:57,24:136]<150))
    # Pool spatial change by cell. Subtract static offsets when correlating layout.
    grid = lum.reshape(len(lum),5,18,8,20).mean(axis=(2,4))
    moves = np.abs(np.diff(lum,axis=0)).reshape(len(lum)-1,5,18,8,20).mean(axis=(2,4))
    audio = pcm.reshape(-1,1600)
    levels = 10*np.log10(np.maximum(1e-7,np.mean(audio**2,axis=1)))
    power = abs(np.fft.rfft(audio*np.hanning(1600)))**2
    bands = np.stack([power[:,lo:hi].sum(axis=1) for lo,hi in [(1,16),(16,50),(50,200),(200,801)]],axis=1)
    fractions = bands/(bands.sum(axis=1,keepdims=True)+1e-9)
    return dict(layout=grid-grid.mean(axis=0),motion=moves,**probes,levelDb=levels,bandMix=fractions,
                absoluteGrid=grid)


def compare(a,b):
    out = {k:corr(a[k],b[k]) for k in a if k not in ('bandMix','absoluteGrid')}
    out['gridMae'] = float(np.mean(abs(a['absoluteGrid']-b['absoluteGrid']))/255)
    out['motionRatio'] = float(b['motion'].mean()/max(1e-6,a['motion'].mean()))
    out['levelMaeDb'] = float(np.mean(abs(a['levelDb']-b['levelDb'])))
    # Treat missing sound as a separate silence category.
    def distribution(item):
        bands = item['bandMix']
        return np.column_stack((bands,1-bands.sum(axis=1)))
    out['bandDistance'] = float(np.mean(np.sum(abs(distribution(a)-distribution(b)),axis=1))*.5)
    return {k: round(v,4) if v is not None else None for k,v in out.items()}


def validate_movie(movie):
    info = json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',movie]))
    video = next(s for s in info['streams'] if s['codec_type']=='video')
    audio = next(s for s in info['streams'] if s['codec_type']=='audio')
    duration = sum(c['seconds'] for c in CASES)
    if video['width']*9 != video['height']*16 or any(
            abs(float(s['duration'])-duration)>.1 or abs(float(s['start_time']))>.1 for s in (video,audio)):
        raise ValueError('Expected a 16:9, 60-second video with an aligned soundtrack')


def score(run, movies):
    for movie in movies:
        validate_movie(movie)
    result = {}
    offset = 0
    for case in CASES:
        key = case['id']
        with np.load(run/(key+'.npz')) as data:
            f,a = data['frames'],data['pcm']
        truth = features(key,f,a)
        trials = dict(self=truth, frozen=features(key,np.broadcast_to(f[0],f.shape),a),
                      muted=features(key,f,np.zeros_like(a)),
                      audioSlip=features(key,f,np.roll(a,16000)),
                      delayed=features(key,np.roll(f,FPS,axis=0),np.roll(a,16000)))
        for movie in movies:
            if movie.stem in trials:
                raise ValueError('Repeated or reserved name')
            trials[movie.stem] = features(key,*read(movie,offset,case['seconds']))
        result[key] = {k:compare(truth,v) for k,v in trials.items()}
        assert result[key]['self']['motion']==1 and result[key]['frozen']['motion'] is None
        assert result[key]['delayed']['motion'] < .8
        assert result[key]['frozen']['motionRatio']==0
        assert result[key]['self']['gridMae']==0
        assert result[key]['self']['bandDistance']==0
        offset += case['seconds']
    print(json.dumps(result,indent=2,allow_nan=False))


if __name__=='__main__':
    action, root, *args = sys.argv[1:]
    if action=='prepare':
        prepare(Path(args[0]),Path(root))
    elif action=='score':
        score(Path(root),list(map(Path,args)))
    else:
        raise ValueError(action)

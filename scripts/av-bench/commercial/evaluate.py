"""Blind commercial transfer. Run against rendered, unjoined submissions."""
import json
from pathlib import Path
import subprocess
import sys

import numpy as np
from prepare import CASES, HERE

sys.path.insert(0, str(HERE.parent/'complex'))
from bench import FPS, H, W, compare, features, read
from review import failures

PROBES = {c['id']: c['probes'] for c in CASES}


def radial_motion(lum):
    """Signed apparent zoom. Fit a center scale per frame pair on the common crop."""
    y, x = np.mgrid[9:H-9:2, 16:W-16:2]
    errors = []
    scales = np.arange(-16, 17, 2)
    for percent in scales:
        u = np.rint(x+(x-W/2)*percent/100).astype(int)
        v = np.rint(y+(y-H/2)*percent/100).astype(int)
        error = abs(lum[:-1,y,x]-lum[1:,v,u]).mean(axis=(1,2))
        errors.append(error+.02*abs(percent))
    return scales[np.argmin(errors, axis=0)]


def probes(key, lum, r, g, b):
    def avg(a):
        return a.mean(axis=(1,2))
    edge = avg(abs(np.diff(lum,axis=2)))
    if key == 'amazon-original':
        return dict(columnContrast=lum.mean(axis=1).std(axis=1),
                    flash=avg(lum>205), blueExcess=avg(np.maximum(b-r,0)))
    if key == 'build':
        return dict(edgeX=edge, edgeY=avg(abs(np.diff(lum,axis=1))), shadow=avg(lum<45))
    if key == 'f7':
        y,x = np.ogrid[:H,:W]
        w = np.maximum(lum-80,0)
        spread = np.sqrt(avg(w*((x-W/2)**2+(y-H/2)**2))/(avg(w)+1e-6))
        return dict(gold=avg((r>105)&(g>.75*r)&(b<.88*g)), brightSpread=spread, edgeX=edge)
    if key == 'airpods':
        return dict(darkArea=avg(lum<160), green=avg(np.maximum(g-r,0)),
                    edgeY=avg(abs(np.diff(lum,axis=1))))
    if key == 'fios-on-demand':
        return dict(centerLight=avg(lum[:,30:60,55:105]), radialMotion=radial_motion(lum),
                    red=avg((r>75)&(r>1.6*g)&(r>1.6*b)))
    raise KeyError(key)


def measure(key, frames, pcm):
    values = features(key,frames,pcm,probes)
    # Ungated diagnostics. Short-time level changes and timbre beyond broad bands.
    blocks = pcm.reshape(-1,320)
    values['attack20ms'] = np.diff(np.log1p(1000*np.sqrt((blocks**2).mean(axis=1))))
    spec = abs(np.fft.rfft(blocks*np.hanning(320)))**2
    values['centroid20ms'] = (spec@np.fft.rfftfreq(320,1/16000))/(spec.sum(axis=1)+1e-10)
    return values


def validate(path, seconds):
    info = json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',path]))
    v,a = [next(s for s in info['streams'] if s['codec_type']==t) for t in ('video','audio')]
    if (v['width'],v['height'],v['r_frame_rate'],int(v['nb_frames'])) != (640,360,'24/1',24*seconds):
        raise ValueError(f'Invalid video in {path}')
    if any(abs(float(s['duration'])-seconds)>.05 or abs(float(s['start_time']))>.01 for s in (v,a)):
        raise ValueError(f'Invalid timing in {path}')


def dry_metrics(path, seconds, truth, frames, key):
    sound = subprocess.check_output(['ffmpeg','-v','error','-i',path,'-vn','-ac','1',
                                     '-ar','16000','-f','s16le','pipe:1'])
    pcm = np.frombuffer(sound,'<i2').astype(float)/32768
    if len(pcm) != seconds*16000:
        raise ValueError(f'Invalid dry audio in {path}')
    values = compare(truth, measure(key,frames,pcm))
    return {k:values[k] for k in ('levelDb','levelMaeDb','bandDistance','attack20ms','centroid20ms')}


def score(work, renders=None, shader=None):
    results = {}
    for i,c in enumerate(CASES,1):
        key, seconds = c['id'], c['seconds']
        f,a = read(work/str(i)/'reference.mp4',0,seconds)
        truth = measure(key,f,a)
        trials = dict(self=truth, frozen=measure(key,np.broadcast_to(f[0],f.shape),a),
                      muted=measure(key,f,np.zeros_like(a)),
                      audioSlip=measure(key,f,np.roll(a,16000)),
                      delayed=measure(key,np.roll(f,FPS,axis=0),np.roll(a,16000)))
        if renders:
            path = renders/f'{i}.mp4'
            validate(path,seconds)
            trials['agent'] = measure(key,*read(path,0,seconds))
        if shader and i==1:
            validate(shader,seconds)
            trials['shaderControl'] = measure(key,*read(shader,0,seconds))
        results[key] = {name:compare(truth,t) for name,t in trials.items()}
        if renders:
            results[key]['dryAudio'] = dry_metrics(work/str(i)/'dry.wav',seconds,truth,f,key)
    return results


def review(results, strict=False):
    assert set(results)==set(PROBES)
    rejected = False
    for key, trials in results.items():
        def missing(name):
            return failures(key,trials[name],PROBES)
        assert not missing('self')
        assert all('motion' in missing(t) for t in ('delayed','frozen'))
        assert all('dynamics' in missing(t) for t in ('audioSlip','muted'))
        assert trials['audioSlip']['motion']==1 and trials['frozen']['levelDb']==1
        if 'shaderControl' in trials:
            print(key, 'secondary shader', missing('shaderControl') or 'passed', file=sys.stderr)
        if 'agent' in trials:
            failed = missing('agent')
            print(key, failed or 'passed', file=sys.stderr)
            rejected |= bool(failed)
        else:
            rejected = True
    if strict and rejected:
        raise SystemExit(1)


if __name__ == '__main__':
    if sys.argv[1]=='review':
        review(json.loads(Path(sys.argv[2]).read_text()), '--strict' in sys.argv)
    else:
        data = score(*map(Path,sys.argv[1:]))
        review(data)
        print(json.dumps(data,indent=2,allow_nan=False))

"""Shape an independently composed mono 16-bit WAV by an OMS detail report. Requires NumPy."""
import argparse
import json
import wave
from pathlib import Path

import numpy as np


def shape(x, rate, rows, strength):
    if rate < 16000 or not rows or abs(len(x)/rate-len(rows)/10) > .11:
        raise ValueError('Use a complete matching interval and at least 16 kHz.')
    # 100 ms windows with 75% overlap. Limit spectral correction to protect the arrangement.
    n = round(rate/10)
    hop = n//4
    win = np.hanning(n)
    hz = np.fft.rfftfreq(n, 1/rate)
    groups = np.searchsorted([160,500,2000], hz, side='right')
    src = np.pad(x, (n,n))
    out, weight = np.zeros_like(src), np.zeros_like(src)
    for i in range(0,len(src)-n+1,hop):
        row = rows[min(len(rows)-1,max(0,int((i-n/2)/rate*10)))]
        block = src[i:i+n]*win
        level = np.sqrt(np.sum(block**2)/np.sum(win**2))
        if level > 1e-7:
            fft = np.fft.rfft(block)
            energy = np.bincount(groups,weights=np.abs(fft)**2,minlength=4)
            if row['bands']:
                target = np.asarray(row['bands'])
                gain = np.sqrt((target+.001)/(energy/energy.sum()+.001))
                fft *= np.clip(gain,.12,8)[groups]**strength
            block = np.fft.irfft(fft,n)
            target_level = 10**(min(-10,float(row['db']))/20)
            rms = np.sqrt(np.sum(block**2)/np.sum(win**2))
            block *= np.clip(target_level/max(1e-8,rms),.0001,50)**strength
        out[i:i+n] += block*win
        weight[i:i+n] += win**2
    result = out[n:-n]/weight[n:-n]
    return result*min(1,.87/max(1e-9,np.max(abs(result))))


def micro_shape(x, rate, levels, strength):
    """Smooth 20 ms gain automation on the new mix. No source audio or phase."""
    if not 0 <= strength <= 1 or not levels or abs(len(levels)/50-len(x)/rate) > .04:
        raise ValueError('Use matching 20 ms detail and micro strength 0 to 1.')
    boundaries = np.rint(np.arange(len(levels)+1)*rate/50).astype(int)
    rms = np.array([np.sqrt(np.mean(x[a:b]**2)) if a<len(x) else 0
                    for a,b in zip(boundaries,boundaries[1:])])
    gain = np.clip(np.asarray(levels)-20*np.log10(rms+1e-8),-20,12)*strength
    # Hold over each block, crossfade at boundaries to avoid clicks.
    mid = (boundaries[1:]+boundaries[:-1])/2
    knots = np.column_stack((mid-rate*.006, mid+rate*.006)).ravel()
    result = x*10**(np.interp(np.arange(len(x)),knots,np.repeat(gain,2))/20)
    return result*min(1,.87/max(1e-9,np.max(abs(result))))


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('report', type=Path)
    parser.add_argument('original')
    parser.add_argument('output', type=Path)
    parser.add_argument('--strength', type=float, default=.9)
    parser.add_argument('--micro', type=float, default=0)
    args = parser.parse_args()
    if not 0<=args.strength<=1:
        parser.error('Strength must be 0 to 1.')
    report = json.loads(args.report.read_text())
    with wave.open(args.original,'rb') as f:
        if f.getnchannels()!=1 or f.getsampwidth()!=2:
            parser.error('Use mono signed PCM16 WAV.')
        rate = f.getframerate()
        source = np.frombuffer(f.readframes(f.getnframes()),'<i2') / 32768
    output = shape(source,rate,report['audio']['envelope'],args.strength)
    if args.micro:
        output = micro_shape(output,rate,report['audio'].get('micro'),args.micro)
    with args.output.open('xb') as stream, wave.open(stream,'wb') as f:
        f.setparams((1,2,rate,0,'NONE',''))
        f.writeframes(np.rint(output*32767).astype('<i2').tobytes())

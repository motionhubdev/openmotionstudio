"""Join independent OMS submissions without changing the picture or retiming the scenes."""
import json
import subprocess
import sys
from pathlib import Path

root, output, *manifest = map(Path,sys.argv[1:])
source = manifest[0] if manifest else Path(__file__).with_name('cases.json')
cases = json.loads(source.read_text())
inputs = []
filters = []
for i,case in enumerate(cases):
    path = root/f'{i+1}.mp4'
    info = json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',path]))
    video = next(s for s in info['streams'] if s['codec_type']=='video')
    audio = next(s for s in info['streams'] if s['codec_type']=='audio')
    duration = case['seconds']
    if (video['width'],video['height'],video['r_frame_rate'],int(video['nb_frames'])) != (640,360,'24/1',24*duration):
        raise ValueError(f'{path} must be 640×360 at 24 fps for {duration} seconds')
    if any(abs(float(s['duration'])-duration)>.05 or abs(float(s['start_time']))>.01 for s in (video,audio)):
        raise ValueError(f'Invalid track timing in {path}')
    inputs.extend(['-i',path])
    filters.extend([f'[{i}:v]setpts=PTS-STARTPTS[v{i}]',
                    f'[{i}:a]aresample=48000,atrim=end={duration},asetpts=PTS-STARTPTS[a{i}]'])
filters.append(''.join(f'[v{i}][a{i}]' for i in range(len(cases)))+
               f'concat=n={len(cases)}:v=1:a=1[v][a]')
# Lossless re-encode so the score sees the actual submission pixels. Trim AAC encoder padding per input.
subprocess.run(['ffmpeg','-v','error','-n',*inputs,'-filter_complex',';'.join(filters),
                '-map','[v]','-map','[a]','-r','24','-fps_mode','cfr','-c:v','libx264','-crf','0','-preset','fast',
                '-c:a','alac','-movflags','+faststart',output],check=True)
